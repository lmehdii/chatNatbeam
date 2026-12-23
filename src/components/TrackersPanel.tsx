import React, { useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { canonicalizeWssUrl } from '../core/protocol';
import type { TrackerEntry } from '../core/types';

interface TrackersPanelProps {
  trackers: TrackerEntry[];
  feedUpdatedAt: number;
  onRetry: () => void;
  onSyncFeed: () => Promise<boolean>;
  onAddTracker: (url: string) => void;
  onRemoveTracker: (url: string) => void;
}

function statusClass(status: TrackerEntry['status']): string {
  if (status === 'connected') return 'text-ok font-medium';
  if (status === 'error' || status === 'timeout' || status === 'unavailable') {
    return 'text-bad font-medium';
  }
  if (status === 'connecting') return 'text-warn font-medium';
  return 'text-ink-tertiary';
}

export const TrackersPanel: React.FC<TrackersPanelProps> = ({
  trackers,
  feedUpdatedAt,
  onRetry,
  onSyncFeed,
  onAddTracker,
  onRemoveTracker,
}) => {
  const [manageOpen, setManageOpen] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);

  const connectedCount = trackers.filter((t) => t.status === 'connected').length;
  const syncText =
    feedUpdatedAt > 0
      ? `Synced ${new Date(feedUpdatedAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      : 'Auto-syncs every 6 h';

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const canon = canonicalizeWssUrl(customUrl);
    if (!canon) {
      setError('Enter a valid wss:// tracker URL.');
      return;
    }
    setError('');
    setCustomUrl('');
    onAddTracker(canon);
  };

  const handleSync = async () => {
    setSyncing(true);
    await onSyncFeed();
    setSyncing(false);
  };

  return (
    <section
      aria-label="Discovery trackers"
      className="rounded-2xl border border-line bg-surface p-5"
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">Discovery Trackers</h2>
          <p className="mt-0.5 font-mono text-xs text-ink-tertiary tabular-nums">
            {connectedCount}/{trackers.length} connected · key never shared
          </p>
        </div>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>

      <ul className="divide-y divide-line">
        {trackers.map((tracker) => (
          <li
            key={tracker.url}
            className="flex items-center justify-between gap-2 py-2 text-xs"
          >
            <span className="min-w-0 truncate font-mono text-ink-secondary">
              {tracker.url.replace(/^wss:\/\//, '')}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className={`font-mono tabular-nums ${statusClass(tracker.status)}`}>
                {tracker.status === 'connected' && tracker.latencyMs !== null
                  ? `connected · ${tracker.latencyMs} ms`
                  : tracker.status}
              </span>
              {manageOpen && tracker.isCustom && (
                <button
                  type="button"
                  onClick={() => onRemoveTracker(tracker.url)}
                  aria-label={`Remove ${tracker.url}`}
                  className="rounded p-0.5 text-ink-tertiary hover:text-bad cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3">
        <button
          type="button"
          aria-expanded={manageOpen}
          onClick={() => setManageOpen((prev) => !prev)}
          className="text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
        >
          {manageOpen ? 'Hide tracker controls' : 'Manage trackers'}
        </button>
      </div>

      {manageOpen && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs text-ink-tertiary">{syncText}</span>
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="min-h-[34px] rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {syncing ? 'Updating…' : 'Update list'}
            </button>
          </div>
          <form onSubmit={handleAdd} className="flex items-center gap-2">
            <input
              type="text"
              value={customUrl}
              onChange={(e) => {
                setCustomUrl(e.target.value);
                if (error) setError('');
              }}
              placeholder="wss://your-tracker.example/announce"
              aria-label="Custom wss tracker URL"
              className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 font-mono text-xs text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[38px] rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
            >
              Add
            </button>
          </form>
          {error && (
            <p role="alert" className="mt-1.5 text-xs text-bad">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
