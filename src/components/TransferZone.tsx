import React, { useRef, useState } from 'react';
import { ArrowUp, Download, Trash2, X } from 'lucide-react';
import type { TransferItem } from '../core/types';

interface TransferZoneProps {
  canSend: boolean;
  isHost: boolean;
  hasPendingGuest: boolean;
  transfers: TransferItem[];
  onSendFiles: (files: FileList | File[]) => void;
  onCancelTransfer: (id: string) => void;
  onDiscardTransfer: (id: string) => void;
  onAcceptTransfer: (id: string) => void;
  onRejectTransfer: (id: string) => void;
}

function progressToneClass(status: TransferItem['status']): string {
  if (status === 'saved' || status === 'verified' || status === 'verified_gcm') {
    return 'bg-ok';
  }
  if (status === 'failed' || status === 'mismatch') {
    return 'bg-bad';
  }
  if (status === 'cancelled' || status === 'discarded') {
    return 'bg-slate-300';
  }
  return 'bg-brand';
}

function detailToneClass(status: TransferItem['status']): string {
  if (status === 'saved' || status === 'verified' || status === 'verified_gcm') {
    return 'text-ok font-medium';
  }
  if (status === 'failed' || status === 'mismatch') {
    return 'text-bad font-medium';
  }
  return 'text-ink-tertiary';
}

export const TransferZone: React.FC<TransferZoneProps> = ({
  canSend,
  isHost,
  hasPendingGuest,
  transfers,
  onSendFiles,
  onCancelTransfer,
  onDiscardTransfer,
  onAcceptTransfer,
  onRejectTransfer,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const heading = canSend
    ? 'Drop files to send peer-to-peer'
    : hasPendingGuest && !isHost
      ? 'Waiting for host to accept'
      : 'Waiting for a verified peer';

  const subtitle = canSend
    ? 'Streams immediately with concurrent AES-256-GCM encryption and background SHA-256 verification.'
    : hasPendingGuest && !isHost
      ? 'The host must approve your request before files or clipboard items can be exchanged.'
      : 'Share the invite link or QR code with your other device to connect directly.';

  return (
    <div className="space-y-4">
      <section
        aria-label="Send files"
        onDragOver={(e) => {
          e.preventDefault();
          if (canSend) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (canSend && e.dataTransfer?.files?.length) {
            onSendFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border border-dashed p-7 text-center transition-colors sm:p-9 ${
          dragging
            ? 'border-brand bg-brand-soft'
            : 'border-slate-300 bg-surface'
        }`}
      >
        <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-ink">{heading}</h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-ink-secondary">
          {subtitle}
        </p>

        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              onSendFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            disabled={!canSend}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap cursor-pointer"
          >
            Choose Files
          </button>
        </div>
      </section>

      <section
        aria-label="Transfers"
        className="rounded-2xl border border-line bg-surface p-5"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">Transfers</h2>
          <span className="font-mono text-xs text-ink-tertiary tabular-nums">
            {transfers.length}
          </span>
        </div>

        {transfers.length === 0 ? (
          <div className="rounded-xl bg-canvas px-4 py-7 text-center text-xs text-ink-tertiary">
            Sent and received files appear here with live speed, ETA, and SHA-256 verification.
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {transfers.map((item) => (
              <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm font-semibold text-ink">
                    {item.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.canAccept && (
                      <button type="button" onClick={() => onAcceptTransfer(item.id)} className="inline-flex min-h-[34px] items-center rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover">Accept</button>
                    )}
                    {item.canReject && (
                      <button type="button" onClick={() => onRejectTransfer(item.id)} className="inline-flex min-h-[34px] items-center rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-secondary hover:bg-surface-muted">Decline</button>
                    )}
                    {item.canSave && item.blobUrl && (
                      <a
                        href={item.blobUrl}
                        download={item.name}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-brand hover:bg-brand-soft whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Save</span>
                      </a>
                    )}
                    {item.canDiscard && (
                      <button
                        type="button"
                        onClick={() => onDiscardTransfer(item.id)}
                        aria-label={`Clear ${item.name} from memory`}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:border-bad/30 hover:bg-bad-soft hover:text-bad whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    )}
                    {item.canCancel && (
                      <button
                        type="button"
                        onClick={() => onCancelTransfer(item.id)}
                        aria-label={`Cancel ${item.name}`}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:border-bad/30 hover:bg-bad-soft hover:text-bad whitespace-nowrap cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className={`mt-1 font-mono text-xs tabular-nums ${detailToneClass(item.status)}`}>
                  {item.detail}
                </div>

                <div className="mt-2.5 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-transform duration-150 ease-out origin-left ${progressToneClass(item.status)}`}
                      style={{ transform: `scaleX(${Math.max(0, Math.min(100, item.pct)) / 100})` }}
                    />
                  </div>
                  <span className="w-10 text-right font-mono text-xs text-ink-tertiary tabular-nums">
                    {item.pct}%
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
