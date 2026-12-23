import {
  DEFAULT_WEB_BASE_URL,
  FEED_CACHE_TTL_MS,
  canonicalizeWssUrl,
  defaultDeviceName,
  detectClient,
  normalizeWebBaseUrl,
} from './protocol';
import type { AppSettings } from './types';

const SETTINGS_KEY = 'natbeam_settings_v1';
const FEED_KEY = 'natbeam_tracker_feed_v1';
const HOST_ROOM_KEY = 'natbeam_host_room';

export interface CachedTrackerFeed {
  urls: string[];
  updatedAt: number;
}

export function loadSettings(): AppSettings {
  const client = detectClient();
  const defaults: AppSettings = {
    webBaseUrl: DEFAULT_WEB_BASE_URL,
    deviceName: defaultDeviceName(client),
    customTrackers: [],
    turn: {
      enabled: false,
      url: '',
      username: '',
      credential: '',
    },
    autoAccept: false,
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const customTrackers = Array.isArray(parsed.customTrackers)
      ? parsed.customTrackers.map((u) => canonicalizeWssUrl(String(u))).filter((u): u is string => Boolean(u))
      : [];
    return {
      webBaseUrl: normalizeWebBaseUrl(parsed.webBaseUrl ?? DEFAULT_WEB_BASE_URL),
      deviceName:
        typeof parsed.deviceName === 'string' && parsed.deviceName.trim()
          ? parsed.deviceName.trim().slice(0, 40)
          : defaults.deviceName,
      customTrackers,
      turn: {
        enabled: Boolean(parsed.turn?.enabled),
        url: typeof parsed.turn?.url === 'string' ? parsed.turn.url.trim() : '',
        username: typeof parsed.turn?.username === 'string' ? parsed.turn.username.trim() : '',
        credential: typeof parsed.turn?.credential === 'string' ? parsed.turn.credential : '',
      },
      autoAccept: Boolean(parsed.autoAccept),
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): AppSettings {
  const sanitized: AppSettings = {
    webBaseUrl: normalizeWebBaseUrl(settings.webBaseUrl),
    deviceName: settings.deviceName.trim().slice(0, 40) || defaultDeviceName(detectClient()),
    customTrackers: settings.customTrackers
      .map((u) => canonicalizeWssUrl(u))
      .filter((u): u is string => Boolean(u)),
    turn: {
      enabled: Boolean(settings.turn.enabled),
      url: settings.turn.url.trim(),
      username: settings.turn.username.trim(),
      credential: settings.turn.credential,
    },
    autoAccept: Boolean(settings.autoAccept),
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}

export function loadCachedFeed(): CachedTrackerFeed {
  try {
    const raw = localStorage.getItem(FEED_KEY);
    if (!raw) return { urls: [], updatedAt: 0 };
    const parsed = JSON.parse(raw) as { urls?: unknown; ts?: unknown };
    if (!Array.isArray(parsed.urls)) return { urls: [], updatedAt: 0 };
    const urls = parsed.urls
      .map((u) => canonicalizeWssUrl(String(u)))
      .filter((u): u is string => Boolean(u));
    return {
      urls,
      updatedAt: Number(parsed.ts || 0),
    };
  } catch {
    return { urls: [], updatedAt: 0 };
  }
}

export function saveCachedFeed(urls: string[], updatedAt: number): void {
  try {
    localStorage.setItem(FEED_KEY, JSON.stringify({ urls, ts: updatedAt }));
  } catch {
    // Ignore storage quota errors
  }
}

export function isFeedCacheFresh(updatedAt: number, now: number = Date.now()): boolean {
  return updatedAt > 0 && now - updatedAt < FEED_CACHE_TTL_MS;
}

export function loadPersistedHostRoom(): string {
  try {
    return sessionStorage.getItem(HOST_ROOM_KEY) ?? '';
  } catch {
    return '';
  }
}

export function persistHostRoom(roomCode: string | null): void {
  try {
    if (roomCode) {
      sessionStorage.setItem(HOST_ROOM_KEY, roomCode.trim().toUpperCase());
    } else {
      sessionStorage.removeItem(HOST_ROOM_KEY);
    }
  } catch {
    // Ignore sessionStorage errors
  }
}

export function clearTrackerCache(): void {
  try {
    localStorage.removeItem(FEED_KEY);
  } catch {
    // Ignore storage errors
  }
}
