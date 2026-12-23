import { deflateSync, inflateSync } from 'fflate';
import type { ClientInfo, DeviceType, PeerAdmissionState, TurnConfig } from './types';

export const DEFAULT_WEB_BASE_URL = 'https://lmehdi.netlify.app/';
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PEER_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const DATA_CHANNEL_LABEL = 'natbeam-wt';
export const MAX_ACTIVE_TRACKERS = 5;
export const FEED_CACHE_TTL_MS = 6 * 3600 * 1000;
export const UI_PROGRESS_THROTTLE_MS = 120;
export const BUFFER_LOW_THRESHOLD_BYTES = 2 * 1024 * 1024;
export const BUFFER_HIGH_WATER_BYTES = 8 * 1024 * 1024;
export const ENCRYPT_PIPELINE_DEPTH = 4;

export const DEFAULT_TRACKERS: readonly string[] = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.novage.com.ua',
];

export const TRACKERS_FEED_URL =
  'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all_ws.txt';

export const DEFAULT_STUN_SERVERS: readonly RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const SAS_WORDS: readonly string[] = [
  'amber', 'anchor', 'arch', 'atlas', 'badge', 'beacon', 'birch', 'bridge',
  'canyon', 'cedar', 'cinder', 'cobalt', 'comet', 'compass', 'copper', 'coral',
  'crane', 'crest', 'drift', 'ember', 'falcon', 'fjord', 'flint', 'frost',
  'glacier', 'granite', 'harbor', 'hawk', 'horizon', 'ivory', 'juniper', 'keel',
  'lantern', 'larch', 'ledge', 'lichen', 'linden', 'maple', 'marble', 'meadow',
  'mesa', 'north', 'oak', 'ochre', 'orbit', 'osprey', 'pebble', 'pine',
  'plume', 'prism', 'quartz', 'raven', 'ridge', 'river', 'sable', 'sage',
  'signal', 'slate', 'sparrow', 'spire', 'spruce', 'stone', 'summit', 'timber',
];

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

export function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const b = getRandomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(encoded: string): Uint8Array {
  const normalized = encoded.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '==='.slice((normalized.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toLatin1BinaryString(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i]);
  }
  return s;
}

export function generateRoomCode(randomSource?: Uint8Array): string {
  const bytes = randomSource ?? getRandomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    if (i === 3) out += '-';
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return raw.trim().toUpperCase();
}

export function isValidRoomCode(code: string): boolean {
  const pattern = new RegExp(`^[${ROOM_ALPHABET}]{4}-[${ROOM_ALPHABET}]{4}$`);
  return pattern.test(code.trim().toUpperCase());
}

export function generatePeerId(randomSource?: Uint8Array): string {
  const bytes = randomSource ?? getRandomBytes(12);
  let out = '-NB0001-';
  for (let i = 0; i < 12; i++) {
    out += PEER_ID_CHARS[bytes[i] % PEER_ID_CHARS.length];
  }
  return out;
}

export function normalizeWebBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_WEB_BASE_URL;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return DEFAULT_WEB_BASE_URL;
    }
    const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
    return `${url.origin}${path}`;
  } catch {
    return DEFAULT_WEB_BASE_URL;
  }
}

export function buildInviteUrl(baseUrl: string, roomCode: string, keyB64u: string, hostPublicKey = ''): string {
  const base = normalizeWebBaseUrl(baseUrl);
  const normalizedRoom = normalizeRoomCode(roomCode);
  const fragment = new URLSearchParams({ k: keyB64u });
  if (hostPublicKey) fragment.set('h', hostPublicKey);
  return `${base}?room=${encodeURIComponent(normalizedRoom)}#${fragment.toString()}`;
}

export interface ParsedInvite {
  room: string;
  key: string | null;
  hostKey: string | null;
  hasKey: boolean;
}

export function parseInviteInput(raw: string): ParsedInvite | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes('?room=') || trimmed.includes('#k=') || /^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed, DEFAULT_WEB_BASE_URL);
      const roomParam = url.searchParams.get('room');
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
      const keyParam = hashParams.get('k');
      if (roomParam && roomParam.trim().length > 0) {
        return {
          room: normalizeRoomCode(roomParam),
          key: keyParam && keyParam.trim().length > 0 ? keyParam.trim() : null,
          hostKey: hashParams.get('h')?.trim() || null,
          hasKey: Boolean(keyParam && keyParam.trim().length > 0),
        };
      }
    } catch {
      return null;
    }
  }

  const normalized = normalizeRoomCode(trimmed);
  if (/^[A-Z0-9-]{4,16}$/.test(normalized)) {
    return { room: normalized, key: null, hostKey: null, hasKey: false };
  }
  return null;
}

export function canonicalizeWssUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'wss:') return null;
    const port = u.port && u.port !== '443' ? `:${u.port}` : '';
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
    return `wss://${u.hostname.toLowerCase()}${port}${path}${u.search}`;
  } catch {
    return null;
  }
}

export function mergeTrackers(
  customTrackers: readonly string[],
  feedTrackers: readonly string[],
  defaults: readonly string[] = DEFAULT_TRACKERS,
  maxActive: number = MAX_ACTIVE_TRACKERS,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of [customTrackers, feedTrackers, defaults]) {
    for (const item of list) {
      const canon = canonicalizeWssUrl(item);
      if (!canon || seen.has(canon)) continue;
      seen.add(canon);
      out.push(canon);
      if (out.length >= maxActive) return out;
    }
  }
  return out;
}

export function sortTrackersByStatusAndLatency(
  urls: readonly string[],
  statusMap: ReadonlyMap<string, string>,
  latencyMap: ReadonlyMap<string, number | null>,
): string[] {
  const weight = (status: string): number => {
    if (status === 'connected') return 0;
    if (status === 'connecting') return 1;
    if (status === 'closed') return 2;
    return 3;
  };
  return [...urls].sort((a, b) => {
    const sa = statusMap.get(a) ?? 'ready';
    const sb = statusMap.get(b) ?? 'ready';
    if (weight(sa) !== weight(sb)) return weight(sa) - weight(sb);
    const la = latencyMap.get(a) ?? 99999;
    const lb = latencyMap.get(b) ?? 99999;
    return la - lb;
  });
}

export function buildRtcConfig(turn?: TurnConfig): RTCConfiguration {
  const iceServers: RTCIceServer[] = [...DEFAULT_STUN_SERVERS];
  if (turn?.enabled && turn.url.trim()) {
    const server: RTCIceServer = { urls: turn.url.trim() };
    if (turn.username.trim()) server.username = turn.username.trim();
    if (turn.credential) server.credential = turn.credential;
    iceServers.push(server);
  }
  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

export function computeChunkSize(maxMessageSize?: number | null): number {
  const ms = typeof maxMessageSize === 'number' && maxMessageSize > 0 ? maxMessageSize : 65536;
  // Adaptive per protocol spec: 192 KB when negotiated maxMessageSize >= 256 KB, safe 64 KB fallback.
  if (ms >= 256 * 1024) {
    return Math.min(192 * 1024, ms - 512);
  }
  return Math.max(8 * 1024, Math.min(64 * 1024 - 256, ms - 256));
}

export function packBinaryChunk(
  id: string,
  chunkIndex: number,
  iv: Uint8Array,
  ctWithTag: Uint8Array,
): Uint8Array {
  if (iv.byteLength !== 12) {
    throw new Error('IV must be exactly 12 bytes');
  }
  const idBytes = TEXT_ENCODER.encode(id);
  if (idBytes.byteLength === 0 || idBytes.byteLength > 255) {
    throw new Error('Transfer ID length must be between 1 and 255 bytes');
  }
  const out = new Uint8Array(1 + idBytes.byteLength + 4 + 12 + ctWithTag.byteLength);
  out[0] = idBytes.byteLength;
  out.set(idBytes, 1);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(
    1 + idBytes.byteLength,
    chunkIndex >>> 0,
    false,
  );
  out.set(iv, 1 + idBytes.byteLength + 4);
  out.set(ctWithTag, 1 + idBytes.byteLength + 4 + 12);
  return out;
}

export interface UnpackedChunk {
  id: string;
  idx: number;
  iv: Uint8Array;
  ct: Uint8Array;
}

export function unpackBinaryChunk(packet: Uint8Array): UnpackedChunk {
  if (packet.byteLength < 1 + 1 + 4 + 12 + 16) {
    throw new Error('Binary chunk frame too short');
  }
  const idLen = packet[0];
  const headerLen = 1 + idLen + 4 + 12;
  if (idLen === 0 || packet.byteLength < headerLen + 16) {
    throw new Error('Malformed binary chunk header');
  }
  const dv = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  return {
    id: TEXT_DECODER.decode(packet.subarray(1, 1 + idLen)),
    idx: dv.getUint32(1 + idLen, false),
    iv: packet.subarray(1 + idLen + 4, 1 + idLen + 16),
    ct: packet.subarray(1 + idLen + 16),
  };
}

export function encodeDirectSignal(kind: 'NB1' | 'NB2', sdp: string, forceRaw = false): string {
  const payload = TEXT_ENCODER.encode(JSON.stringify({ s: sdp }));
  if (forceRaw) {
    return `${kind}:r:${toBase64Url(payload)}`;
  }
  try {
    const compressed = deflateSync(payload, { level: 9 });
    return `${kind}:z:${toBase64Url(compressed)}`;
  } catch {
    return `${kind}:r:${toBase64Url(payload)}`;
  }
}

export function decodeDirectSignal(token: string): { kind: 'NB1' | 'NB2'; sdp: string } | null {
  const match = token.trim().match(/^(NB1|NB2):(z|r):([A-Za-z0-9_-]+)$/);
  if (!match) return null;
  const kind = match[1] as 'NB1' | 'NB2';
  const mode = match[2];
  const rawBytes = fromBase64Url(match[3]);
  const jsonBytes = mode === 'z' ? inflateSync(rawBytes) : rawBytes;
  const parsed = JSON.parse(TEXT_DECODER.decode(jsonBytes)) as { s?: unknown };
  if (typeof parsed.s !== 'string' || !parsed.s.trim()) return null;
  return { kind, sdp: parsed.s };
}

export function resolveHostTieBreaker(
  self: { isHost: boolean; createdAt: number; instanceId: string },
  remote: { isHost: boolean; createdAt: number; instanceId: string },
): boolean {
  if (self.isHost && remote.isHost) {
    if (self.createdAt !== remote.createdAt) {
      return self.createdAt < remote.createdAt;
    }
    return self.instanceId < remote.instanceId;
  }
  if (!self.isHost && !remote.isHost) {
    return self.instanceId < remote.instanceId;
  }
  return self.isHost;
}

const PRE_ADMISSION_KINDS = new Set(['hello']);

export function canProcessControlMessage(
  admission: PeerAdmissionState,
  verified: boolean,
  kind: string,
): boolean {
  if (PRE_ADMISSION_KINDS.has(kind)) return true;
  return verified && admission === 'approved';
}

export function canProcessBinaryChunk(admission: PeerAdmissionState, verified: boolean): boolean {
  return verified && admission === 'approved';
}

export function sanitizeFileName(name: string): string {
  const cleaned = String(name || 'file.bin')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 180);
  return cleaned || 'file.bin';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(remainingBytes: number, bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0 || remainingBytes <= 0) return '—';
  const seconds = Math.ceil(remainingBytes / bytesPerSec);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function pathLabel(candidateType: string, transport: 'webrtc' | 'lan' = 'webrtc'): string {
  if (transport === 'lan') return 'Local Wi-Fi (Direct TCP)';
  const normalized = candidateType.toLowerCase();
  if (normalized === 'host') return 'Local Wi-Fi (LAN)';
  if (normalized === 'srflx') return 'Direct NAT (STUN)';
  if (normalized === 'prflx') return 'Peer-reflexive NAT';
  if (normalized === 'relay') return 'Relay (TURN)';
  return 'Direct P2P';
}

export function detectClient(userAgent?: string): ClientInfo {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const lo = ua.toLowerCase();
  const deviceType: DeviceType = /ipad|tablet|playbook|silk/.test(lo)
    ? 'tablet'
    : /mobi|android|iphone|ipod/.test(lo)
      ? 'mobile'
      : 'desktop';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /Mac OS X/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Unknown OS';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Firefox\//i.test(ua)
      ? 'Firefox'
      : /Chrome\//i.test(ua)
        ? 'Chrome'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  return { deviceType, os, browser };
}

export function defaultDeviceName(client: ClientInfo): string {
  if (client.os === 'Android') return 'Android Phone';
  if (client.os === 'iOS') return 'iPhone / iPad';
  if (client.os === 'Unknown OS') return 'NATBeam Device';
  return `${client.os} ${client.deviceType === 'desktop' ? 'PC' : 'Device'}`;
}

export function isTurnUrlValid(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^turns?:[^/\s]+(:\d+)?(\?.*)?$/i.test(trimmed);
}
