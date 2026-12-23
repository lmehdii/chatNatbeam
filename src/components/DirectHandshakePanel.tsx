import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, QrCode } from 'lucide-react';

interface DirectHandshakePanelProps {
  signalOut: string;
  signalStatus: string;
  onCreateOffer: () => Promise<void>;
  onApplySignal: (token: string) => Promise<void>;
  onShowSignalQr: (token: string) => void;
}

export const DirectHandshakePanel: React.FC<DirectHandshakePanelProps> = ({
  signalOut,
  signalStatus,
  onCreateOffer,
  onApplySignal,
  onShowSignalQr,
}) => {
  const [open, setOpen] = useState(false);
  const [signalIn, setSignalIn] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!signalOut) return;
    try {
      await navigator.clipboard.writeText(signalOut);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <section
      id="direct-handshake"
      aria-label="Direct handshake"
      className="rounded-2xl border border-line bg-surface p-5"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-ink cursor-pointer"
      >
        <span>Direct handshake (if trackers are blocked)</span>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-ink-tertiary" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-ink-tertiary" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <p className="text-xs leading-relaxed text-ink-secondary">
            Pair without trackers by trading a compressed Offer (NB1) and Answer (NB2) code over chat, email, or QR. Uses the exact same AES-256-GCM encryption.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onCreateOffer()}
              className="min-h-[38px] rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap cursor-pointer"
            >
              1. Create Offer
            </button>
            {signalOut && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onShowSignalQr(signalOut)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Show QR</span>
                </button>
              </>
            )}
          </div>

          {signalOut && (
            <textarea
              readOnly
              value={signalOut}
              aria-label="Generated handshake code"
              rows={3}
              className="w-full rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] text-ink focus:outline-none"
            />
          )}

          <div className="border-t border-line pt-3">
            <label htmlFor="signal-in" className="mb-1.5 block text-xs font-medium text-ink-secondary">
              Paste remote Offer (NB1) or Answer (NB2)
            </label>
            <textarea
              id="signal-in"
              value={signalIn}
              onChange={(e) => setSignalIn(e.target.value)}
              placeholder="NB1:z:... or NB2:z:..."
              rows={3}
              className="w-full rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
            />
            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void onApplySignal(signalIn)}
                disabled={!signalIn.trim()}
                className="min-h-[38px] rounded-lg border border-line bg-surface px-3.5 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                Apply Code
              </button>
              {signalStatus && (
                <span className="text-xs text-ink-tertiary">{signalStatus}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
