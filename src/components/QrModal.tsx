import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, X } from 'lucide-react';

interface QrModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  payload: string;
  sasLabel?: string;
  copyLabel: string;
  onClose: () => void;
}

export const QrModal: React.FC<QrModalProps> = ({
  open,
  title,
  subtitle,
  payload,
  sasLabel,
  copyLabel,
  onClose,
}) => {
  const [svgMarkup, setSvgMarkup] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !payload) return;
    let cancelled = false;
    QRCode.toString(payload, {
      type: 'svg',
      errorCorrectionLevel: payload.length > 260 ? 'L' : 'M',
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((svg) => {
        if (!cancelled) {
          setSvgMarkup(svg);
          setError('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSvgMarkup('');
          setError('Code is too long to encode in a QR image. Copy the text instead.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, payload]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="qr-modal-title" className="text-base font-semibold text-ink">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-ink-tertiary">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-tertiary hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="my-5 flex flex-col items-center justify-center rounded-xl border border-line bg-white p-4">
          {error ? (
            <p className="py-8 text-center text-xs text-ink-secondary">{error}</p>
          ) : (
            <div
              className="h-60 w-60 [&>svg]:h-full [&>svg]:w-full"
              aria-label="QR code image"
              // SVG generated locally by qrcode library from trusted invite URL
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          )}
          {sasLabel && (
            <p className="mt-3 font-mono text-xs text-ink-secondary tabular-nums">
              {sasLabel}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover cursor-pointer"
        >
          {copied ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied' : copyLabel}</span>
        </button>
      </div>
    </div>
  );
};
