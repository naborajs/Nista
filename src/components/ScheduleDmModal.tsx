import React, { useEffect, useState } from 'react';
import { Clock, Send, Trash2, X } from 'lucide-react';
import { formatExactDate } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type { ScheduledDmRecord } from '../shared/types';

interface Props {
  threadId: string;
  recipientName?: string;
  use24h: boolean;
  timeZone?: string;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const IG_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ScheduleDmModal: React.FC<Props> = ({
  threadId,
  recipientName,
  use24h,
  timeZone,
  onClose,
  onToast,
}) => {
  const [text, setText] = useState('');
  const [whenValue, setWhenValue] = useState(() => toLocalInputValue(Date.now() + 5 * 60 * 1000));
  const [items, setItems] = useState<ScheduledDmRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !actionBusyId) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [busy, actionBusyId, onClose]);

  const loadList = async () => {
    const res = (await safeSendBg({
      type: 'NISTA_LIST_SCHEDULED_DMS',
      threadId,
    })) as { ok: boolean; messages?: ScheduledDmRecord[] };
    if (res?.ok && res.messages) {
      setItems(res.messages);
    }
  };

  useEffect(() => {
    void loadList();
  }, [threadId]);

  const applyPreset = (kind: '5m' | '30m' | '1h' | 'tmrw9') => {
    if (kind === '5m') setWhenValue(toLocalInputValue(Date.now() + 5 * 60 * 1000));
    else if (kind === '30m') setWhenValue(toLocalInputValue(Date.now() + 30 * 60 * 1000));
    else if (kind === '1h') setWhenValue(toLocalInputValue(Date.now() + 60 * 60 * 1000));
    else {
      const t = new Date();
      t.setDate(t.getDate() + 1);
      t.setHours(9, 0, 0, 0);
      setWhenValue(toLocalInputValue(t.getTime()));
    }
  };

  const handleSchedule = async () => {
    const clean = text.trim();
    if (!clean) {
      onToast('Write a message first.', true);
      return;
    }
    const scheduledAt = new Date(whenValue).getTime();
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now() + 5000) {
      onToast('Pick a time at least a few seconds in the future.', true);
      return;
    }
    setBusy(true);
    try {
      const res = (await safeSendBg({
        type: 'NISTA_SCHEDULE_DM',
        record: {
          threadId,
          recipientName,
          text: clean,
          scheduledAt,
        },
      })) as { ok: boolean; error?: string; messages?: ScheduledDmRecord[] };
      if (!res?.ok) {
        onToast(res?.error || 'Could not schedule message.', true);
      } else {
        setText('');
        if (res.messages) setItems(res.messages);
        else await loadList();
        onToast(`Scheduled for ${formatExactDate(scheduledAt, use24h, timeZone)}`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nista-drawer-backdrop" onClick={() => !busy && !actionBusyId && onClose()}>
      <div
        className="nista-modal"
        style={{
          width: 'min(440px, 94vw)',
          height: 'auto',
          maxHeight: '84vh',
          minHeight: 0,
          borderRadius: 16,
          fontFamily: IG_FONT,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={16} />
            <span style={{ fontWeight: 700, fontSize: 15 }}>
              Schedule{recipientName ? ` · ${recipientName}` : ''}
            </span>
            <span className="nista-help-wrap" tabIndex={0}>
              <button type="button" className="nista-help-btn" aria-label="About scheduled DMs">?</button>
              <span className="nista-help-tip">
                Sends directly at the scheduled time without broadcasting typing status or marking unread messages seen. Keep Chrome/Brave open (or it sends on next launch).
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--n-bg-active)',
              color: 'var(--n-text)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="nista-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <textarea
            className="nista-input"
            rows={3}
            placeholder="Write the message to send…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
            style={{ resize: 'vertical', fontFamily: IG_FONT, fontSize: 13 }}
          />

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { id: '5m', label: '+5 min' },
                { id: '30m', label: '+30 min' },
                { id: '1h', label: '+1 hour' },
                { id: 'tmrw9', label: 'Tomorrow 9 AM' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                className="nista-tab"
                style={{ fontSize: 11.5, padding: '4px 10px', borderRadius: 999 }}
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <input
            type="datetime-local"
            className="nista-input"
            value={whenValue}
            onChange={(e) => setWhenValue(e.target.value)}
            style={{ fontFamily: IG_FONT, fontSize: 12.5 }}
          />

          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={() => void handleSchedule()}
            style={{
              height: 38,
              borderRadius: 10,
              border: 'none',
              background: text.trim() ? '#0095f6' : 'var(--n-bg-active)',
              color: text.trim() ? '#ffffff' : 'var(--n-muted)',
              fontWeight: 600,
              fontSize: 13,
              fontFamily: IG_FONT,
              cursor: text.trim() ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Clock size={14} /> Schedule message
          </button>

          {items.length > 0 && (
            <div style={{ borderTop: '1px solid var(--n-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--n-muted)' }}>
                Queued ({items.length})
              </div>
              {items.map((it) => (
                <div
                  key={it.id}
                  className="nista-card"
                  style={{ marginBottom: 0, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}
                >
                  <div style={{ fontSize: 12.5, wordBreak: 'break-word' }}>{it.text}</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span className="nista-muted" style={{ fontSize: 11 }}>
                      {formatExactDate(it.scheduledAt, use24h, timeZone)} ·{' '}
                      <span
                        style={{
                          color:
                            it.status === 'failed'
                              ? 'var(--n-danger)'
                              : it.status === 'sent'
                                ? 'var(--n-text)'
                                : undefined,
                          fontWeight: it.status === 'failed' ? 600 : undefined,
                        }}
                      >
                        {it.status}
                      </span>
                    </span>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      {it.status !== 'sent' && (
                        <button
                          type="button"
                          className="nista-btn"
                          style={{ padding: '3px 7px', fontSize: 11 }}
                          disabled={Boolean(actionBusyId)}
                          onClick={async () => {
                            setActionBusyId(it.id);
                            try {
                              const res = (await safeSendBg({
                                type: 'NISTA_SEND_SCHEDULED_DM_NOW',
                                id: it.id,
                              })) as { ok: boolean; error?: string };
                              onToast(res?.ok ? 'Sent.' : res?.error || 'Send failed.', !res?.ok);
                              await loadList();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Send failed.', true);
                            } finally {
                              setActionBusyId(null);
                            }
                          }}
                          title="Send now (ghost-safe)"
                        >
                          <Send size={11} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="nista-btn danger"
                        style={{ padding: '3px 7px', fontSize: 11 }}
                        disabled={Boolean(actionBusyId)}
                        onClick={async () => {
                          setActionBusyId(it.id);
                          try {
                            const res = (await safeSendBg({
                              type: 'NISTA_CANCEL_SCHEDULED_DM',
                              id: it.id,
                            })) as { ok?: boolean; error?: string };
                            if (res && res.ok === false) {
                              onToast(res.error || 'Could not cancel scheduled message.', true);
                            } else {
                              onToast('Removed scheduled message.');
                            }
                            await loadList();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Cancel failed.', true);
                          } finally {
                            setActionBusyId(null);
                          }
                        }}
                        title="Cancel"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                  {it.error && (
                    <div style={{ fontSize: 10.5, color: 'var(--n-danger)' }}>{it.error}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
