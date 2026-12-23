import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  DEFAULT_WEB_BASE_URL,
  canonicalizeWssUrl,
  isTurnUrlValid,
  normalizeWebBaseUrl,
} from '../core/protocol';
import type { AppSettings } from '../core/types';

interface SettingsSheetProps {
  open: boolean;
  settings: AppSettings;
  onSave: (next: AppSettings, reconnect: boolean) => void;
  onClearCache: () => void;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  open,
  settings,
  onSave,
  onClearCache,
  onClose,
}) => {
  const [webBaseUrl, setWebBaseUrl] = useState(settings.webBaseUrl);
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [customTrackersText, setCustomTrackersText] = useState(
    settings.customTrackers.join('\n'),
  );
  const [turnEnabled, setTurnEnabled] = useState(settings.turn.enabled);
  const [turnUrl, setTurnUrl] = useState(settings.turn.url);
  const [turnUser, setTurnUser] = useState(settings.turn.username);
  const [turnPass, setTurnPass] = useState(settings.turn.credential);
  const [autoAccept, setAutoAccept] = useState(settings.autoAccept);
  const [error, setError] = useState('');
  const [cacheCleared, setCacheCleared] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWebBaseUrl(settings.webBaseUrl);
    setDeviceName(settings.deviceName);
    setCustomTrackersText(settings.customTrackers.join('\n'));
    setTurnEnabled(settings.turn.enabled);
    setTurnUrl(settings.turn.url);
    setTurnUser(settings.turn.username);
    setTurnPass(settings.turn.credential);
    setAutoAccept(settings.autoAccept);
    setError('');
    setCacheCleared(false);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (turnEnabled && !isTurnUrlValid(turnUrl)) {
      setError('TURN server URL must start with turn: or turns:.');
      return;
    }

    const customTrackers = customTrackersText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => canonicalizeWssUrl(line))
      .filter((u): u is string => Boolean(u));

    const next: AppSettings = {
      webBaseUrl: normalizeWebBaseUrl(webBaseUrl || DEFAULT_WEB_BASE_URL),
      deviceName: deviceName.trim().slice(0, 40) || settings.deviceName,
      customTrackers,
      turn: {
        enabled: turnEnabled,
        url: turnUrl.trim(),
        username: turnUser.trim(),
        credential: turnPass,
      },
      autoAccept,
    };

    const reconnect =
      next.customTrackers.join(',') !== settings.customTrackers.join(',') ||
      next.turn.enabled !== settings.turn.enabled ||
      next.turn.url !== settings.turn.url;

    onSave(next, reconnect);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="settings-title" className="text-base font-semibold text-ink">
              Settings
            </h2>
            <p className="mt-0.5 text-xs text-ink-tertiary">
              Stored locally in your browser. Zero accounts, zero telemetry.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-tertiary hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label htmlFor="set-web-base" className="mb-1.5 block text-xs font-semibold text-ink">
              Web App Base URL (for invite links & QR)
            </label>
            <input
              id="set-web-base"
              type="text"
              value={webBaseUrl}
              onChange={(e) => setWebBaseUrl(e.target.value)}
              placeholder={DEFAULT_WEB_BASE_URL}
              className="min-h-[42px] w-full rounded-xl border border-line bg-canvas px-3.5 font-mono text-xs text-ink focus:border-brand focus:bg-surface focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-device-name" className="mb-1.5 block text-xs font-semibold text-ink">
              Device Display Name
            </label>
            <input
              id="set-device-name"
              type="text"
              value={deviceName}
              maxLength={40}
              onChange={(e) => setDeviceName(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border border-line bg-canvas px-3.5 text-sm text-ink focus:border-brand focus:bg-surface focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-trackers" className="mb-1.5 block text-xs font-semibold text-ink">
              Custom Trackers (one wss:// URL per line)
            </label>
            <textarea
              id="set-trackers"
              value={customTrackersText}
              onChange={(e) => setCustomTrackersText(e.target.value)}
              rows={2}
              placeholder="wss://your-tracker.example/announce"
              className="w-full rounded-xl border border-line bg-canvas p-3 font-mono text-xs text-ink placeholder:text-ink-tertiary focus:border-brand focus:bg-surface focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-line bg-canvas p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-ink">Custom TURN Relay (Optional)</p>
                <p className="mt-0.5 text-xs text-ink-tertiary">
                  Needed only for strict 5G ↔ 5G dual symmetric IPv4 CGNAT.
                </p>
              </div>
              <input
                type="checkbox"
                aria-label="Enable custom TURN relay"
                checked={turnEnabled}
                onChange={(e) => setTurnEnabled(e.target.checked)}
                className="h-4 w-4 accent-brand cursor-pointer"
              />
            </div>

            {turnEnabled && (
              <div className="mt-3 space-y-2.5 border-t border-line pt-3">
                <input
                  type="text"
                  value={turnUrl}
                  onChange={(e) => {
                    setTurnUrl(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="turns:turn.example.com:5349"
                  aria-label="TURN server URL"
                  className="min-h-[38px] w-full rounded-lg border border-line bg-surface px-3 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={turnUser}
                    onChange={(e) => setTurnUser(e.target.value)}
                    placeholder="Username"
                    aria-label="TURN username"
                    className="min-h-[38px] w-full rounded-lg border border-line bg-surface px-3 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                  <input
                    type="password"
                    value={turnPass}
                    onChange={(e) => setTurnPass(e.target.value)}
                    placeholder="Password / credential"
                    aria-label="TURN password"
                    className="min-h-[38px] w-full rounded-lg border border-line bg-surface px-3 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              </div>
            )}

            {!turnEnabled && (
              <p className="mt-2.5 text-xs leading-relaxed text-ink-tertiary">
                No relay configured: pure P2P cannot punch through two strict carrier NATs simultaneously. Switch one device to Wi-Fi or IPv6 when needed.
              </p>
            )}
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-canvas p-4">
            <div>
              <span className="block text-xs font-semibold text-ink">Auto-accept verified peers</span>
              <span className="block text-xs text-ink-tertiary">
                OFF by default so the host must explicitly approve every guest.
              </span>
            </div>
            <input
              type="checkbox"
              checked={autoAccept}
              onChange={(e) => setAutoAccept(e.target.checked)}
              className="h-4 w-4 accent-brand cursor-pointer"
            />
          </label>

          {error && (
            <p role="alert" className="text-xs font-medium text-bad">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                onClearCache();
                setCacheCleared(true);
                setTimeout(() => setCacheCleared(false), 1800);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-xs font-semibold text-ink-secondary hover:border-bad/30 hover:bg-bad-soft hover:text-bad cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{cacheCleared ? 'Cache cleared' : 'Clear cache'}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-line bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-brand px-5 text-xs font-semibold text-white hover:bg-brand-hover cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
