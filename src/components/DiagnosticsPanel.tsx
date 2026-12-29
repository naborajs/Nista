import React from 'react';
import { AlertTriangle, CheckCircle2, Copy, RefreshCw, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { formatExactDate } from '../shared/format';
import type { GhostSettings, GhostStats } from '../shared/types';

interface Props {
  stats: GhostStats;
  ghostSettings: GhostSettings;
  use24h: boolean;
  timeZone?: string;
  onRefreshHealth: () => void;
  onResetStats: () => void;
  onToggleStrict: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const StatusChip: React.FC<{ label: string; ok: boolean }> = ({ label, ok }) => (
  <div
    className="nista-card"
    style={{
      marginBottom: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderColor: ok ? 'var(--n-border-strong)' : 'var(--n-danger)',
    }}
  >
    <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
    {ok ? (
      <CheckCircle2 size={15} style={{ color: 'var(--n-text)' }} />
    ) : (
      <AlertTriangle size={15} style={{ color: 'var(--n-danger)' }} />
    )}
  </div>
);

export const DiagnosticsPanel: React.FC<Props> = ({
  stats,
  ghostSettings,
  use24h,
  timeZone,
  onRefreshHealth,
  onResetStats,
  onToggleStrict,
  onClose,
  onToast,
}) => {
  const h = stats.health;
  const copySnapshot = async () => {
    const snapshot = {
      ghostEnabled: ghostSettings.enabled,
      strictLockMode: ghostSettings.strictLockMode,
      health: stats.health,
      counts: stats.byCategory,
      recentEvents: stats.recentEvents.slice(0, 20),
    };
    await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
    onToast('Copied sanitized diagnostics snapshot (no cookies or DMs).');
  };

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div className="nista-modal nista-terminal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {ghostSettings.enabled ? (
              <ShieldCheck size={20} style={{ color: 'var(--n-text)' }} />
            ) : (
              <ShieldAlert size={20} style={{ color: 'var(--n-muted)' }} />
            )}
            <div>
              <div style={{ fontWeight: 700, fontSize: 13, letterSpacing: '0.06em' }}>
                &gt; NISTA / DIAGNOSTICS
              </div>
              <div className="nista-muted">
                Live health check across browser + runtime interception layers
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="nista-btn" onClick={onRefreshHealth}>
              <RefreshCw size={13} /> Ping
            </button>
            <button type="button" className="nista-btn" onClick={() => void copySnapshot()}>
              <Copy size={13} /> Copy Snapshot
            </button>
            <button type="button" className="nista-btn" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="nista-modal-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
              marginBottom: 14,
            }}
          >
            <StatusChip label="fetch Hook" ok={h.fetch} />
            <StatusChip label="XHR Hook" ok={h.xhr} />
            <StatusChip label="sendBeacon" ok={h.sendBeacon} />
            <StatusChip label="WebSocket" ok={h.websocket} />
            <StatusChip label="DNR Rules" ok={h.dnrActive || !ghostSettings.enabled} />
            <StatusChip label="Focus Shield" ok={h.visibilityShield} />
          </div>

          {h.unknownWsWarnings > 0 && (
            <div
              className="nista-card"
              style={{
                borderColor: 'var(--n-warn-border)',
                background: 'var(--n-warn-bg)',
                marginBottom: 12,
              }}
            >
              <strong style={{ color: 'var(--n-warn-text)' }}>
                {h.unknownWsWarnings} unrecognized WebSocket mutation{h.unknownWsWarnings > 1 ? 's' : ''} detected.
              </strong>
              <div className="nista-muted" style={{ color: 'var(--n-warn-text)', opacity: 0.9, marginTop: 3 }}>
                Instagram may have updated its DM read-receipt schema. Enable Strict Lock Mode and re-verify with a 2-account test before trusting DM Ghost on sensitive chats.
              </div>
            </div>
          )}

          <div className="nista-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Strict Lock Mode (Fail-Closed)</div>
              <div className="nista-muted">
                Aggressively blocks any outgoing GraphQL mutation containing seen/read/typing/heartbeat/impression keywords.
              </div>
            </div>
            <button
              type="button"
              className={`nista-switch ${ghostSettings.strictLockMode ? 'on' : ''}`}
              onClick={onToggleStrict}
              aria-label="Toggle Strict Lock Mode"
            >
              <span className="nista-switch-thumb" />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div className="nista-muted">Story Seen</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--n-text)', fontVariantNumeric: 'tabular-nums' }}>
                {stats.byCategory.story_seen}
              </div>
            </div>
            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div className="nista-muted">DM Receipts</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--n-text)', fontVariantNumeric: 'tabular-nums' }}>
                {stats.byCategory.dm_seen}
              </div>
            </div>
            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div className="nista-muted">Typing</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--n-text)', fontVariantNumeric: 'tabular-nums' }}>
                {stats.byCategory.typing}
              </div>
            </div>
            <div className="nista-card" style={{ marginBottom: 0 }}>
              <div className="nista-muted">Reels / Live</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--n-text)', fontVariantNumeric: 'tabular-nums' }}>
                {stats.byCategory.reels_watch + stats.byCategory.live_heartbeat}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong style={{ fontSize: 12 }}>Recent Intercepted Events (Sanitized)</strong>
            <button type="button" className="nista-btn danger" style={{ padding: '4px 9px' }} onClick={onResetStats}>
              <Trash2 size={12} /> Reset Log
            </button>
          </div>

          {stats.recentEvents.length === 0 ? (
            <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 20 }}>
              No blocked events recorded on this tab yet. Browse Stories, Reels, or DMs to see live interceptions here.
            </div>
          ) : (
            stats.recentEvents.map((ev) => (
              <div key={ev.id} className="nista-card" style={{ padding: '8px 10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <span
                      className={`nista-badge ${ev.action === 'blocked' ? 'solid' : ev.action === 'warning' ? 'danger' : ''}`}
                      style={{ marginRight: 6 }}
                    >
                      {ev.action}
                    </span>
                    <span style={{ fontWeight: 600, fontSize: 12 }}>{ev.detail}</span>
                  </div>
                  <span className="nista-muted">{ev.layer}</span>
                </div>
                <div className="nista-muted" style={{ marginTop: 2 }}>
                  {ev.category} · {formatExactDate(ev.at, use24h, timeZone)}
                </div>
              </div>
            ))
          )}

          <div className="nista-muted" style={{ marginTop: 12 }}>
            Honest note: Desktop browsers already block OS screenshot detection. Live viewer counts may still update server-side on stream join — verify with a 2-account test.
          </div>
        </div>
      </div>
    </div>
  );
};
