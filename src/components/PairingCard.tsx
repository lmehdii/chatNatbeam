import React, { useState } from 'react';
import { Check, Copy, Link2, QrCode, ScanLine, X } from 'lucide-react';
import { parseInviteInput } from '../core/protocol';

interface PairingCardProps {
  room: string;
  sasWords: string[];
  isHost: boolean;
  onCopyLink: () => Promise<boolean>;
  onShowQr: () => void;
  onScanQr: () => void;
  onJoinRoom: (room: string, key: string | null, hostKey: string | null) => void;
}

export const PairingCard: React.FC<PairingCardProps> = ({
  room,
  sasWords,
  isHost,
  onCopyLink,
  onShowQr,
  onScanQr,
  onJoinRoom,
}) => {
  const [roomCopied, setRoomCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinValue, setJoinValue] = useState('');
  const [joinError, setJoinError] = useState('');

  const handleRoomClick = async () => {
    const ok = await onCopyLink();
    if (ok) {
      setRoomCopied(true);
      setTimeout(() => setRoomCopied(false), 1500);
    }
  };

  const handleCopyClick = async () => {
    const ok = await onCopyLink();
    if (ok) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1600);
    }
  };

  const handleJoinSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseInviteInput(joinValue);
    if (!parsed || !parsed.key || !parsed.hostKey) {
      setJoinError('A room code alone cannot authenticate a host. Paste the complete NATBeam invite link or scan its QR code.');
      return;
    }
    setJoinError('');
    setJoinValue('');
    setJoinOpen(false);
    onJoinRoom(parsed.room, parsed.key, parsed.hostKey);
  };

  const sasLabel = sasWords.length >= 2 ? `${sasWords[0]}-${sasWords[1]}` : '—';

  return (
    <section
      aria-label="Room pairing"
      className="rounded-2xl border border-line bg-surface p-5 sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-tertiary">
        <span className="font-semibold text-ink-secondary">AES-256-GCM</span>
        <span className="inline-flex items-center gap-2.5 font-mono tabular-nums text-ink-secondary">
          <span aria-hidden="true" className="text-ink-tertiary">·</span>
          <span>Verify: {sasLabel}</span>
        </span>
        <span className="inline-flex items-center gap-2.5 font-medium text-ink-secondary">
          <span aria-hidden="true" className="text-ink-tertiary">·</span>
          <span>{isHost ? 'Host' : 'Guest'}</span>
        </span>
        <span className="hidden items-center gap-2.5 sm:inline-flex">
          <span aria-hidden="true">·</span>
          <span>Key stays in invite link fragment</span>
        </span>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="grid grid-cols-[1fr_auto] gap-2.5 sm:flex sm:items-center">
            <button
              type="button"
              onClick={handleRoomClick}
              title="Tap to copy invite link"
              aria-label={`Room code ${room}. Tap to copy invite link`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 font-mono text-lg font-bold tracking-wider text-ink tabular-nums transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{roomCopied ? 'Link copied' : room || '—'}</span>
              {roomCopied ? (
                <Check className="h-4 w-4 text-ok" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-ink-tertiary" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleCopyClick}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {linkCopied ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Link2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{linkCopied ? 'Copied' : 'Copy Link'}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-2.5">
            <button
              type="button"
              onClick={onShowQr}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 sm:gap-2 sm:px-4 sm:text-sm cursor-pointer"
            >
              <QrCode className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
              <span>Show QR</span>
            </button>

            <button
              type="button"
              onClick={onScanQr}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 sm:gap-2 sm:px-4 sm:text-sm cursor-pointer"
            >
              <ScanLine className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
              <span>Scan QR</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setJoinOpen((prev) => !prev);
                setJoinError('');
              }}
              aria-expanded={joinOpen}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 sm:hidden cursor-pointer"
            >
              {joinOpen ? (
                <>
                  <X className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
                  <span>Close</span>
                </>
              ) : (
                <span>Join Room</span>
              )}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setJoinOpen((prev) => !prev);
            setJoinError('');
          }}
          aria-expanded={joinOpen}
          className="hidden min-h-[44px] items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 whitespace-nowrap shrink-0 sm:inline-flex cursor-pointer"
        >
          {joinOpen ? (
            <>
              <X className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
              <span>Close</span>
            </>
          ) : (
            <span>Join Room</span>
          )}
        </button>
      </div>

      {joinOpen && (
        <form
          onSubmit={handleJoinSubmit}
          className="mt-4 border-t border-line pt-4"
        >
          <label htmlFor="join-room-input" className="mb-1.5 block text-xs font-medium text-ink-secondary">
            Paste the complete invite link
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              id="join-room-input"
              type="text"
              value={joinValue}
              onChange={(e) => {
                setJoinValue(e.target.value);
                if (joinError) setJoinError('');
              }}
              placeholder="https://…/?room=XXXX-XXXX#k=…&h=…"
              autoFocus
              className="min-h-[44px] min-w-[220px] flex-1 rounded-xl border border-line bg-canvas px-3.5 font-mono text-xs text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connect
            </button>
          </div>
          {joinError && (
            <p role="alert" className="mt-2 text-xs font-medium text-bad">
              {joinError}
            </p>
          )}
        </form>
      )}
    </section>
  );
};
