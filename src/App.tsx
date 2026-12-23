import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Settings, WifiOff } from 'lucide-react';
import { NatBeamEngine, type EngineSnapshot } from './core/engine';
import {
  buildInviteUrl,
  generateRoomCode,
  normalizeRoomCode,
  parseInviteInput,
} from './core/protocol';
import {
  clearTrackerCache,
  loadPersistedHostRoom,
  loadSettings,
  saveSettings,
} from './core/settings';
import type { AppSettings } from './core/types';
import { PairingCard } from './components/PairingCard';
import { TransferZone } from './components/TransferZone';
import { SharedClipboard } from './components/SharedClipboard';
import { PeersPanel } from './components/PeersPanel';
import { TrackersPanel } from './components/TrackersPanel';
import { DirectHandshakePanel } from './components/DirectHandshakePanel';
import { QrModal } from './components/QrModal';
import { QrScannerModal } from './components/QrScannerModal';
import { SettingsSheet } from './components/SettingsSheet';
import { AndroidProjectModal } from './components/AndroidProjectModal';

interface QrDialogState {
  open: boolean;
  title: string;
  subtitle: string;
  payload: string;
  sasLabel?: string;
  copyLabel: string;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const engineRef = useRef<NatBeamEngine | null>(null);
  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [androidOpen, setAndroidOpen] = useState(false);
  const [qrState, setQrState] = useState<QrDialogState>({
    open: false,
    title: '',
    subtitle: '',
    payload: '',
    copyLabel: 'Copy Invite Link',
  });

  useEffect(() => {
    const initialSettings = loadSettings();
    const engine = new NatBeamEngine(initialSettings);
    engineRef.current = engine;
    const unsubscribe = engine.subscribe((next) => setSnap(next));

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const bootRoom = searchParams.get('room');
    const bootKey = hashParams.get('k') || undefined;
    const bootHostKey = hashParams.get('h') || undefined;
    const savedHostRoom = loadPersistedHostRoom();
    const normalizedBoot = bootRoom ? normalizeRoomCode(bootRoom) : '';
    const bootAsHost = Boolean(
      !normalizedBoot || (savedHostRoom && savedHostRoom === normalizedBoot),
    );

    void engine.startSwarm(normalizedBoot || generateRoomCode(), bootKey, bootAsHost, bootHostKey);

    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = event.clipboardData?.files;
      if (items && items.length > 0) {
        void engine.sendFiles(items);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('paste', onPaste);

    return () => {
      unsubscribe();
      engine.dispose();
      engineRef.current = null;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  const inviteUrl = useMemo(() => {
    if (!snap?.room || !snap?.keyRaw) return '';
    return buildInviteUrl(settings.webBaseUrl, snap.room, snap.keyRaw, snap.hostPublicKey);
  }, [settings.webBaseUrl, snap?.room, snap?.keyRaw, snap?.hostPublicKey]);

  const approvedCount = snap
    ? snap.peers.filter((p) => p.verified && p.admission === 'approved').length
    : 0;
  const hasPendingGuest = snap
    ? snap.peers.some((p) => p.verified && p.admission === 'pending')
    : false;
  const canSend = approvedCount > 0 && !snap?.blockedReason;

  const handleCopyLink = useCallback(async (): Promise<boolean> => {
    if (!inviteUrl) return false;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      return true;
    } catch {
      return false;
    }
  }, [inviteUrl]);

  const handleShowPairQr = useCallback(() => {
    if (!snap || !inviteUrl) return;
    const sas = snap.sasWords.length >= 2 ? `Verify: ${snap.sasWords[0]}-${snap.sasWords[1]}` : '';
    setQrState({
      open: true,
      title: 'Scan to join',
      subtitle: `Room ${snap.room} · Opens HTTPS invite link`,
      payload: inviteUrl,
      sasLabel: sas,
      copyLabel: 'Copy Invite Link',
    });
  }, [snap, inviteUrl]);

  const handleShowSignalQr = useCallback((token: string) => {
    const isAnswer = token.startsWith('NB2:');
    setQrState({
      open: true,
      title: isAnswer ? 'Answer QR Code' : 'Offer QR Code',
      subtitle: isAnswer
        ? 'Scan on Device 1 to finish pairing'
        : 'Scan on Device 2 to create an answer',
      payload: token,
      copyLabel: 'Copy Code',
    });
  }, []);

  const handleJoinRoom = useCallback((roomCode: string, key: string | null, hostKey: string | null) => {
    const engine = engineRef.current;
    if (!engine || !key || !hostKey) return;
    void engine.startSwarm(roomCode, key, false, hostKey);
  }, []);

  const handleQrScanned = useCallback(
    (rawText: string) => {
      setScannerOpen(false);
      const trimmed = rawText.trim();
      if (trimmed.startsWith('NB1:') || trimmed.startsWith('NB2:')) {
        void engineRef.current?.applyDirectSignal(trimmed);
        return;
      }
      const parsed = parseInviteInput(trimmed);
      if (parsed) {
        if (parsed.key && parsed.hostKey) void engineRef.current?.startSwarm(parsed.room, parsed.key, false, parsed.hostKey);
      }
    },
    [],
  );

  const handleSaveSettings = useCallback((next: AppSettings, reconnect: boolean) => {
    const saved = saveSettings(next);
    setSettings(saved);
    engineRef.current?.updateSettings(saved, reconnect);
  }, []);

  const handleAddTracker = useCallback(
    (url: string) => {
      if (settings.customTrackers.includes(url)) return;
      const next = saveSettings({
        ...settings,
        customTrackers: [...settings.customTrackers, url],
      });
      setSettings(next);
      engineRef.current?.updateSettings(next, true);
    },
    [settings],
  );

  const handleRemoveTracker = useCallback(
    (url: string) => {
      const next = saveSettings({
        ...settings,
        customTrackers: settings.customTrackers.filter((t) => t !== url),
      });
      setSettings(next);
      engineRef.current?.updateSettings(next, true);
    },
    [settings],
  );

  const handleClearCache = useCallback(() => {
    clearTrackerCache();
    engineRef.current?.clearCache();
  }, []);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-4 py-3.5 sm:px-6">
          <a
            href="#top"
            className="text-lg font-extrabold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            NATBeam
          </a>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-6 text-sm font-medium text-ink-secondary md:flex"
          >
            <a
              href="#transfers"
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              Transfer
            </a>
            <a
              href="#direct-handshake"
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
            >
              Direct Handshake
            </a>
            <button
              type="button"
              onClick={() => setAndroidOpen(true)}
              className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Android Source
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs text-ink-secondary">
            Zero-account encrypted peer-to-peer transfer · AES-256-GCM + SHA-256
          </p>
          <p className="font-mono text-xs text-ink-tertiary tabular-nums">
            {approvedCount} connected
          </p>
        </div>

        {isOffline && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-xs text-amber-900"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
            <span>
              <strong>Offline mode.</strong> Reconnect to Wi-Fi or mobile data to discover peers, or use Direct handshake.
            </span>
          </div>
        )}

        {snap?.notice && (
          <div
            role="alert"
            className={`rounded-xl border px-4 py-3 text-xs ${
              snap.notice.tone === 'error'
                ? 'border-red-200 bg-bad-soft text-red-900'
                : snap.notice.tone === 'warn'
                  ? 'border-amber-200 bg-warn-soft text-amber-900'
                  : 'border-blue-200 bg-brand-soft text-blue-950'
            }`}
          >
            <strong>{snap.notice.title}: </strong>
            {snap.notice.message}
          </div>
        )}

        {snap?.blockedReason && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-warn-soft px-4 py-3 text-xs text-amber-950"
          >
            <span>
              {snap.blockedReason === 'kicked' ? (
                <>
                  <strong>Disconnected by host.</strong> Send a new request and wait for host approval to rejoin.
                </>
              ) : (
                <>
                  <strong>Join request declined.</strong> The host declined access to this room.
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => engineRef.current?.requestRejoin()}
              className="min-h-[36px] rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-50 whitespace-nowrap cursor-pointer"
            >
              Request to join again
            </button>
          </div>
        )}

        {snap && (
          <>
            <PairingCard
              room={snap.room}
              sasWords={snap.sasWords}
              isHost={snap.isHost}
              onCopyLink={handleCopyLink}
              onShowQr={handleShowPairQr}
              onScanQr={() => setScannerOpen(true)}
              onJoinRoom={handleJoinRoom}
            />

            <div
              id="transfers"
              className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.55fr_1fr]"
            >
              <div className="space-y-4">
                <TransferZone
                  canSend={canSend}
                  isHost={snap.isHost}
                  hasPendingGuest={hasPendingGuest}
                  transfers={snap.transfers}
                  onSendFiles={(files) => void engineRef.current?.sendFiles(files)}
                  onCancelTransfer={(id) => void engineRef.current?.cancelTransfer(id, false)}
                  onDiscardTransfer={(id) => engineRef.current?.discardReceivedFile(id)}
                  onAcceptTransfer={(id) => void engineRef.current?.acceptIncomingFile(id)}
                  onRejectTransfer={(id) => void engineRef.current?.rejectIncomingFile(id)}
                />

                <SharedClipboard
                  canSend={canSend}
                  isHost={snap.isHost}
                  hasPendingGuest={hasPendingGuest}
                  notes={snap.notes}
                  onSendNote={(text) =>
                    engineRef.current ? engineRef.current.sendNote(text) : Promise.resolve(false)
                  }
                />
              </div>

              <div className="space-y-4">
                <PeersPanel
                  peers={snap.peers}
                  isHost={snap.isHost}
                  blockedReason={snap.blockedReason}
                  onAcceptPeer={(id) => engineRef.current?.acceptPeer(id)}
                  onDeclinePeer={(id) => engineRef.current?.declinePeer(id)}
                  onKickPeer={(id) => engineRef.current?.kickPeer(id)}
                />

                <TrackersPanel
                  trackers={snap.trackers}
                  feedUpdatedAt={snap.feedUpdatedAt}
                  onRetry={() => engineRef.current?.retryTrackers()}
                  onSyncFeed={() =>
                    engineRef.current
                      ? engineRef.current.syncLiveTrackers(true)
                      : Promise.resolve(false)
                  }
                  onAddTracker={handleAddTracker}
                  onRemoveTracker={handleRemoveTracker}
                />

                <DirectHandshakePanel
                  signalOut={snap.directSignalOut}
                  signalStatus={snap.directSignalStatus}
                  onCreateOffer={() =>
                    engineRef.current
                      ? engineRef.current.createDirectOffer()
                      : Promise.resolve()
                  }
                  onApplySignal={(token) =>
                    engineRef.current
                      ? engineRef.current.applyDirectSignal(token)
                      : Promise.resolve()
                  }
                  onShowSignalQr={handleShowSignalQr}
                />

                <section className="rounded-2xl border border-line bg-surface p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-ink">Android Studio + GitHub Actions</h2>
                      <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                        Download the complete Kotlin + Compose Material 3 repository ZIP with CI/CD workflow, Gradle version catalog, NSD/Wi-Fi Direct, WebRTC, foreground service, and unit tests.
                      </p>
                    </div>
                    <Code2 className="h-4 w-4 shrink-0 text-ink-tertiary" aria-hidden="true" />
                  </div>
                  <button
                    type="button"
                    onClick={() => setAndroidOpen(true)}
                    className="mt-3.5 inline-flex min-h-[38px] items-center rounded-lg border border-line bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap cursor-pointer"
                  >
                    Browse & Download Full ZIP
                  </button>
                </section>
              </div>
            </div>
          </>
        )}
      </main>

      <QrModal
        open={qrState.open}
        title={qrState.title}
        subtitle={qrState.subtitle}
        payload={qrState.payload}
        sasLabel={qrState.sasLabel}
        copyLabel={qrState.copyLabel}
        onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
      />

      <QrScannerModal
        open={scannerOpen}
        onScan={handleQrScanned}
        onClose={() => setScannerOpen(false)}
      />

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        onSave={handleSaveSettings}
        onClearCache={handleClearCache}
        onClose={() => setSettingsOpen(false)}
      />

      <AndroidProjectModal open={androidOpen} onClose={() => setAndroidOpen(false)} />
    </div>
  );
}
