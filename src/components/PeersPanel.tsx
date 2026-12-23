import React from 'react';
import { pathLabel } from '../core/protocol';
import type { BlockedReason, PeerInfo } from '../core/types';

interface PeersPanelProps {
  peers: PeerInfo[];
  isHost: boolean;
  blockedReason: BlockedReason;
  onAcceptPeer: (peerId: string) => void;
  onDeclinePeer: (peerId: string) => void;
  onKickPeer: (peerId: string) => void;
}

export const PeersPanel: React.FC<PeersPanelProps> = ({
  peers,
  isHost,
  blockedReason,
  onAcceptPeer,
  onDeclinePeer,
  onKickPeer,
}) => {
  const approvedCount = peers.filter((p) => p.verified && p.admission === 'approved').length;

  return (
    <section
      aria-label="Connected peers"
      className="rounded-2xl border border-line bg-surface p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">Connected Peers</h2>
        <span className="font-mono text-xs text-ink-tertiary tabular-nums">
          {approvedCount}
        </span>
      </div>

      {peers.length === 0 ? (
        <p className="text-xs leading-relaxed text-ink-tertiary">
          {blockedReason
            ? 'Disconnected from this room.'
            : 'No verified peer connected yet. Identity, path, and latency appear only after key verification and host approval.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {peers.map((peer) => {
            if (!peer.verified) {
              return (
                <li key={peer.id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-ink-secondary">Completing handshake…</span>
                    <span className="text-xs font-medium text-warn">Verifying key</span>
                  </div>
                  <p className="mt-1 text-xs text-ink-tertiary">
                    Peer details stay hidden until the room encryption key is verified.
                  </p>
                </li>
              );
            }

            if (peer.admission === 'pending') {
              if (isHost) {
                return (
                  <li
                    key={peer.id}
                    className="my-1 rounded-xl border border-brand/25 bg-brand-soft p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {peer.name} wants to join
                      </span>
                      <span className="text-xs font-medium text-warn">Pending</span>
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      Key verified · approve to enable files and shared clipboard.
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onAcceptPeer(peer.id)}
                        className="min-h-[38px] rounded-lg bg-brand px-3.5 text-xs font-semibold text-white transition-colors hover:bg-brand-hover whitespace-nowrap cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeclinePeer(peer.id)}
                        className="min-h-[38px] rounded-lg border border-line bg-surface px-3.5 text-xs font-semibold text-ink-secondary transition-colors hover:border-bad/30 hover:bg-bad-soft hover:text-bad whitespace-nowrap cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </li>
                );
              }
              return (
                <li key={peer.id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-ink-secondary">Host found</span>
                    <span className="text-xs font-medium text-warn">Awaiting approval</span>
                  </div>
                  <p className="mt-1 text-xs text-ink-tertiary">
                    Waiting for the host to accept your request to join.
                  </p>
                </li>
              );
            }

            const devLabel =
              peer.deviceType === 'mobile'
                ? 'Phone'
                : peer.deviceType === 'tablet'
                  ? 'Tablet'
                  : 'Desktop';
            const endpoint = peer.remoteIp
              ? `${peer.remoteIp.includes(':') ? `[${peer.remoteIp}]` : peer.remoteIp}${
                  peer.remotePort ? `:${peer.remotePort}` : ''
                }${peer.protocol ? ` · ${peer.protocol}` : ''}`
              : null;

            return (
              <li key={peer.id} className="py-3 first:pt-1 last:pb-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">
                    {peer.name}
                    {peer.remoteIsHost ? ' (Host)' : ''}
                  </span>
                  <span className="text-xs font-semibold text-ok">Approved</span>
                </div>

                <dl className="mt-2 space-y-1 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-tertiary">Device</dt>
                    <dd className="text-right font-mono text-ink-secondary">
                      {devLabel} · {peer.os} · {peer.browser}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-tertiary">Path</dt>
                    <dd className="text-right font-mono text-ink-secondary">
                      {pathLabel(peer.candidateType, peer.transport)}
                    </dd>
                  </div>
                  {endpoint && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-tertiary">Endpoint</dt>
                      <dd className="break-all text-right font-mono text-ink-secondary tabular-nums">
                        {endpoint}
                      </dd>
                    </div>
                  )}
                  {peer.rttMs !== null && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-tertiary">Latency</dt>
                      <dd className="text-right font-mono text-ink-secondary tabular-nums">
                        {peer.rttMs} ms
                      </dd>
                    </div>
                  )}
                </dl>

                {isHost && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onKickPeer(peer.id)}
                      className="min-h-[36px] rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink-secondary transition-colors hover:border-bad/30 hover:bg-bad-soft hover:text-bad whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
