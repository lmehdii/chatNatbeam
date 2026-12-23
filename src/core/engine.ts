import {
  BUFFER_HIGH_WATER_BYTES,
  BUFFER_LOW_THRESHOLD_BYTES,
  DATA_CHANNEL_LABEL,
  ENCRYPT_PIPELINE_DEPTH,
  TRACKERS_FEED_URL,
  UI_PROGRESS_THROTTLE_MS,
  buildRtcConfig,
  canProcessBinaryChunk,
  canProcessControlMessage,
  canonicalizeWssUrl,
  computeChunkSize,
  decodeDirectSignal,
  detectClient,
  encodeDirectSignal,
  formatBytes,
  formatEta,
  formatSpeed,
  generatePeerId,
  generateRoomCode,
  generateUuid,
  getRandomBytes,
  mergeTrackers,
  normalizeRoomCode,
  packBinaryChunk,
  sanitizeFileName,
  sortTrackersByStatusAndLatency,
  toLatin1BinaryString,
  unpackBinaryChunk,
} from './protocol';
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  computeSasWords,
  decryptControlMessage,
  deriveInfoHashBinary,
  encryptControlMessage,
  generateRoomKeyB64u,
  importAes256Key,
  sha256Hex,
} from './crypto';
import {
  isFeedCacheFresh,
  loadCachedFeed,
  persistHostRoom,
  saveCachedFeed,
} from './settings';
import { decodePublicKeyParam, loadOrCreateHostIdentity, signHostProof, verifyHostProof } from './hostIdentity';
import { sha256 as incrementalSha256 } from '@noble/hashes/sha256';
import type {
  AppSettings,
  BlockedReason,
  ControlEnvelope,
  ControlMessage,
  NoticeBanner,
  PeerInfo,
  SharedNote,
  TrackerEntry,
  TrackerStatus,
  TransferItem,
} from './types';

interface IncomingRecord {
  peerId: string;
  name: string;
  size: number;
  mime: string;
  sha256: string;
  hasDone: boolean;
  total: number;
  chunkSize: number;
  chunks: Array<Uint8Array | null> | null;
  writer: FileSystemWritableFileStream | null;
  hash: ReturnType<typeof incrementalSha256.create> | null;
  accepted: boolean;
  receivedIndexes: Set<number>;
  got: number;
  bytes: number;
  startedAt: number;
  lastUiAt: number;
  cancelled: boolean;
  awaitingDone: boolean;
  finalizing: boolean;
}

interface ActiveSendRecord {
  id: string;
  cancelled: boolean;
  /** Peers that have accepted and are receiving chunks. */
  peerIds: Set<string>;
  /** Peers whose file offer is awaiting a decision. */
  pendingPeerIds: Set<string>;
  /** Accepted peers whose end-to-end hash verification is still pending. */
  pendingVerificationPeerIds: Set<string>;
  verificationFailed: boolean;
  resolveAcceptance?: () => void;
}

interface PeerConnectionRecord extends PeerInfo {
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  remoteInstanceId: string;
  localChallenge: string;
  remoteChallenge: string;
}

export interface EngineSnapshot {
  room: string;
  keyRaw: string;
  hostPublicKey: string;
  sasWords: string[];
  isHost: boolean;
  blockedReason: BlockedReason;
  peers: PeerInfo[];
  transfers: TransferItem[];
  notes: SharedNote[];
  trackers: TrackerEntry[];
  feedUpdatedAt: number;
  notice: NoticeBanner | null;
  directSignalOut: string;
  directSignalStatus: string;
}

type Listener = (snapshot: EngineSnapshot) => void;

const MAX_WEB_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_WEB_CHUNKS = 32768;
const MAX_FALLBACK_BUFFER_BYTES = 32 * 1024 * 1024;
const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function waitIceComplete(pc: RTCPeerConnection, timeoutMs = 15_000): Promise<boolean> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve(true);
    let finished = false;
    const done = (complete: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve(complete);
    };
    const onChange = () => { if (pc.iceGatheringState === 'complete') done(true); };
    const timer = setTimeout(() => done(pc.iceGatheringState === 'complete'), timeoutMs);
    pc.addEventListener('icegatheringstatechange', onChange);
    onChange();
  });
}

function waitBufferLow(
  dc: RTCDataChannel,
  lowWater: number,
  sendState: ActiveSendRecord,
): Promise<void> {
  return new Promise((resolve) => {
    if (sendState.cancelled || dc.readyState !== 'open' || dc.bufferedAmount <= lowWater) {
      resolve();
      return;
    }
    const finish = () => {
      dc.removeEventListener('bufferedamountlow', onLow);
      dc.removeEventListener('close', onClose);
      resolve();
    };
    const onLow = () => {
      if (sendState.cancelled || dc.readyState !== 'open' || dc.bufferedAmount <= lowWater) {
        finish();
      }
    };
    const onClose = () => finish();
    dc.addEventListener('bufferedamountlow', onLow);
    dc.addEventListener('close', onClose);
  });
}

export class NatBeamEngine {
  private readonly listeners = new Set<Listener>();
  private readonly selfClient = detectClient();
  private readonly myPeerId = generatePeerId();
  private readonly myInstanceId = generateUuid();

  private settings: AppSettings;
  private room = '';
  private keyRaw = '';
  private hostPublicKey = '';
  private hostPublicJwk: JsonWebKey | null = null;
  private hostPrivateKey: CryptoKey | null = null;
  private aesKey: CryptoKey | null = null;
  private sasWords: string[] = [];
  private isHost = true;
  private roomCreatedAt = Date.now();
  private blockedReason: BlockedReason = '';
  private notice: NoticeBanner | null = null;
  private directSignalOut = '';
  private directSignalStatus = '';

  private swarmGen = 0;
  private sockets: WebSocket[] = [];
  private pendingOffers = new Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel }>();
  private peers = new Map<string, PeerConnectionRecord>();
  private trackerUrls: string[] = [];
  private trackerStatuses = new Map<string, TrackerStatus>();
  private trackerLatencies = new Map<string, number | null>();
  private feedUrls: string[] = [];
  private feedUpdatedAt = 0;

  private transfers = new Map<string, TransferItem>();
  private incoming = new Map<string, IncomingRecord>();
  private offerExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private activeSends = new Map<string, ActiveSendRecord>();
  private blobUrls = new Map<string, string>();
  private notes: SharedNote[] = [];
  private manualPc: RTCPeerConnection | null = null;
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private recoveryAttempted = false;
  private wakeLock: WakeLockSentinel | null = null;

  constructor(initialSettings: AppSettings) {
    this.settings = initialSettings;
    const cached = loadCachedFeed();
    this.feedUrls = cached.urls;
    this.feedUpdatedAt = cached.updatedAt;
    this.trackerUrls = mergeTrackers(this.settings.customTrackers, this.feedUrls);
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): EngineSnapshot {
    const customSet = new Set(this.settings.customTrackers);
    const sorted = sortTrackersByStatusAndLatency(
      this.trackerUrls,
      this.trackerStatuses,
      this.trackerLatencies,
    );
    const trackers: TrackerEntry[] = sorted.map((url) => ({
      url,
      status: this.trackerStatuses.get(url) ?? 'ready',
      latencyMs: this.trackerLatencies.get(url) ?? null,
      isCustom: customSet.has(url),
    }));

    const peerList: PeerInfo[] = Array.from(this.peers.values()).map(
      ({ pc: _pc, dc: _dc, ...info }) => info,
    );

    const transferList = Array.from(this.transfers.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );

    return {
      room: this.room,
      keyRaw: this.keyRaw,
      hostPublicKey: this.hostPublicKey,
      sasWords: this.sasWords,
      isHost: this.isHost,
      blockedReason: this.blockedReason,
      peers: peerList,
      transfers: transferList,
      notes: this.notes,
      trackers,
      feedUpdatedAt: this.feedUpdatedAt,
      notice: this.notice,
      directSignalOut: this.directSignalOut,
      directSignalStatus: this.directSignalStatus,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public updateSettings(next: AppSettings, reconnectTrackers = false): void {
    this.settings = next;
    this.trackerUrls = mergeTrackers(this.settings.customTrackers, this.feedUrls);
    this.emit();
    if (reconnectTrackers && this.room && this.keyRaw) {
      void this.startSwarm(this.room, this.keyRaw, this.isHost, this.hostPublicKey);
    }
  }

  public clearCache(): void {
    for (const id of Array.from(this.blobUrls.keys())) {
      this.discardReceivedFile(id);
    }
    this.feedUrls = [];
    this.feedUpdatedAt = 0;
    this.trackerUrls = mergeTrackers(this.settings.customTrackers, []);
    this.emit();
  }

  public async startSwarm(roomCode: string, keyB64u?: string, asHost?: boolean, hostPublicKeyParam?: string): Promise<void> {
    this.stopConnections();
    this.cleanupEphemeralTransfers();

    if (typeof asHost === 'boolean') {
      this.isHost = asHost;
      this.roomCreatedAt = Date.now();
    }

    this.blockedReason = '';
    this.notice = null;
    this.room = normalizeRoomCode(roomCode || generateRoomCode());
    this.keyRaw = keyB64u?.trim() || generateRoomKeyB64u();
    this.hostPrivateKey = null;
    this.hostPublicJwk = null;
    this.hostPublicKey = '';

    try {
      if (this.isHost) {
        const identity = await loadOrCreateHostIdentity();
        this.hostPrivateKey = identity.privateKey;
        this.hostPublicJwk = identity.publicJwk;
        this.hostPublicKey = identity.publicKeyParam;
      } else {
        if (!hostPublicKeyParam) throw new Error('This invite is missing its host identity. Use the complete invite link or QR code; a room code alone is not sufficient.');
        this.hostPublicJwk = await decodePublicKeyParam(hostPublicKeyParam);
        if (!this.hostPublicJwk) throw new Error('The invite contains an invalid host identity. Ask the host for a fresh invite.');
        this.hostPublicKey = hostPublicKeyParam;
      }
    } catch (err) {
      this.notice = { id: generateUuid(), tone: 'error', title: 'Host identity unavailable', message: err instanceof Error ? err.message : 'Could not initialize host identity.' };
      this.emit();
      return;
    }

    if (this.isHost) {
      persistHostRoom(this.room);
    } else {
      persistHostRoom(null);
    }

    this.updateAddressBar();
    this.trackerUrls = mergeTrackers(this.settings.customTrackers, this.feedUrls);
    this.emit();

    try {
      this.aesKey = await importAes256Key(this.keyRaw);
      this.sasWords = await computeSasWords(this.room, this.keyRaw);
    } catch (err) {
      this.aesKey = null;
      this.notice = {
        id: generateUuid(),
        tone: 'error',
        title: 'Encryption unavailable',
        message: err instanceof Error ? err.message : 'Could not initialize AES-256-GCM key.',
      };
      this.emit();
      return;
    }

    this.emit();

    if (typeof WebSocket === 'undefined') {
      for (const url of this.trackerUrls) {
        this.trackerStatuses.set(url, 'unavailable');
      }
      this.notice = {
        id: generateUuid(),
        tone: 'warn',
        title: 'WebSocket unavailable',
        message: 'Use Direct Handshake below to connect without discovery trackers.',
      };
      this.emit();
      return;
    }

    let infoHash = '';
    try {
      infoHash = await deriveInfoHashBinary(this.room);
    } catch {
      this.notice = {
        id: generateUuid(),
        tone: 'error',
        title: 'Discovery hash failed',
        message: 'Could not derive room SHA-1 discovery hash.',
      };
      this.emit();
      return;
    }

    const currentGen = ++this.swarmGen;
    const opened = new Set<string>();

    const openTracker = (url: string) => {
      if (currentGen !== this.swarmGen || opened.has(url)) return;
      opened.add(url);
      this.trackerStatuses.set(url, 'connecting');
      this.emit();

      const t0 = Date.now();
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        this.trackerStatuses.set(url, 'error');
        this.emit();
        return;
      }
      this.sockets.push(ws);

      const timer = setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          this.trackerStatuses.set(url, 'timeout');
          this.emit();
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }, 8000);

      ws.onopen = async () => {
        clearTimeout(timer);
        if (currentGen !== this.swarmGen) {
          ws.close();
          return;
        }
        this.trackerLatencies.set(url, Math.max(1, Date.now() - t0));
        this.trackerStatuses.set(url, 'connected');
        this.emit();

        if (typeof RTCPeerConnection === 'undefined') return;
        try {
          const rtcConfig = buildRtcConfig(this.settings.turn);
          const offers: Array<{ offer_id: string; offer: RTCSessionDescriptionInit }> = [];
          for (let i = 0; i < 2; i++) {
            const oid = toLatin1BinaryString(getRandomBytes(20));
            const pc = new RTCPeerConnection(rtcConfig);
            const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
            this.pendingOffers.set(oid, { pc, dc });
            await pc.setLocalDescription(await pc.createOffer());
            if (!(await waitIceComplete(pc))) {
              this.pendingOffers.delete(oid);
              pc.close();
              continue;
            }
            if (pc.localDescription?.sdp) {
              offers.push({
                offer_id: oid,
                offer: { type: 'offer', sdp: pc.localDescription.sdp },
              });
            } else {
              this.pendingOffers.delete(oid);
              pc.close();
            }
          }
          if (ws.readyState === WebSocket.OPEN && offers.length > 0) {
            ws.send(
              JSON.stringify({
                action: 'announce',
                info_hash: infoHash,
                peer_id: this.myPeerId,
                numwant: 5,
                uploaded: 0,
                downloaded: 0,
                left: 1,
                offers,
              }),
            );
          }
        } catch {
          // Ignore individual offer failure
        }
      };

      ws.onerror = () => {
        clearTimeout(timer);
        if (currentGen !== this.swarmGen) return;
        this.trackerStatuses.set(url, 'error');
        this.emit();
      };

      ws.onclose = () => {
        clearTimeout(timer);
        if (currentGen !== this.swarmGen) return;
        const current = this.trackerStatuses.get(url);
        if (current !== 'error' && current !== 'timeout') {
          this.trackerStatuses.set(url, 'closed');
        }
        this.emit();
      };

      ws.onmessage = async (event) => {
        if (currentGen !== this.swarmGen) return;
        let msg: {
          peer_id?: string;
          offer_id?: string;
          offer?: RTCSessionDescriptionInit;
          answer?: RTCSessionDescriptionInit;
        };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (!msg || msg.peer_id === this.myPeerId) return;
        try {
          if (msg.offer && msg.offer_id && msg.peer_id && !this.peers.has(msg.peer_id)) {
            const pc = new RTCPeerConnection(buildRtcConfig(this.settings.turn));
            pc.ondatachannel = (ev) => this.bindDataChannel(msg.peer_id!, pc, ev.channel);
            await pc.setRemoteDescription(msg.offer);
            await pc.setLocalDescription(await pc.createAnswer());
            if (!(await waitIceComplete(pc))) {
              pc.close();
              return;
            }
            if (ws.readyState === WebSocket.OPEN && pc.localDescription?.sdp) {
              ws.send(
                JSON.stringify({
                  action: 'announce',
                  info_hash: infoHash,
                  peer_id: this.myPeerId,
                  to_peer_id: msg.peer_id,
                  offer_id: msg.offer_id,
                  numwant: 0,
                  answer: { type: 'answer', sdp: pc.localDescription.sdp },
                }),
              );
            }
          } else if (msg.answer && msg.offer_id && msg.peer_id) {
            const pending = this.pendingOffers.get(msg.offer_id);
            if (!pending) return;
            this.pendingOffers.delete(msg.offer_id);
            this.bindDataChannel(msg.peer_id, pending.pc, pending.dc);
            await pending.pc.setRemoteDescription(msg.answer);
          }
        } catch {
          // Ignore malformed signaling packets
        }
      };
    };

    for (const url of this.trackerUrls) {
      openTracker(url);
    }

    void this.syncLiveTrackers(false).then((updated) => {
      if (!updated || currentGen !== this.swarmGen) return;
      for (const url of this.trackerUrls) {
        openTracker(url);
      }
    });
  }

  public async syncLiveTrackers(force: boolean): Promise<boolean> {
    if (!force && isFeedCacheFresh(this.feedUpdatedAt)) {
      return false;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(TRACKERS_FEED_URL, {
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timeout);
      if (!res.ok) return false;
      const text = await res.text();
      const urls = text
        .split(/\r?\n/)
        .map((line) => canonicalizeWssUrl(line))
        .filter((u): u is string => Boolean(u));
      if (urls.length === 0) return false;
      this.feedUrls = urls;
      this.feedUpdatedAt = Date.now();
      saveCachedFeed(urls, this.feedUpdatedAt);
      this.trackerUrls = mergeTrackers(this.settings.customTrackers, this.feedUrls);
      this.emit();
      return true;
    } catch {
      return false;
    }
  }

  public requestRejoin(): void {
    this.blockedReason = '';
    void this.startSwarm(this.room, this.keyRaw, false, this.hostPublicKey);
  }

  public retryTrackers(): void {
    void this.startSwarm(this.room, this.keyRaw, this.isHost, this.hostPublicKey);
  }

  public acceptPeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer || !this.isHost || !peer.verified || !peer.remoteInstanceId || !peer.remoteChallenge || !this.hostPrivateKey || peer.dc.readyState !== 'open') return;
    const message: ControlMessage = {
      kind: 'host:approved',
      name: this.settings.deviceName,
      deviceType: this.selfClient.deviceType,
      os: this.selfClient.os,
      browser: this.selfClient.browser,
      issuedAt: Date.now(),
      recipientInstanceId: peer.remoteInstanceId,
      recipientChallenge: peer.remoteChallenge,
    };
    void signHostProof(this.hostPrivateKey, this.room, message)
      .then(async (hostSignature) => {
        const sent = await this.sendControl(peer.dc, { ...message, hostSignature });
        if (!sent || peer.dc.readyState !== 'open' || this.peers.get(peerId) !== peer) return;
        peer.admission = 'approved';
        this.emit();
        void this.refreshPeerStats(peerId);
        setTimeout(() => void this.refreshPeerStats(peerId), 1000);
      })
      .catch(() => { peer.admission = 'pending'; this.emit(); });
  }

  public declinePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer || !this.isHost) return;
    this.peers.delete(peerId);
    this.emit();
    if (peer.dc.readyState === 'open') {
      const message: ControlMessage = { kind: 'host:declined', issuedAt: Date.now(), recipientInstanceId: peer.remoteInstanceId, recipientChallenge: peer.remoteChallenge };
      const signed = this.hostPrivateKey
        ? signHostProof(this.hostPrivateKey, this.room, message).then((hostSignature) => this.sendControl(peer.dc, { ...message, hostSignature }))
        : Promise.resolve();
      void signed.finally(() => {
        setTimeout(() => {
          try {
            peer.dc.close();
            peer.pc.close();
          } catch {
            // ignore
          }
        }, 120);
      });
    } else {
      try {
        peer.pc.close();
      } catch {
        // ignore
      }
    }
  }

  public kickPeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer || !this.isHost) return;
    this.cancelTransfersForPeer(peerId);
    this.peers.delete(peerId);
    this.emit();
    if (peer.dc.readyState === 'open') {
      const message: ControlMessage = { kind: 'host:kicked', issuedAt: Date.now(), recipientInstanceId: peer.remoteInstanceId, recipientChallenge: peer.remoteChallenge };
      const signed = this.hostPrivateKey
        ? signHostProof(this.hostPrivateKey, this.room, message).then((hostSignature) => this.sendControl(peer.dc, { ...message, hostSignature }))
        : Promise.resolve();
      void signed.finally(() => {
        setTimeout(() => {
          try {
            peer.dc.close();
            peer.pc.close();
          } catch {
            // ignore
          }
        }, 120);
      });
    } else {
      try {
        peer.pc.close();
      } catch {
        // ignore
      }
    }
  }

  public async sendNote(rawText: string): Promise<boolean> {
    const text = rawText.trim();
    if (!text) return false;
    const approved = this.getApprovedPeers();
    if (approved.length === 0) return false;
    const msg: ControlMessage = {
      kind: 'note',
      id: generateUuid(),
      senderName: this.settings.deviceName,
      text,
      sentAt: Date.now(),
    };
    for (const peer of approved) {
      await this.sendControl(peer.dc, msg);
    }
    this.notes = [
      {
        id: msg.id,
        senderName: 'You',
        isSelf: true,
        text,
        sentAt: msg.sentAt,
      },
      ...this.notes,
    ];
    this.emit();
    return true;
  }

  public async sendFiles(files: FileList | File[]): Promise<void> {
    const list = Array.from(files);
    if (list.length === 0 || !this.aesKey) return;
    const approved = this.getApprovedPeers();
    if (approved.length === 0) return;

    await this.holdWakeLock();
    try {
      for (const file of list) {
        for (const peer of approved) {
          await this.sendSingleFile(file, [peer]);
        }
      }
    } finally {
      this.dropWakeLock();
    }
  }

  private async sendSingleFile(file: File, approvedPeers: PeerConnectionRecord[]): Promise<void> {
    if (!this.aesKey) return;
    const id = generateUuid();
    const cleanName = sanitizeFileName(file.name);
    const targetIds = new Set(approvedPeers.map((p) => p.id));
    const sendState: ActiveSendRecord = {
      id,
      cancelled: false,
      peerIds: new Set(),
      pendingPeerIds: new Set(targetIds),
      pendingVerificationPeerIds: new Set(),
      verificationFailed: false,
    };
    this.activeSends.set(id, sendState);

    this.upsertTransfer({
      id,
      name: cleanName,
      size: file.size,
      mime: file.type || 'application/octet-stream',
      direction: 'send',
      transferred: 0,
      pct: 0,
      speedBps: 0,
      etaSec: null,
      status: 'starting',
      detail: `0 B / ${formatBytes(file.size)} · Starting`,
      canCancel: true,
      canSave: false,
      canDiscard: false,
      updatedAt: Date.now(),
    });

    try {
      // Adaptive chunk size: 192 KB when maxMessageSize >= 256 KB, safe 64 KB fallback.
      let minMaxMsg: number | null = null;
      for (const pid of targetIds) {
        const peer = this.peers.get(pid);
        const ms = peer?.pc.sctp?.maxMessageSize;
        if (typeof ms === 'number' && ms > 0) {
          minMaxMsg = minMaxMsg === null ? ms : Math.min(minMaxMsg, ms);
        }
      }
      const chunkSize = computeChunkSize(minMaxMsg);
      const totalChunks = file.size === 0 ? 0 : Math.ceil(file.size / chunkSize);
      if (file.size > MAX_WEB_FILE_BYTES || totalChunks > MAX_WEB_CHUNKS) {
        this.activeSends.delete(id);
        this.updateTransferStatus(id, 'failed', `${formatBytes(file.size)} · File exceeds the 2 GiB / 32,768-chunk transfer limit`, 0, false);
        return;
      }

      const acceptancePromise = new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          sendState.resolveAcceptance = undefined;
          sendState.pendingPeerIds.clear();
          sendState.pendingVerificationPeerIds = new Set(sendState.peerIds);
          resolve(sendState.peerIds.size > 0);
        };
        const timeout = setTimeout(finish, 120_000);
        sendState.resolveAcceptance = finish;
      });

      let offersSent = 0;
      for (const pid of Array.from(targetIds)) {
        const peer = this.peers.get(pid);
        if (!peer || peer.admission !== 'approved' || peer.dc.readyState !== 'open') {
          sendState.pendingPeerIds.delete(pid);
          continue;
        }
        try {
          peer.dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD_BYTES;
        } catch {
          // Browser may clamp threshold silently
        }
        const sent = await this.sendControl(peer.dc, {
          kind: 'file:offer',
          id,
          name: cleanName,
          size: file.size,
          mime: file.type || 'application/octet-stream',
          sha256: '',
          totalChunks,
          chunkSize,
          senderName: this.settings.deviceName,
        });
        if (sent) offersSent++;
        else sendState.pendingPeerIds.delete(pid);
      }
      if (sendState.pendingPeerIds.size === 0 || offersSent === 0) sendState.resolveAcceptance?.();

      const accepted = await acceptancePromise;
      if (!accepted || sendState.cancelled || !this.activeSends.has(id)) {
        this.activeSends.delete(id);
        this.updateTransferStatus(id, sendState.cancelled ? 'cancelled' : 'failed', `${formatBytes(file.size)} · ${sendState.cancelled ? 'Cancelled' : 'Not accepted or timed out'}`, 0, false);
        return;
      }

      // Hash the file incrementally as each ordered batch is read for encryption.
      const shaState = incrementalSha256.create();
      const startedAt = Date.now();
      let lastUiAt = 0;
      let sentAnyOverall = false;

      for (let base = 0; base < totalChunks; base += ENCRYPT_PIPELINE_DEPTH) {
        if (sendState.cancelled) break;
        const batchCount = Math.min(ENCRYPT_PIPELINE_DEPTH, totalChunks - base);
        const tasks: Array<Promise<{ end: number; index: number; plain: Uint8Array; packet: Uint8Array }>> = [];

        for (let k = 0; k < batchCount; k++) {
          const index = base + k;
          const start = index * chunkSize;
          const end = Math.min(file.size, start + chunkSize);
          const iv = getRandomBytes(12);
          const key = this.aesKey;
          tasks.push(
            file
              .slice(start, end)
              .arrayBuffer()
              .then((ab) => {
                const plain = new Uint8Array(ab);
                return aesGcmEncrypt(key, iv, plain).then((ct) => ({ end, index, plain, packet: packBinaryChunk(id, index, iv, ct) }));
              }),
          );
        }

        const batch = (await Promise.all(tasks)).sort((a, b) => a.index - b.index);
        if (sendState.cancelled) break;
        for (const item of batch) shaState.update(item.plain);

        let sentAny = false;
        let lastEnd = 0;
        for (const item of batch) {
          if (sendState.cancelled) break;
          lastEnd = item.end;
          for (const pid of Array.from(sendState.peerIds)) {
            const peer = this.peers.get(pid);
            if (!peer || peer.admission !== 'approved' || peer.dc.readyState !== 'open') continue;
            if (peer.dc.bufferedAmount > BUFFER_HIGH_WATER_BYTES) {
              await waitBufferLow(peer.dc, BUFFER_LOW_THRESHOLD_BYTES, sendState);
            }
            if (!sendState.cancelled && peer.dc.readyState === 'open') {
              peer.dc.send(item.packet as unknown as ArrayBufferView<ArrayBuffer>);
              sentAny = true;
              sentAnyOverall = true;
            }
          }
          if (!sentAny) break;
        }
        if (!sentAny) break;

        const now = Date.now();
        if (base + batchCount >= totalChunks || now - lastUiAt >= UI_PROGRESS_THROTTLE_MS) {
          lastUiAt = now;
          const elapsed = Math.max(0.05, (now - startedAt) / 1000);
          const speed = lastEnd / elapsed;
          const rem = Math.max(0, file.size - lastEnd);
          const pct = file.size > 0 ? Math.min(100, Math.round((lastEnd / file.size) * 100)) : 100;
          this.upsertTransfer({
            id,
            name: cleanName,
            size: file.size,
            mime: file.type || 'application/octet-stream',
            direction: 'send',
            transferred: lastEnd,
            pct,
            speedBps: speed,
            etaSec: speed > 0 ? Math.ceil(rem / speed) : null,
            status: 'active',
            detail: `${formatBytes(lastEnd)} / ${formatBytes(file.size)} · ${formatSpeed(speed)} · ETA ${formatEta(rem, speed)}`,
            canCancel: true,
            canSave: false,
            canDiscard: false,
            updatedAt: now,
          });
        }
      }

      if (!sendState.cancelled && this.activeSends.has(id)) {
        if (totalChunks > 0 && !sentAnyOverall) {
          this.activeSends.delete(id);
          this.updateTransferStatus(id, 'failed', `${formatBytes(file.size)} · Peer disconnected`, 0, false);
          return;
        }
        const sha = toHex(shaState.digest());
        if (sendState.cancelled) return;
        for (const pid of Array.from(sendState.peerIds)) {
          const peer = this.peers.get(pid);
          if (peer && peer.admission === 'approved' && peer.dc.readyState === 'open') {
            await this.sendControl(peer.dc, { kind: 'file:done', id, sha256: sha });
          }
        }
        if (!sendState.cancelled && this.activeSends.has(id)) {
          this.updateTransferStatus(id, 'verifying', `${formatBytes(file.size)} · Sent, verifying`, 100, true);
        }
      }
    } catch (err) {
      this.activeSends.delete(id);
      for (const pid of Array.from(sendState.peerIds)) {
        const peer = this.peers.get(pid);
        if (peer && peer.admission === 'approved' && peer.dc.readyState === 'open') {
          void this.sendControl(peer.dc, { kind: 'file:cancel', id });
        }
      }
      const message = err instanceof Error ? err.message : 'Transfer error';
      this.updateTransferStatus(id, 'failed', `${formatBytes(file.size)} · Failed: ${message}`, 0, false);
    }
  }

  public async acceptIncomingFile(id: string): Promise<void> {
    const rec = this.incoming.get(id);
    if (!rec || rec.accepted || rec.cancelled) return;
    let writer: FileSystemWritableFileStream | null = null;
    let chunks: Array<Uint8Array | null> | null = null;
    const savePicker = (window as Window & {
      showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    }).showSaveFilePicker;
    if (savePicker) {
      try {
        const handle = await savePicker({ suggestedName: rec.name });
        writer = await handle.createWritable();
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        this.notice = { id: generateUuid(), tone: 'warn', title: 'Could not open destination', message: error instanceof Error ? error.message : 'Choose another destination or retry.' };
        this.emit();
        return;
      }
    } else {
      if (rec.size > MAX_FALLBACK_BUFFER_BYTES) {
        this.notice = { id: generateUuid(), tone: 'warn', title: 'Large-file saving unavailable', message: 'This browser does not support direct-to-file saving. Open NATBeam in a Chromium-based browser to receive files larger than 32 MiB safely.' };
        this.emit();
        return;
      }
      chunks = new Array(rec.total).fill(null);
    }
    this.clearOfferExpiry(id);
    rec.writer = writer;
    rec.chunks = chunks;
    rec.hash = incrementalSha256.create();
    rec.accepted = true;
    const item = this.transfers.get(id);
    if (item) this.upsertTransfer({ ...item, status: 'starting', detail: `${formatBytes(rec.size)} · Accepted · Starting`, canAccept: false, canReject: false, canCancel: true, updatedAt: Date.now() });
    const peer = this.peers.get(rec.peerId);
    if (!peer || peer.dc.readyState !== 'open') {
      await writer?.abort().catch(() => {});
      this.incoming.delete(id);
      this.updateTransferStatus(id, 'failed', `${formatBytes(rec.size)} · Peer disconnected`, 0, false);
      return;
    }
    await this.sendControl(peer.dc, { kind: 'file:accept', id });
    if (rec.total === 0 && rec.hasDone) await this.finalizeIncoming(id, peer.dc);
  }

  public async rejectIncomingFile(id: string): Promise<void> {
    const rec = this.incoming.get(id);
    if (!rec || rec.accepted) return;
    this.clearOfferExpiry(id);
    this.incoming.delete(id);
    const peer = this.peers.get(rec.peerId);
    if (peer?.dc.readyState === 'open') await this.sendControl(peer.dc, { kind: 'file:reject', id, reason: 'Recipient declined' });
    this.updateTransferStatus(id, 'discarded', `${formatBytes(rec.size)} · Declined`, 0, false);
  }

  public async cancelTransfer(id: string, fromRemote = false): Promise<void> {
    const sendState = this.activeSends.get(id);
    if (sendState) {
      sendState.cancelled = true;
      sendState.resolveAcceptance?.();
      this.activeSends.delete(id);
      if (!fromRemote) {
        for (const pid of sendState.peerIds) {
          const peer = this.peers.get(pid);
          if (peer && peer.admission === 'approved' && peer.dc.readyState === 'open') {
            void this.sendControl(peer.dc, { kind: 'file:cancel', id });
          }
        }
      }
      const existing = this.transfers.get(id);
      const size = existing?.size ?? 0;
      this.updateTransferStatus(
        id,
        'cancelled',
        `${formatBytes(size)} · ${fromRemote ? 'Cancelled by peer' : 'Cancelled'}`,
        0,
        false,
      );
      return;
    }

    const rec = this.incoming.get(id);
    if (rec) {
      this.clearOfferExpiry(id);
      rec.cancelled = true;
      if (rec.chunks) rec.chunks.length = 0;
      void rec.writer?.abort().catch(() => {});
      this.incoming.delete(id);
      this.revokeBlob(id);
      if (!fromRemote) {
        const peer = this.peers.get(rec.peerId);
        if (peer && peer.dc.readyState === 'open') {
          void this.sendControl(peer.dc, { kind: 'file:cancel', id });
        }
      }
      this.updateTransferStatus(
        id,
        'cancelled',
        `${formatBytes(rec.size)} · ${fromRemote ? 'Cancelled by sender' : 'Cancelled'}`,
        0,
        false,
      );
    }
  }

  public discardReceivedFile(id: string): void {
    this.revokeBlob(id);
    const existing = this.transfers.get(id);
    if (!existing) return;
    this.upsertTransfer({
      ...existing,
      status: 'discarded',
      detail: `${formatBytes(existing.size)} · Cleared from memory`,
      blobUrl: undefined,
      canCancel: false,
      canSave: false,
      canDiscard: false,
      updatedAt: Date.now(),
    });
  }

  public async createDirectOffer(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') {
      this.directSignalStatus = 'WebRTC unavailable in this browser';
      this.emit();
      return;
    }
    if (this.manualPc) {
      try {
        this.manualPc.close();
      } catch {
        // ignore
      }
      this.manualPc = null;
    }
    this.directSignalStatus = 'Gathering candidates…';
    this.emit();
    try {
      const pc = new RTCPeerConnection(buildRtcConfig(this.settings.turn));
      this.manualPc = pc;
      const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
      this.bindDataChannel(`manual-${generateUuid().slice(0, 8)}`, pc, dc);
      await pc.setLocalDescription(await pc.createOffer());
      if (!(await waitIceComplete(pc))) throw new Error('ICE candidate gathering timed out. Retry on a stable network.');
      if (!pc.localDescription?.sdp) throw new Error('Empty SDP offer');
      this.directSignalOut = encodeDirectSignal('NB1', pc.localDescription.sdp);
      this.directSignalStatus = 'Send this Offer (NB1) to Device 2';
    } catch {
      this.directSignalStatus = 'Could not create Offer';
    }
    this.emit();
  }

  public async applyDirectSignal(token: string): Promise<void> {
    try {
      const parsed = decodeDirectSignal(token);
      if (!parsed) {
        this.directSignalStatus = 'Invalid code — expected NB1: or NB2:';
        this.emit();
        return;
      }
      if (parsed.kind === 'NB1') {
        this.isHost = false;
        persistHostRoom(null);
        const pc = new RTCPeerConnection(buildRtcConfig(this.settings.turn));
        this.manualPc = pc;
        pc.ondatachannel = (ev) =>
          this.bindDataChannel(`manual-${generateUuid().slice(0, 8)}`, pc, ev.channel);
        await pc.setRemoteDescription({ type: 'offer', sdp: parsed.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        if (!(await waitIceComplete(pc))) throw new Error('ICE candidate gathering timed out. Retry on a stable network.');
        if (!pc.localDescription?.sdp) throw new Error('Empty SDP answer');
        this.directSignalOut = encodeDirectSignal('NB2', pc.localDescription.sdp);
        this.directSignalStatus = 'Send this Answer (NB2) back to Device 1';
      } else if (parsed.kind === 'NB2' && this.manualPc) {
        await this.manualPc.setRemoteDescription({ type: 'answer', sdp: parsed.sdp });
        this.directSignalStatus = 'Answer applied — connecting…';
      } else {
        this.directSignalStatus = 'Create an Offer first before applying an Answer';
      }
    } catch {
      this.directSignalStatus = 'Could not apply handshake code';
    }
    this.emit();
  }

  public dispose(): void {
    this.stopConnections();
    this.cleanupEphemeralTransfers();
    this.dropWakeLock();
  }

  private getApprovedPeers(): PeerConnectionRecord[] {
    return Array.from(this.peers.values()).filter(
      (p) => p.verified && p.admission === 'approved' && p.dc.readyState === 'open',
    );
  }

  private bindDataChannel(remoteId: string, pc: RTCPeerConnection, dc: RTCDataChannel): void {
    dc.binaryType = 'arraybuffer';
    try {
      dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD_BYTES;
    } catch {
      // ignore
    }

    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      if (state === 'disconnected' || state === 'failed') this.scheduleSwarmRecovery();
      if (state === 'connected' || state === 'completed') {
        this.recoveryAttempted = false;
        if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
        this.recoveryTimer = null;
        void this.refreshPeerStats(remoteId);
      }
    };

    dc.onopen = async () => {
      this.peers.set(remoteId, {
        id: remoteId,
        pc,
        dc,
        remoteInstanceId: '',
        localChallenge: toHex(getRandomBytes(24)),
        remoteChallenge: '',
        name: 'Remote device',
        deviceType: 'desktop',
        os: '',
        browser: '',
        candidateType: 'direct',
        remoteIp: null,
        remotePort: null,
        protocol: null,
        rttMs: null,
        verified: false,
        admission: 'pending',
        remoteIsHost: false,
        transport: 'webrtc',
      });
      this.emit();
      const hello: ControlMessage = {
        kind: 'hello',
        name: this.settings.deviceName,
        deviceType: this.selfClient.deviceType,
        os: this.selfClient.os,
        browser: this.selfClient.browser,
        isHost: this.isHost,
        createdAt: this.roomCreatedAt,
        instanceId: this.myInstanceId,
        issuedAt: Date.now(),
        challenge: this.peers.get(remoteId)?.localChallenge ?? '',
      };
      if (this.isHost && this.hostPrivateKey) {
        hello.hostSignature = await signHostProof(this.hostPrivateKey, this.room, hello);
      }
      await this.sendControl(dc, hello);
    };

    dc.onclose = () => {
      this.cancelTransfersForPeer(remoteId);
      this.peers.delete(remoteId);
      this.emit();
    };

    const earlyChunks = new Map<string, Uint8Array[]>();
    let pendingCtrl = 0;

    const processChunk = async (rawBytes: Uint8Array) => {
      const peer = this.peers.get(remoteId);
      if (!peer || !canProcessBinaryChunk(peer.admission, peer.verified) || !this.aesKey) return;
      let unpacked;
      try {
        unpacked = unpackBinaryChunk(rawBytes);
      } catch {
        return;
      }
      const rec = this.incoming.get(unpacked.id);
      if (!rec || rec.peerId !== remoteId || !rec.accepted) {
        if (pendingCtrl > 0) {
          const list = earlyChunks.get(unpacked.id) ?? [];
          if (list.length < 64) {
            list.push(rawBytes.slice());
            earlyChunks.set(unpacked.id, list);
          }
        }
        return;
      }
      if (rec.cancelled || unpacked.idx < 0 || unpacked.idx >= rec.total || rec.receivedIndexes.has(unpacked.idx)) return;

      let plain: Uint8Array;
      try {
        plain = await aesGcmDecrypt(this.aesKey, unpacked.iv, unpacked.ct);
      } catch {
        rec.cancelled = true;
        if (rec.chunks) rec.chunks.length = 0;
        this.incoming.delete(unpacked.id);
        this.updateTransferStatus(
          unpacked.id,
          'failed',
          `${formatBytes(rec.size)} · Decryption failed`,
          0,
          false,
        );
        return;
      }

      if (rec.cancelled || !this.incoming.has(unpacked.id)) return;
      const expectedBytes = Math.min(rec.chunkSize, rec.size - unpacked.idx * rec.chunkSize);
      if (plain.byteLength !== expectedBytes) {
        await this.cancelTransfer(unpacked.id, true);
        return;
      }
      if (rec.writer) {
        const position = unpacked.idx * rec.chunkSize;
        try { await rec.writer.write({ type: 'write', position, data: plain }); }
        catch { await this.cancelTransfer(unpacked.id, true); return; }
      } else if (rec.chunks) {
        rec.chunks[unpacked.idx] = plain;
      } else {
        return;
      }
      rec.hash?.update(plain);
      rec.receivedIndexes.add(unpacked.idx);
      rec.got++;
      rec.bytes += plain.byteLength;
      if (rec.bytes > rec.size) { await this.cancelTransfer(unpacked.id, true); return; }

      const now = Date.now();
      if (rec.got >= rec.total || !rec.lastUiAt || now - rec.lastUiAt >= UI_PROGRESS_THROTTLE_MS) {
        rec.lastUiAt = now;
        const elapsed = Math.max(0.05, (now - rec.startedAt) / 1000);
        const speed = rec.bytes / elapsed;
        const rem = Math.max(0, rec.size - rec.bytes);
        const pct = rec.size > 0 ? Math.min(100, Math.round((rec.bytes / rec.size) * 100)) : 100;
        this.upsertTransfer({
          id: unpacked.id,
          name: rec.name,
          size: rec.size,
          mime: rec.mime,
          direction: 'receive',
          transferred: rec.bytes,
          pct,
          speedBps: speed,
          etaSec: speed > 0 ? Math.ceil(rem / speed) : null,
          status: 'active',
          detail: `${formatBytes(rec.bytes)} / ${formatBytes(rec.size)} · ${formatSpeed(speed)} · ETA ${formatEta(rem, speed)}`,
          canCancel: true,
          canSave: false,
          canDiscard: false,
          updatedAt: now,
        });
      }

      if (rec.got >= rec.total) {
        if (rec.hasDone || rec.sha256) {
          await this.finalizeIncoming(unpacked.id, dc);
        } else {
          rec.awaitingDone = true;
          this.updateTransferStatus(
            unpacked.id,
            'verifying',
            `${formatBytes(rec.size)} · Verifying SHA-256`,
            100,
            true,
          );
        }
      }
    };

    let inboundChain: Promise<void> = Promise.resolve();
    const handleInbound = async (event: MessageEvent) => {
      const peer = this.peers.get(remoteId);
      const isBinary =
        event.data instanceof ArrayBuffer ||
        ArrayBuffer.isView(event.data) ||
        (typeof Blob !== 'undefined' && event.data instanceof Blob);

      if (isBinary) {
        if (!peer || !canProcessBinaryChunk(peer.admission, peer.verified)) return;
        const rawBytes =
          event.data instanceof ArrayBuffer
            ? new Uint8Array(event.data)
            : ArrayBuffer.isView(event.data)
              ? new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)
              : new Uint8Array(await event.data.arrayBuffer());
        await processChunk(rawBytes);
        return;
      }

      let envelope: ControlEnvelope;
      try {
        envelope = JSON.parse(String(event.data)) as ControlEnvelope;
      } catch {
        return;
      }
      if (!envelope?._wt || !this.aesKey) return;

      pendingCtrl++;
      try {
        let msg: ControlMessage;
        try {
          msg = await decryptControlMessage(this.aesKey, envelope);
        } catch {
          this.notice = {
            id: generateUuid(),
            tone: 'warn',
            title: 'Key mismatch',
            message: 'A peer connected with a different room key. Both devices must use the same invite link.',
          };
          this.emit();
          return;
        }

        if (!peer) return;
        const hostAction = msg.kind === 'host:approved' || msg.kind === 'host:declined' || msg.kind === 'host:kicked';
        if (hostAction) {
          if (this.isHost || !peer.remoteIsHost || !peer.verified || !this.hostPublicJwk ||
              !msg.hostSignature || msg.recipientInstanceId !== this.myInstanceId ||
              msg.recipientChallenge !== peer.localChallenge || Math.abs(Date.now() - Number(msg.issuedAt || 0)) > 120_000 ||
              !(await verifyHostProof(this.hostPublicJwk, msg.hostSignature, this.room, msg))) return;
        } else if (!canProcessControlMessage(peer.admission, peer.verified, msg.kind)) {
          return;
        }

        if (msg.kind === 'hello') {
          const claimsHost = Boolean(msg.isHost);
          if (claimsHost) {
            if (this.isHost || !this.hostPublicJwk || !msg.hostSignature ||
                Math.abs(Date.now() - Number(msg.issuedAt || 0)) > 120_000 ||
                !(await verifyHostProof(this.hostPublicJwk, msg.hostSignature, this.room, msg))) {
              try { peer.dc.close(); peer.pc.close(); } catch { /* ignore */ }
              return;
            }
          } else if (!this.isHost) {
            try { peer.dc.close(); peer.pc.close(); } catch { /* ignore */ }
            return;
          }
          peer.remoteInstanceId = String(msg.instanceId || '');
          peer.remoteChallenge = String(msg.challenge || '');
          if (!peer.remoteInstanceId || !peer.remoteChallenge || peer.remoteChallenge.length > 128) return;
          peer.name = String(msg.name || 'Remote device').slice(0, 40);
          peer.deviceType =
            msg.deviceType === 'mobile' || msg.deviceType === 'tablet' ? msg.deviceType : 'desktop';
          peer.os = String(msg.os || 'Unknown OS').slice(0, 24);
          peer.browser = String(msg.browser || 'Browser').slice(0, 24);
          peer.remoteIsHost = Boolean(msg.isHost);
          peer.verified = true;

          peer.admission = 'pending';
          this.emit();

          if (this.isHost && this.settings.autoAccept) {
            this.acceptPeer(remoteId);
          }
          return;
        }

        if (msg.kind === 'host:approved') {
          this.isHost = false;
          persistHostRoom(null);
          peer.name = String(msg.name || peer.name).slice(0, 40);
          peer.deviceType =
            msg.deviceType === 'mobile' || msg.deviceType === 'tablet'
              ? msg.deviceType
              : peer.deviceType;
          peer.os = String(msg.os || peer.os).slice(0, 24);
          peer.browser = String(msg.browser || peer.browser).slice(0, 24);
          peer.remoteIsHost = true;
          peer.verified = true;
          peer.admission = 'approved';
          this.blockedReason = '';
          this.emit();
          void this.refreshPeerStats(remoteId);
          setTimeout(() => void this.refreshPeerStats(remoteId), 1000);
          return;
        }

        if (msg.kind === 'host:declined' || msg.kind === 'host:kicked') {
          const reason: BlockedReason = msg.kind === 'host:kicked' ? 'kicked' : 'declined';
          this.cancelTransfersForPeer(remoteId);
          this.stopConnections();
          this.blockedReason = reason;
          this.emit();
          return;
        }

        if (msg.kind === 'note') {
          this.notes = [
            {
              id: msg.id || generateUuid(),
              senderName: String(msg.senderName || 'Peer').slice(0, 40),
              isSelf: false,
              text: String(msg.text || ''),
              sentAt: Number(msg.sentAt || Date.now()),
            },
            ...this.notes,
          ];
          this.emit();
          return;
        }

        if (msg.kind === 'file:cancel') {
          const id = String(msg.id || '');
          const incoming = this.incoming.get(id);
          const sending = this.activeSends.get(id);
          if (incoming?.peerId === remoteId || sending?.peerIds.has(remoteId)) {
            await this.cancelTransfer(id, true);
          }
          return;
        }

        if (msg.kind === 'file:offer') {
          const size = Number(msg.size);
          const name = sanitizeFileName(msg.name || 'file.bin');
          const chunkSize = Number(msg.chunkSize || computeChunkSize(null));
          const total = Number(msg.totalChunks);
          const valid = Number.isSafeInteger(size) && size >= 0 && size <= MAX_WEB_FILE_BYTES &&
            Number.isInteger(chunkSize) && chunkSize >= 8 * 1024 && chunkSize <= 192 * 1024 &&
            Number.isSafeInteger(total) && total >= 0 && total <= MAX_WEB_CHUNKS &&
            total === (size === 0 ? 0 : Math.ceil(size / chunkSize)) &&
            typeof msg.id === 'string' && msg.id.length >= 1 && msg.id.length <= 64;
          if (!valid || this.incoming.size >= 8 || this.incoming.has(msg.id)) {
            await this.sendControl(dc, { kind: 'file:reject', id: String(msg.id || ''), reason: 'Invalid or excessive transfer metadata' });
            return;
          }
          const record: IncomingRecord = {
            peerId: remoteId,
            name,
            size,
            mime: typeof msg.mime === 'string' ? msg.mime.slice(0, 128) : 'application/octet-stream',
            sha256: '',
            hasDone: false,
            total,
            chunkSize,
            chunks: null,
            writer: null,
            hash: null,
            accepted: false,
            receivedIndexes: new Set(),
            got: 0,
            bytes: 0,
            startedAt: Date.now(),
            lastUiAt: 0,
            cancelled: false,
            awaitingDone: false,
            finalizing: false,
          };
          this.incoming.set(msg.id, record);
          const expiry = setTimeout(() => {
            const pending = this.incoming.get(msg.id);
            if (pending && !pending.accepted) {
              this.incoming.delete(msg.id);
              this.updateTransferStatus(msg.id, 'discarded', `${formatBytes(pending.size)} · Offer expired`, 0, false);
            }
            this.offerExpiryTimers.delete(msg.id);
          }, 120_000);
          this.offerExpiryTimers.set(msg.id, expiry);
          this.upsertTransfer({
            id: msg.id,
            name,
            size,
            mime: record.mime,
            direction: 'receive',
            transferred: 0,
            pct: 0,
            speedBps: 0,
            etaSec: null,
            status: 'offered',
            detail: `${formatBytes(size)} · Incoming file · Choose Accept to select where to save it`,
            canCancel: false,
            canSave: false,
            canDiscard: false,
            canAccept: true,
            canReject: true,
            updatedAt: Date.now(),
          });
          return;
        }

        if (msg.kind === 'file:done') {
          const rec = this.incoming.get(msg.id);
          if (!rec || rec.peerId !== remoteId || rec.cancelled) return;
          rec.sha256 = String(msg.sha256 || '').toLowerCase();
          if (!/^[a-f0-9]{64}$/.test(rec.sha256)) { await this.cancelTransfer(msg.id, true); return; }
          rec.hasDone = true;
          if (rec.accepted && rec.got >= rec.total) {
            await this.finalizeIncoming(msg.id, dc);
          }
          return;
        }

        if (msg.kind === 'file:accept' || msg.kind === 'file:reject') {
          const send = this.activeSends.get(msg.id);
          if (!send || !send.pendingPeerIds.has(remoteId)) return;
          send.pendingPeerIds.delete(remoteId);
          if (msg.kind === 'file:accept') send.peerIds.add(remoteId);
          if (send.pendingPeerIds.size === 0) send.resolveAcceptance?.();
          return;
        }

        if (msg.kind === 'file:verified') {
          const send = this.activeSends.get(msg.id);
          if (!send || !send.pendingVerificationPeerIds.has(remoteId)) return;
          send.pendingVerificationPeerIds.delete(remoteId);
          if (!msg.verified) send.verificationFailed = true;
          if (send.pendingVerificationPeerIds.size === 0) {
            this.activeSends.delete(msg.id);
            const existing = this.transfers.get(msg.id);
            const size = existing?.size ?? 0;
            const ok = !send.verificationFailed;
            this.updateTransferStatus(
              msg.id,
              ok ? 'verified' : 'mismatch',
              `${formatBytes(size)} · ${ok ? 'All accepted peers verified SHA-256' : 'At least one peer reported a hash mismatch'}`,
              100,
              false,
            );
          }
        }
      } finally {
        pendingCtrl = Math.max(0, pendingCtrl - 1);
        if (pendingCtrl === 0) earlyChunks.clear();
      }
    };
    dc.onmessage = (event) => {
      inboundChain = inboundChain.then(() => handleInbound(event)).catch(() => {});
    };
  }

  private async finalizeIncoming(id: string, dc: RTCDataChannel): Promise<void> {
    const rec = this.incoming.get(id);
    if (!rec || rec.cancelled || !rec.accepted || rec.finalizing) return;
    rec.finalizing = true;
    this.clearOfferExpiry(id);
    try {
      const actualHash = rec.hash ? toHex(rec.hash.digest()) : '';
      const verified = Boolean(rec.sha256) && actualHash === rec.sha256 && rec.bytes === rec.size && rec.got === rec.total;
      if (!verified) {
        await rec.writer?.abort().catch(() => {});
        this.incoming.delete(id);
        if (rec.chunks) rec.chunks.length = 0;
        this.updateTransferStatus(id, 'mismatch', `${formatBytes(rec.size)} · Hash mismatch · discarded`, 100, false);
        await this.sendControl(dc, { kind: 'file:verified', id, verified: false, mode: 'sha256' });
        return;
      }

      if (rec.writer) {
        await rec.writer.close();
        this.incoming.delete(id);
        this.upsertTransfer({
          id, name: rec.name, size: rec.size, mime: rec.mime, direction: 'receive',
          transferred: rec.size, pct: 100, speedBps: 0, etaSec: null,
          status: 'saved', detail: `${formatBytes(rec.size)} · SHA-256 verified · saved to selected location`,
          canCancel: false, canSave: false, canDiscard: false, updatedAt: Date.now(),
        });
      } else {
        const merged = new Uint8Array(rec.size);
        let offset = 0;
        for (let i = 0; i < (rec.chunks?.length ?? 0); i++) {
          const chunk = rec.chunks?.[i];
          if (!chunk) throw new Error('Missing file chunk');
          merged.set(chunk, offset);
          offset += chunk.byteLength;
          if (rec.chunks) rec.chunks[i] = null;
        }
        if (offset !== rec.size) throw new Error('Received file length does not match the offer');
        const url = URL.createObjectURL(new Blob([merged], { type: rec.mime }));
        this.blobUrls.set(id, url);
        this.incoming.delete(id);
        this.upsertTransfer({
          id, name: rec.name, size: rec.size, mime: rec.mime, direction: 'receive',
          transferred: rec.size, pct: 100, speedBps: 0, etaSec: null,
          status: 'verified', detail: `${formatBytes(rec.size)} · SHA-256 verified · ready to save`,
          blobUrl: url, canCancel: false, canSave: true, canDiscard: true, updatedAt: Date.now(),
        });
      }
      await this.sendControl(dc, { kind: 'file:verified', id, verified: true, mode: 'sha256' });
    } catch (err) {
      if (rec.chunks) rec.chunks.length = 0;
      await rec.writer?.abort().catch(() => {});
      this.incoming.delete(id);
      this.revokeBlob(id);
      const message = err instanceof Error ? err.message : 'Verification error';
      this.updateTransferStatus(id, 'failed', `${formatBytes(rec.size)} · Failed: ${message}`, 0, false);
      await this.sendControl(dc, { kind: 'file:verified', id, verified: false, mode: 'sha256' }).catch(() => {});
    }
  }

  private async refreshPeerStats(remoteId: string): Promise<void> {
    const peer = this.peers.get(remoteId);
    if (!peer || peer.admission !== 'approved') return;
    try {
      const stats = await peer.pc.getStats();
      let chosen: RTCIceCandidatePairStats | null = null;
      stats.forEach((report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          if (report.nominated) chosen = report as RTCIceCandidatePairStats;
          else if (!chosen) chosen = report as RTCIceCandidatePairStats;
        }
      });
      if (!chosen) return;
      const pair = chosen as RTCIceCandidatePairStats;
      const loc = pair.localCandidateId
        ? (stats.get(pair.localCandidateId) as Record<string, unknown> | undefined)
        : undefined;
      const rem = pair.remoteCandidateId
        ? (stats.get(pair.remoteCandidateId) as Record<string, unknown> | undefined)
        : undefined;

      peer.candidateType = String(rem?.candidateType ?? loc?.candidateType ?? 'direct');
      peer.remoteIp = typeof rem?.address === 'string' ? rem.address : typeof rem?.ip === 'string' ? rem.ip : null;
      peer.remotePort = typeof rem?.port === 'number' ? rem.port : null;
      peer.protocol = String(rem?.protocol ?? loc?.protocol ?? '').toUpperCase() || null;
      if (typeof pair.currentRoundTripTime === 'number') {
        peer.rttMs = Math.max(1, Math.round(pair.currentRoundTripTime * 1000));
      }
      this.emit();
    } catch {
      // Ignore stats failure
    }
  }

  private scheduleSwarmRecovery(): void {
    if (this.recoveryTimer || this.recoveryAttempted || !this.room || !this.keyRaw) return;
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null;
      if (this.recoveryAttempted || !this.peers.size) return;
      this.recoveryAttempted = true;
      void this.startSwarm(this.room, this.keyRaw, this.isHost, this.hostPublicKey);
    }, 8_000);
  }

  private async sendControl(dc: RTCDataChannel, payload: ControlMessage): Promise<boolean> {
    if (!this.aesKey || dc.readyState !== 'open') return false;
    const envelope = await encryptControlMessage(this.aesKey, payload);
    if (dc.readyState !== 'open') return false;
    dc.send(JSON.stringify(envelope));
    return true;
  }

  private stopConnections(): void {
    this.swarmGen++;
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    for (const ws of this.sockets) {
      try {
        ws.onclose = null;
        ws.close();
      } catch {
        // ignore
      }
    }
    for (const pending of this.pendingOffers.values()) {
      try {
        pending.pc.close();
      } catch {
        // ignore
      }
    }
    for (const peer of this.peers.values()) {
      try {
        peer.dc.onclose = null;
        peer.pc.close();
      } catch {
        // ignore
      }
    }
    this.sockets = [];
    this.pendingOffers.clear();
    this.peers.clear();
  }

  private cancelTransfersForPeer(remoteId: string): void {
    for (const [id, st] of this.activeSends.entries()) {
      st.pendingPeerIds.delete(remoteId);
      st.peerIds.delete(remoteId);
      st.pendingVerificationPeerIds.delete(remoteId);
      if (st.pendingPeerIds.size === 0) st.resolveAcceptance?.();
      if (st.peerIds.size === 0 && st.pendingPeerIds.size === 0) {
        st.cancelled = true;
        this.activeSends.delete(id);
        const item = this.transfers.get(id);
        this.updateTransferStatus(id, 'cancelled', `${formatBytes(item?.size ?? 0)} · No receiving peers remain`, 0, false);
      } else if (st.pendingVerificationPeerIds.size === 0 && this.transfers.get(id)?.status === 'verifying') {
        this.activeSends.delete(id);
        this.updateTransferStatus(id, st.verificationFailed ? 'mismatch' : 'failed', `${formatBytes(this.transfers.get(id)?.size ?? 0)} · A peer disconnected before verification completed`, 100, false);
      }
    }
    for (const [id, rec] of this.incoming.entries()) {
      if (rec.peerId === remoteId) {
        this.clearOfferExpiry(id);
        rec.cancelled = true;
        if (rec.chunks) rec.chunks.length = 0;
        void rec.writer?.abort().catch(() => {});
        this.incoming.delete(id);
        this.revokeBlob(id);
        this.updateTransferStatus(
          id,
          'cancelled',
          `${formatBytes(rec.size)} · Cancelled (peer disconnected)`,
          0,
          false,
        );
      }
    }
  }

  private cleanupEphemeralTransfers(): void {
    for (const timer of this.offerExpiryTimers.values()) clearTimeout(timer);
    this.offerExpiryTimers.clear();
    for (const rec of this.incoming.values()) {
      rec.cancelled = true;
      if (rec.chunks) rec.chunks.length = 0;
      void rec.writer?.abort().catch(() => {});
    }
    this.incoming.clear();
    for (const st of this.activeSends.values()) {
      st.cancelled = true;
      st.resolveAcceptance?.();
    }
    this.activeSends.clear();
    for (const url of this.blobUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    this.blobUrls.clear();
  }

  private revokeBlob(id: string): void {
    const url = this.blobUrls.get(id);
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
      this.blobUrls.delete(id);
    }
  }

  private upsertTransfer(item: TransferItem): void {
    this.transfers.set(item.id, item);
    this.emit();
  }

  private updateTransferStatus(
    id: string,
    status: TransferItem['status'],
    detail: string,
    pct: number,
    canCancel: boolean,
  ): void {
    const existing = this.transfers.get(id);
    if (!existing) return;
    this.upsertTransfer({
      ...existing,
      status,
      detail,
      pct,
      speedBps: 0,
      etaSec: null,
      canCancel,
      canSave: status === 'saved' || status === 'verified' || status === 'verified_gcm' ? existing.canSave : false,
      canDiscard: status === 'saved' || status === 'verified' || status === 'verified_gcm' ? existing.canDiscard : false,
      updatedAt: Date.now(),
    });
  }

  private clearOfferExpiry(id: string): void {
    const timer = this.offerExpiryTimers.get(id);
    if (timer) clearTimeout(timer);
    this.offerExpiryTimers.delete(id);
  }

  private updateAddressBar(): void {
    if (typeof location === 'undefined') return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    try {
      history.replaceState(
        null,
        '',
        `?room=${encodeURIComponent(this.room)}#k=${encodeURIComponent(this.keyRaw)}&h=${encodeURIComponent(this.hostPublicKey)}`,
      );
    } catch {
      // ignore
    }
  }

  private async holdWakeLock(): Promise<void> {
    if (this.wakeLock || !navigator.wakeLock?.request) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => {
        this.wakeLock = null;
      });
    } catch {
      // ignore
    }
  }

  private dropWakeLock(): void {
    if (this.wakeLock) {
      void this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }
}
