export type PeerAdmissionState = 'pending' | 'approved';

export type DeviceType = 'mobile' | 'tablet' | 'desktop';

export type BlockedReason = '' | 'declined' | 'kicked';

export type TrackerStatus = 'ready' | 'connecting' | 'connected' | 'closed' | 'error' | 'timeout' | 'unavailable';

export type TransferDirection = 'send' | 'receive';

export type TransferStatus =
  | 'starting'
  | 'offered'
  | 'active'
  | 'verifying'
  | 'verified'
  | 'verified_gcm'
  | 'saved'
  | 'failed'
  | 'mismatch'
  | 'cancelled'
  | 'discarded';

export interface ClientInfo {
  deviceType: DeviceType;
  os: string;
  browser: string;
}

export interface PeerInfo {
  id: string;
  name: string;
  deviceType: DeviceType;
  os: string;
  browser: string;
  candidateType: string;
  remoteIp: string | null;
  remotePort: number | null;
  protocol: string | null;
  rttMs: number | null;
  verified: boolean;
  admission: PeerAdmissionState;
  remoteIsHost: boolean;
  transport: 'webrtc' | 'lan';
}

export interface TransferItem {
  id: string;
  name: string;
  size: number;
  mime: string;
  direction: TransferDirection;
  transferred: number;
  pct: number;
  speedBps: number;
  etaSec: number | null;
  status: TransferStatus;
  detail: string;
  blobUrl?: string;
  canCancel: boolean;
  canSave: boolean;
  canDiscard: boolean;
  canAccept?: boolean;
  canReject?: boolean;
  updatedAt: number;
}

export interface SharedNote {
  id: string;
  senderName: string;
  isSelf: boolean;
  text: string;
  sentAt: number;
}

export interface TrackerEntry {
  url: string;
  status: TrackerStatus;
  latencyMs: number | null;
  isCustom: boolean;
}

export interface TurnConfig {
  enabled: boolean;
  url: string;
  username: string;
  credential: string;
}

export interface AppSettings {
  webBaseUrl: string;
  deviceName: string;
  customTrackers: string[];
  turn: TurnConfig;
  autoAccept: boolean;
}

export interface ControlEnvelope {
  _wt: {
    iv: string;
    ct: string;
  };
}

export type ControlMessage =
  | {
      kind: 'hello';
      name: string;
      deviceType: DeviceType;
      os: string;
      browser: string;
      isHost: boolean;
      createdAt: number;
      instanceId: string;
      issuedAt?: number;
      hostSignature?: string;
      challenge?: string;
    }
  | {
      kind: 'host:approved';
      name: string;
      deviceType: DeviceType;
      os: string;
      browser: string;
      issuedAt?: number;
      recipientInstanceId?: string;
      recipientChallenge?: string;
      hostSignature?: string;
    }
  | { kind: 'host:declined'; issuedAt?: number; recipientInstanceId?: string; recipientChallenge?: string; hostSignature?: string }
  | { kind: 'host:kicked'; issuedAt?: number; recipientInstanceId?: string; recipientChallenge?: string; hostSignature?: string }
  | {
      kind: 'note';
      id: string;
      senderName: string;
      text: string;
      sentAt: number;
    }
  | {
      kind: 'file:offer';
      id: string;
      name: string;
      size: number;
      mime: string;
      sha256: string;
      totalChunks: number;
      chunkSize?: number;
      senderName: string;
    }
  | { kind: 'file:accept'; id: string }
  | { kind: 'file:reject'; id: string; reason?: string }
  | {
      kind: 'file:done';
      id: string;
      sha256: string;
    }
  | {
      kind: 'file:verified';
      id: string;
      verified: boolean;
      mode?: 'sha256' | 'gcm';
    }
  | {
      kind: 'file:cancel';
      id: string;
    };

export interface NoticeBanner {
  id: string;
  tone: 'info' | 'warn' | 'error';
  title: string;
  message: string;
}
