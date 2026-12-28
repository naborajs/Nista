import React, { useEffect, useState } from 'react';
import {
  Archive,
  Bookmark,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Heart,
  History,
  Image as ImageIcon,
  MessageSquarePlus,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { formatCompactDate, formatExactDate, guessExtension, makeId, sanitizeFilename, timeAgoShort } from '../shared/format';
import type {
  ContactNote,
  DownloadLogEntry,
  PinnedItem,
  QuickReplyTemplate,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from '../shared/types';
import {
  clearPinnedItems,
  clearStoryHistory,
  clearStoryViewers,
  clearVaultMessages,
  deleteContactNote,
  deleteQuickReply,
  exportAllVaultData,
  getAllStoryViewers,
  getContactNotes,
  getDeletedMessages,
  getPinnedItems,
  getQuickReplies,
  getStoryHistory,
  removePinnedItem,
  saveContactNote,
  saveQuickReply,
} from '../storage/db';

export type VaultTab = 'pinned' | 'deleted' | 'viewers' | 'stories' | 'downloads' | 'replies';

interface Props {
  initialTab?: VaultTab;
  use24h: boolean;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const VaultDrawer: React.FC<Props> = ({
  initialTab = 'deleted',
  use24h,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<VaultTab>(initialTab);
  const [search, setSearch] = useState('');
  const [pinned, setPinned] = useState<PinnedItem[]>([]);
  const [deleted, setDeleted] = useState<VaultMessage[]>([]);
  const [viewers, setViewers] = useState<StoryViewerRecord[]>([]);
  const [stories, setStories] = useState<StoryHistoryEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadLogEntry[]>([]);
  const [replies, setReplies] = useState<QuickReplyTemplate[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);

  const [newLabel, setNewLabel] = useState('');
  const [newText, setNewText] = useState('');
  const [noteUser, setNoteUser] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [noteBody, setNoteBody] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const refresh = async () => {
    const [p, d, v, s, dlRes, r, n] = await Promise.all([
      getPinnedItems(),
      getDeletedMessages(),
      getAllStoryViewers(),
      getStoryHistory(),
      chrome.runtime.sendMessage({ type: 'NISTA_GET_DOWNLOAD_LOG' }) as Promise<{
        ok: boolean;
        log?: DownloadLogEntry[];
      }>,
      getQuickReplies(),
      getContactNotes(),
    ]);
    setPinned(p);
    setDeleted(d);
    setViewers(v);
    setStories(s);
    setDownloads(dlRes?.ok && dlRes.log ? dlRes.log : []);
    setReplies(r);
    setNotes(n);
  };

  useEffect(() => {
    void refresh();
    const onCountsChanged = () => {
      void refresh();
    };
    window.addEventListener('nista:counts-changed', onCountsChanged);
    return () => window.removeEventListener('nista:counts-changed', onCountsChanged);
  }, []);

  const q = search.trim().toLowerCase();

  const handleExport = async () => {
    const data = await exportAllVaultData();
    const dlRes = (await chrome.runtime.sendMessage({
      type: 'NISTA_GET_DOWNLOAD_LOG',
    })) as { ok: boolean; log?: DownloadLogEntry[] };
    const merged = {
      ...data,
      downloadLog: dlRes?.ok && dlRes.log ? dlRes.log : [],
    };
    const blob = new Blob([JSON.stringify(merged, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nista-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Vault backup exported.');
  };

  const insertReplyIntoIg = async (text: string) => {
    const composer = document.querySelector(
      'div[contenteditable="true"][role="textbox"], textarea[placeholder*="Message"]',
    ) as HTMLElement | HTMLTextAreaElement | null;
    if (composer) {
      composer.focus();
      if (composer instanceof HTMLTextAreaElement) {
        composer.value = text;
        composer.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        document.execCommand('insertText', false, text);
      }
      onToast('Inserted reply draft — press Send manually.');
      onClose();
      return;
    }
    await navigator.clipboard.writeText(text);
    onToast('Copied reply to clipboard.');
  };

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div className="nista-modal" style={{ height: '82vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="nista-modal-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Vault</div>
            <div className="nista-muted">Unsent DMs, Story Viewer timestamps, Ghost history & downloads</div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="nista-btn" onClick={() => void handleExport()}>
              <Download size={13} /> Export
            </button>
            <button type="button" className="nista-btn" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="nista-tabs">
          <button type="button" className={`nista-tab ${tab === 'pinned' ? 'active' : ''}`} onClick={() => setTab('pinned')}>
            <Bookmark size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Pinned ({pinned.length})
          </button>
          <button type="button" className={`nista-tab ${tab === 'deleted' ? 'active' : ''}`} onClick={() => setTab('deleted')}>
            <Archive size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Deleted DMs ({deleted.length})
          </button>
          <button type="button" className={`nista-tab ${tab === 'viewers' ? 'active' : ''}`} onClick={() => setTab('viewers')}>
            <Eye size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Story Viewers ({viewers.length})
          </button>
          <button type="button" className={`nista-tab ${tab === 'stories' ? 'active' : ''}`} onClick={() => setTab('stories')}>
            <History size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Ghost History ({stories.length})
          </button>
          <button type="button" className={`nista-tab ${tab === 'downloads' ? 'active' : ''}`} onClick={() => setTab('downloads')}>
            <Download size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Downloads ({downloads.length})
          </button>
          <button type="button" className={`nista-tab ${tab === 'replies' ? 'active' : ''}`} onClick={() => setTab('replies')}>
            <MessageSquarePlus size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Replies & Notes
          </button>
        </div>

        <div className="nista-modal-body">
          {tab !== 'replies' && (
            <div style={{ position: 'relative', marginBottom: 12 }}>
              <Search size={13} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--n-muted)' }} />
              <input
                className="nista-input"
                style={{ paddingLeft: 30 }}
                placeholder="Search local records..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}

          {tab === 'pinned' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="nista-muted">Posts, Reels, and Stories you pinned locally in Nista.</div>
                {pinned.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn danger"
                    onClick={async () => {
                      await clearPinnedItems();
                      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                      await refresh();
                      onToast('Cleared all pinned items.');
                    }}
                  >
                    <Trash2 size={12} /> Clear Pinned
                  </button>
                )}
              </div>
              {pinned.filter(
                (p) =>
                  !q ||
                  p.username.toLowerCase().includes(q) ||
                  (p.caption || '').toLowerCase().includes(q) ||
                  p.kind.toLowerCase().includes(q),
              ).length === 0 ? (
                <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                  No pinned posts yet. Click the Pin icon on any feed post, Reel, or Story to save it here.
                </div>
              ) : (
                pinned
                  .filter(
                    (p) =>
                      !q ||
                      p.username.toLowerCase().includes(q) ||
                      (p.caption || '').toLowerCase().includes(q) ||
                      p.kind.toLowerCase().includes(q),
                  )
                  .map((p) => {
                    const previewSrc = p.thumbnailUrl || (p.kind !== 'reel' ? p.mediaUrl : undefined);
                    return (
                      <div key={p.key} className="nista-pinned-card">
                        {previewSrc ? (
                          <img src={previewSrc} alt={p.username} className="nista-pinned-thumb" />
                        ) : (
                          <div className="nista-pinned-thumb">
                            {p.kind === 'reel' ? <Film size={20} /> : <ImageIcon size={20} />}
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                            <strong style={{ fontSize: 12.5 }}>@{p.username}</strong>
                            <span className="nista-badge" style={{ marginLeft: 0, textTransform: 'uppercase' }}>
                              {p.kind}
                            </span>
                            <span className="nista-muted">{formatCompactDate(p.pinnedAt, use24h)}</span>
                          </div>
                          {p.caption ? (
                            <div
                              className="nista-muted"
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {p.caption}
                            </div>
                          ) : (
                            <div className="nista-muted">{p.postUrl}</div>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="nista-btn"
                            style={{ padding: '5px 9px' }}
                            onClick={() => chrome.runtime.sendMessage({ type: 'NISTA_OPEN_TAB', url: p.postUrl })}
                            title="Open permalink"
                          >
                            <ExternalLink size={12} /> Open
                          </button>
                          {p.mediaUrl && !p.mediaUrl.startsWith('blob:') && (
                            <button
                              type="button"
                              className="nista-btn"
                              style={{ padding: '5px 9px' }}
                              onClick={async () => {
                                const mediaType = p.kind === 'reel' ? 'video' : 'image';
                                const ext = guessExtension(p.mediaUrl!, mediaType);
                                const res = (await chrome.runtime.sendMessage({
                                  type: 'NISTA_DOWNLOAD_SINGLE',
                                  payload: {
                                    url: p.mediaUrl!,
                                    filename: `${sanitizeFilename(p.username)}_${p.key}.${ext}`,
                                    category: 'Pinned',
                                    mediaType,
                                    username: p.username,
                                  },
                                })) as { ok: boolean; error?: string };
                                if (res?.ok) {
                                  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                                  onToast('Downloaded pinned item.');
                                } else {
                                  onToast(res?.error || 'Download failed.', true);
                                }
                              }}
                              title="Download pinned media"
                            >
                              <Download size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="nista-btn danger"
                            style={{ padding: '5px 9px' }}
                            onClick={async () => {
                              await removePinnedItem(p.key);
                              window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                              await refresh();
                              onToast('Unpinned item.');
                            }}
                            title="Unpin"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })
              )}
            </>
          )}

          {tab === 'viewers' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10 }}>
                <div className="nista-muted">
                  Instagram doesn&apos;t expose exact server-side watch times, so Nista logs the <b>first-detected timestamp</b> each time you open your Story viewers list.
                </div>
                {viewers.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn danger"
                    onClick={async () => {
                      await clearStoryViewers();
                      await refresh();
                      onToast('Cleared Story Viewers log.');
                    }}
                  >
                    <Trash2 size={12} /> Clear
                  </button>
                )}
              </div>
              {viewers.filter((v) => !q || v.username.toLowerCase().includes(q) || (v.fullName || '').toLowerCase().includes(q)).length === 0 ? (
                <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                  No viewer snapshots captured yet. Open your own Story and click Viewers — Nista will timestamp every new viewer automatically.
                </div>
              ) : (
                viewers
                  .filter((v) => !q || v.username.toLowerCase().includes(q) || (v.fullName || '').toLowerCase().includes(q))
                  .map((v) => (
                    <div key={v.key} className="nista-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {v.avatarUrl ? (
                        <img src={v.avatarUrl} alt={v.username} className="nista-avatar" style={{ width: 32, height: 32 }} />
                      ) : (
                        <span className="nista-avatar" style={{ width: 32, height: 32 }}>{v.username.slice(0, 1).toUpperCase()}</span>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                          @{v.username}
                          {v.liked && <Heart size={12} fill="#f43f5e" color="#f43f5e" />}
                        </div>
                        <div className="nista-muted">
                          {v.fullName ? `${v.fullName} · ` : ''}Story #{v.storyId.slice(-6)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: 11.5, fontWeight: 600 }}>{formatCompactDate(v.firstDetectedAt, use24h)}</div>
                        <div className="nista-muted">{timeAgoShort(v.firstDetectedAt)}</div>
                      </div>
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'deleted' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="nista-muted">Messages captured while Nista was active remain preserved even if unsent.</div>
                {deleted.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn danger"
                    onClick={async () => {
                      await clearVaultMessages();
                      await refresh();
                      onToast('Cleared DM vault.');
                    }}
                  >
                    <Trash2 size={12} /> Clear
                  </button>
                )}
              </div>
              {deleted.filter((m) => !q || (m.text || '').toLowerCase().includes(q) || m.threadId.includes(q)).length === 0 ? (
                <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                  No unsent messages captured yet.
                </div>
              ) : (
                deleted
                  .filter((m) => !q || (m.text || '').toLowerCase().includes(q) || m.threadId.includes(q))
                  .map((m) => (
                    <div key={m.messageId} className="nista-card" style={{ borderColor: 'rgba(244,63,94,0.35)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span className="nista-badge danger">Unsent · {m.type}</span>
                        <span className="nista-muted">{timeAgoShort(m.deletedAt || m.timestamp)}</span>
                      </div>
                      <div style={{ fontSize: 13, wordBreak: 'break-word' }}>
                        {m.text || (m.mediaUrl ? 'Media URL captured before unsend' : '(empty payload)')}
                      </div>
                      <div className="nista-muted" style={{ marginTop: 4 }}>
                        Sent {formatExactDate(m.timestamp, use24h)}
                      </div>
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'stories' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="nista-muted">Stories opened while Ghost Mode was active.</div>
                {stories.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn danger"
                    onClick={async () => {
                      await clearStoryHistory();
                      await refresh();
                      onToast('Cleared Ghost Story history.');
                    }}
                  >
                    <Trash2 size={12} /> Clear
                  </button>
                )}
              </div>
              {stories.filter((s) => !q || s.username.toLowerCase().includes(q)).length === 0 ? (
                <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                  No stories logged yet.
                </div>
              ) : (
                stories
                  .filter((s) => !q || s.username.toLowerCase().includes(q))
                  .map((s) => (
                    <div key={s.id} className="nista-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          @{s.username}{' '}
                          <span className="nista-badge" style={{ marginLeft: 6 }}>
                            {s.mediaType === 'music_photo' ? 'Music Story' : s.mediaType}
                          </span>
                        </div>
                        <div className="nista-muted">{formatCompactDate(s.viewedAt, use24h)}</div>
                      </div>
                      {s.storyUrl && (
                        <button
                          type="button"
                          className="nista-btn"
                          onClick={() => chrome.runtime.sendMessage({ type: 'NISTA_OPEN_TAB', url: s.storyUrl! })}
                        >
                          Open
                        </button>
                      )}
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'downloads' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div className="nista-muted">Saved files by folder category.</div>
                {downloads.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn danger"
                    onClick={async () => {
                      await chrome.runtime.sendMessage({ type: 'NISTA_CLEAR_DOWNLOAD_LOG' });
                      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                      await refresh();
                      onToast('Cleared download log.');
                    }}
                  >
                    <Trash2 size={12} /> Clear
                  </button>
                )}
              </div>
              {downloads.filter((d) => !q || d.filename.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)).length === 0 ? (
                <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                  No downloads logged yet.
                </div>
              ) : (
                downloads
                  .filter((d) => !q || d.filename.toLowerCase().includes(q) || d.category.toLowerCase().includes(q))
                  .map((d) => (
                    <div key={d.id} className="nista-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ fontWeight: 600, fontSize: 12, wordBreak: 'break-all' }}>{d.filename}</div>
                        <span className="nista-badge">{d.category}</span>
                      </div>
                      {d.reason && <div className="nista-muted" style={{ marginTop: 3 }}>Note: {d.reason}</div>}
                      <div className="nista-muted" style={{ marginTop: 3 }}>
                        {d.mediaType.toUpperCase()} · {formatCompactDate(d.at, use24h)}
                      </div>
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'replies' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <MessageSquarePlus size={14} /> Quick-Reply Snippets
                </div>
                <div className="nista-card">
                  <input className="nista-input" placeholder="Label" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} style={{ marginBottom: 6 }} />
                  <textarea className="nista-input" rows={2} placeholder="Reply text" value={newText} onChange={(e) => setNewText(e.target.value)} style={{ marginBottom: 6, resize: 'vertical' }} />
                  <button
                    type="button"
                    className="nista-btn primary"
                    onClick={async () => {
                      if (!newLabel.trim() || !newText.trim()) return;
                      await saveQuickReply({ id: makeId('qr'), label: newLabel.trim(), text: newText.trim(), updatedAt: Date.now() });
                      setNewLabel('');
                      setNewText('');
                      await refresh();
                      onToast('Quick reply saved.');
                    }}
                  >
                    Save Snippet
                  </button>
                </div>
                {replies.map((r) => (
                  <div key={r.id} className="nista-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12 }}>{r.label}</strong>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button type="button" className="nista-btn" style={{ padding: '4px 8px' }} onClick={() => void insertReplyIntoIg(r.text)}>
                          <Copy size={11} /> Use
                        </button>
                        <button type="button" className="nista-btn danger" style={{ padding: '4px 7px' }} onClick={async () => { await deleteQuickReply(r.id); await refresh(); }}>
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <div className="nista-muted" style={{ marginTop: 4 }}>{r.text}</div>
                  </div>
                ))}
              </div>

              <div>
                <div style={{ fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <StickyNote size={14} /> Private Contact Notes
                </div>
                <div className="nista-card">
                  <input className="nista-input" placeholder="@username" value={noteUser} onChange={(e) => setNoteUser(e.target.value)} style={{ marginBottom: 6 }} />
                  <input className="nista-input" placeholder="Tag" value={noteTag} onChange={(e) => setNoteTag(e.target.value)} style={{ marginBottom: 6 }} />
                  <textarea className="nista-input" rows={2} placeholder="Private note..." value={noteBody} onChange={(e) => setNoteBody(e.target.value)} style={{ marginBottom: 6, resize: 'vertical' }} />
                  <button
                    type="button"
                    className="nista-btn primary"
                    onClick={async () => {
                      const clean = noteUser.replace(/^@/, '').trim();
                      if (!clean || !noteBody.trim()) return;
                      await saveContactNote({ username: clean, tag: noteTag.trim() || 'Note', note: noteBody.trim(), updatedAt: Date.now() });
                      setNoteUser('');
                      setNoteTag('');
                      setNoteBody('');
                      await refresh();
                      onToast(`Saved note for @${clean}.`);
                    }}
                  >
                    Save Note
                  </button>
                </div>
                {notes.map((n) => (
                  <div key={n.username} className="nista-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <strong style={{ fontSize: 12 }}>@{n.username}</strong>{' '}
                        <span className="nista-badge" style={{ marginLeft: 4 }}>{n.tag}</span>
                      </div>
                      <button type="button" className="nista-btn danger" style={{ padding: '4px 7px' }} onClick={async () => { await deleteContactNote(n.username); await refresh(); }}>
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <div className="nista-muted" style={{ marginTop: 4 }}>{n.note}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="nista-resize-hint">Drag bottom-right corner to resize vertically</div>
      </div>
    </div>
  );
};
