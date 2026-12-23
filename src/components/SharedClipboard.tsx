import React, { useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import type { SharedNote } from '../core/types';

interface SharedClipboardProps {
  canSend: boolean;
  isHost: boolean;
  hasPendingGuest: boolean;
  notes: SharedNote[];
  onSendNote: (text: string) => Promise<boolean>;
}

export const SharedClipboard: React.FC<SharedClipboardProps> = ({
  canSend,
  isHost,
  hasPendingGuest,
  notes,
  onSendNote,
}) => {
  const [value, setValue] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const placeholder = canSend
    ? 'Send text or links directly…'
    : hasPendingGuest && !isHost
      ? 'Waiting for host approval…'
      : 'Connect a peer to send text or links…';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend || !value.trim()) return;
    const sent = await onSendNote(value);
    if (sent) setValue('');
  };

  const handleCopy = async (note: SharedNote) => {
    try {
      await navigator.clipboard.writeText(note.text);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <section
      aria-label="Shared clipboard"
      className="rounded-2xl border border-line bg-surface p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">Shared Clipboard</h2>
        <span className="text-xs text-ink-tertiary">End-to-end encrypted</span>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={value}
          disabled={!canSend}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          aria-label="Message or link to share"
          className="min-h-[44px] min-w-[200px] flex-1 rounded-xl border border-line bg-canvas px-3.5 text-sm text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={!canSend || !value.trim()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Send</span>
        </button>
      </form>

      {notes.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {notes.map((note) => (
            <li
              key={note.id}
              className="flex items-start justify-between gap-3 py-2.5 text-sm"
            >
              <div className="min-w-0 break-words text-ink">
                <span className="font-semibold">{note.senderName}: </span>
                <span className="text-ink-secondary">{note.text}</span>
              </div>
              {!note.isSelf && (
                <button
                  type="button"
                  onClick={() => handleCopy(note)}
                  aria-label={`Copy note from ${note.senderName}`}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted whitespace-nowrap cursor-pointer"
                >
                  {copiedId === note.id ? (
                    <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedId === note.id ? 'Copied' : 'Copy'}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
