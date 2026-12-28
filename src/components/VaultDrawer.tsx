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
import {
  formatBytes,
  formatCompactDate,
  formatExactDate,
  guessExtension,
  makeId,
  sanitizeFilename,
  timeAgoShort,
} from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type {
  AutoSavedStoryRecord,
  ContactNote,
  DownloadLogEntry,
  PinnedItem,
  QuickReplyTemplate,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from '../shared/types';
import {
  clearAutoSavedStories,
  clearPinnedItems,
  clearStoryHistory,
  clearStoryViewers,
  clearVaultMessages,
  deleteContactNote,
  deleteQuickReply,
  exportAllVaultData,
  getAllStoryViewers,
  getAutoSavedStories,
  getContactNotes,
  getDeletedMessages,
  getMediaBlob,
  getPinnedItems,
  getQuickReplies,
  getStoryHistory,
  removePinnedItem,
  saveContactNote,
  saveQuickReply,
} from '../storage/db';

const HelpTip: React.FC<{ text: string }> = ({ text }) => (
  <span className="nista-help-wrap" tabIndex={0}>
    <button type="button" className="nista-help-btn" aria-label={text}>?</button>
    <span className="nista-help-tip">{text}</span>
  </span>
);

export type VaultTab = 'pinned' | 'deleted' | 'viewers' | 'stories' | 'downloads' | 'replies';

interface Props {
  initialTab?: VaultTab;
  use24h: boolean;
  timeZone?: string;
  trackLikeChanges?: boolean;
  activeAccountId?: string;
  activeUsername?: string;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const CachedMediaPreview: React.FC<{ msg: VaultMessage }> = ({ msg }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [checkedCache, setCheckedCache] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSrc(null);
    setCheckedCache(false);

    void getMediaBlob(msg.messageId)
      .then((blob) => {
        if (!active) return;
        if (blob) {
          objectUrl = URL.createObjectURL(blob);
          setSrc(objectUrl);
        } else if (msg.mediaUrl && /^https?:\/\//i.test(msg.mediaUrl)) {
          setSrc(msg.mediaUrl);
        }
        setCheckedCache(true);
      })
      .catch(() => {
        if (!active) return;
        if (msg.mediaUrl && /^https?:\/\//i.test(msg.mediaUrl)) {
          setSrc(msg.mediaUrl);
        }
        setCheckedCache(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [msg.messageId, msg.mediaUrl]);

  if (!src) {
    return checkedCache ? (
      <div className="nista-muted" style={{ marginTop: 4 }}>
        Media URL captured before unsend (cached copy unavailable).
      </div>
    ) : null;
  }

  if (msg.type === 'voice') {
    return (
      <audio
        controls
        src={src}
        style={{ width: '100%', marginTop: 6, maxWidth: 320 }}
      />
    );
  }
  if (msg.type === 'video') {
    return (
      <video
        controls
        playsInline
        src={src}
        style={{ maxWidth: 260, maxHeight: 220, borderRadius: 6, marginTop: 6, display: 'block' }}
      />
    );
  }
  return (
    <img
      src={src}
      alt="Cached unsent media"
      style={{ maxWidth: 260, maxHeight: 220, borderRadius: 6, marginTop: 6, objectFit: 'cover', display: 'block' }}
    />
  );
};

export const VaultDrawer: React.FC<Props> = ({
  initialTab = 'deleted',
  use24h,
  timeZone,
  trackLikeChanges = true,
  activeAccountId,
  activeUsername,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<VaultTab>(initialTab);
  const [search, setSearch] = useState('');
  const [accountScope, setAccountScope] = useState<'active' | 'all'>(
    activeAccountId ? 'active' : 'all',
  );
  const [selectedStoryId, setSelectedStoryId] = useState<string>('all');
  const [viewerFilter, setViewerFilter] = useState<'all' | 'liked' | 'unliked'>('all');
  const [allPinned, setPinned] = useState<PinnedItem[]>([]);
  const [allDeleted, setDeleted] = useState<VaultMessage[]>([]);
  const [allViewers, setViewers] = useState<StoryViewerRecord[]>([]);
  const [allStories, setStories] = useState<StoryHistoryEntry[]>([]);
  const [allDownloads, setDownloads] = useState<DownloadLogEntry[]>([]);
  const [autoSaved, setAutoSaved] = useState<AutoSavedStoryRecord[]>([]);
  const [replies, setReplies] = useState<QuickReplyTemplate[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);

  // Per-account isolation: filter by active ds_user_id by default so switching accounts never mixes data
  const matchesAccount = (ownerUserId?: string) =>
    accountScope === 'all' || !activeAccountId ? true : ownerUserId === activeAccountId;
  const pinned = allPinned.filter((item) => matchesAccount(item.ownerUserId));
  const deleted = allDeleted.filter((item) => matchesAccount(item.ownerUserId));
  const viewers = allViewers.filter((item) => matchesAccount(item.ownerUserId));
  const stories = allStories.filter((item) => matchesAccount(item.ownerUserId));
  const downloads = allDownloads.filter((item) => matchesAccount(item.ownerUserId));

  const [newLabel, setNewLabel] = useState('');
  const [newText, setNewText] = useState('');
  const [noteUser, setNoteUser] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [noteBody, setNoteBody] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const refresh = async () => {
    const [p, d, v, s, dlRes, autoList, r, n] = await Promise.all([
      getPinnedItems(),
      getDeletedMessages(),
      getAllStoryViewers(),
      getStoryHistory(),
      safeSendBg({ type: 'NISTA_GET_DOWNLOAD_LOG' }) as Promise<{
        ok: boolean;
        log?: DownloadLogEntry[];
      }>,
      getAutoSavedStories(),
      getQuickReplies(),
      getContactNotes(),
    ]);
    setPinned(p);
    setDeleted(d);
    setViewers(v);
    setStories(s);
    setDownloads(dlRes?.ok && dlRes.log ? dlRes.log : []);
    setAutoSaved(autoList);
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
    const dlRes = (await safeSendBg({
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Vault</div>
            <HelpTip text="All saved data stays locally on this device. Switch between This Account and All Accounts below." />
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
          {activeAccountId && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'inline-flex', gap: 5 }}>
                <button
                  type="button"
                  className={`nista-tab ${accountScope === 'active' ? 'active' : ''}`}
                  style={{ fontSize: 11, padding: '3px 9px' }}
                  onClick={() => {
                    setAccountScope('active');
                    setSelectedStoryId('all');
                  }}
                >
                  This Account{activeUsername ? ` (@${activeUsername})` : ''}
                </button>
                <button
                  type="button"
                  className={`nista-tab ${accountScope === 'all' ? 'active' : ''}`}
                  style={{ fontSize: 11, padding: '3px 9px' }}
                  onClick={() => {
                    setAccountScope('all');
                    setSelectedStoryId('all');
                  }}
                >
                  All Accounts
                </button>
              </div>
              {accountScope === 'active' &&
                allViewers.length > viewers.length &&
                tab === 'viewers' && (
                  <span className="nista-muted" style={{ fontSize: 10.5 }}>
                    {allViewers.length - viewers.length} hidden from other accounts
                  </span>
                )}
            </div>
          )}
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
                <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                  <span>Pinned</span>
                  <HelpTip text="Posts, Reels, and Stories you bookmarked locally." />
                </div>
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
                            onClick={() => safeSendBg({ type: 'NISTA_OPEN_TAB', url: p.postUrl })}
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
                                const res = (await safeSendBg({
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

          {tab === 'viewers' && (() => {
            // Group remembered viewer records by Story ID (newest story first)
            const storyGroupsMap = new Map<string, { storyId: string; count: number; likes: number; unlikes: number; latestAt: number; firstAt: number }>();
            for (const rec of viewers) {
              const g = storyGroupsMap.get(rec.storyId) || {
                storyId: rec.storyId,
                count: 0,
                likes: 0,
                unlikes: 0,
                latestAt: 0,
                firstAt: rec.firstDetectedAt,
              };
              g.count += 1;
              if (rec.liked) g.likes += 1;
              if (trackLikeChanges && !rec.liked && rec.unlikedAt) g.unlikes += 1;
              if (rec.firstDetectedAt > g.latestAt) g.latestAt = rec.firstDetectedAt;
              if (rec.firstDetectedAt < g.firstAt) g.firstAt = rec.firstDetectedAt;
              storyGroupsMap.set(rec.storyId, g);
            }
            const storyGroups = Array.from(storyGroupsMap.values()).sort((a, b) => b.latestAt - a.latestAt);
            const activeStoryViewers =
              selectedStoryId === 'all'
                ? viewers
                : viewers.filter((v) => v.storyId === selectedStoryId);

            const likedTotal = activeStoryViewers.filter((v) => v.liked).length;
            const unlikedTotal = activeStoryViewers.filter((v) => trackLikeChanges && !v.liked && v.unlikedAt).length;
            const earliestAt = activeStoryViewers.reduce(
              (min, v) => (v.firstDetectedAt < min ? v.firstDetectedAt : min),
              activeStoryViewers[0]?.firstDetectedAt ?? 0,
            );

            const filtered = activeStoryViewers.filter((v) => {
              if (viewerFilter === 'liked' && !v.liked) return false;
              if (viewerFilter === 'unliked' && !(trackLikeChanges && !v.liked && v.unlikedAt)) return false;
              if (!q) return true;
              return v.username.toLowerCase().includes(q) || (v.fullName || '').toLowerCase().includes(q);
            });

            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12 }}>
                    <span>Story Analytics</span>
                    <span className="nista-help-wrap" tabIndex={0}>
                      <button type="button" className="nista-help-btn" aria-label="About Story Viewers">?</button>
                      <span className="nista-help-tip">
                        Instagram hides exact server watch times, so Nista logs the first time each viewer appears when you open Viewers. All past stories remain saved locally.
                      </span>
                    </span>
                  </div>
                  {viewers.length > 0 && (
                    <button
                      type="button"
                      className="nista-btn danger"
                      onClick={async () => {
                        await clearStoryViewers();
                        setSelectedStoryId('all');
                        await refresh();
                        onToast('Cleared Story Viewers log.');
                      }}
                    >
                      <Trash2 size={12} /> Clear
                    </button>
                  )}
                </div>

                {/* Story Selector Pills (remembers every past story) */}
                {storyGroups.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    <button
                      type="button"
                      className={`nista-tab ${selectedStoryId === 'all' ? 'active' : ''}`}
                      style={{ fontSize: 11, padding: '4px 9px' }}
                      onClick={() => setSelectedStoryId('all')}
                    >
                      All Stories ({viewers.length})
                    </button>
                    {storyGroups.map((g) => (
                      <button
                        key={g.storyId}
                        type="button"
                        className={`nista-tab ${selectedStoryId === g.storyId ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 9px' }}
                        onClick={() => setSelectedStoryId(g.storyId)}
                      >
                        #{g.storyId.slice(-6)} · {g.count}v {g.likes > 0 ? `· ${g.likes}♥` : ''}
                      </button>
                    ))}
                  </div>
                )}

                {/* Compact Stats Strip */}
                {activeStoryViewers.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                      gap: 6,
                      marginBottom: 10,
                    }}
                  >
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Views</div>
                      <div className="nista-stat-v">{activeStoryViewers.length}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Likes</div>
                      <div className="nista-stat-v">{likedTotal}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Unliked</div>
                      <div className="nista-stat-v">{unlikedTotal}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">First Seen</div>
                      <div className="nista-stat-v" style={{ fontSize: 10.5 }}>
                        {earliestAt ? formatCompactDate(earliestAt, use24h, timeZone) : '—'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Filter Chips: All / Liked / Unliked */}
                {activeStoryViewers.length > 0 && (
                  <div style={{ display: 'flex', gap: 5, marginBottom: 10 }}>
                    {(
                      [
                        { id: 'all', label: `All (${activeStoryViewers.length})` },
                        { id: 'liked', label: `Liked (${likedTotal})` },
                        { id: 'unliked', label: `Unliked (${unlikedTotal})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`nista-tab ${viewerFilter === f.id ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '3px 9px' }}
                        onClick={() => setViewerFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}

                {filtered.length === 0 ? (
                  <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                    {viewers.length === 0
                      ? 'No viewer snapshots yet. Open your Story and click Viewers.'
                      : 'No matching viewers for this filter.'}
                  </div>
                ) : (
                  filtered.map((v) => (
                    <div key={v.key} className="nista-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {v.avatarUrl ? (
                        <img src={v.avatarUrl} alt={v.username} className="nista-avatar" style={{ width: 32, height: 32 }} />
                      ) : (
                        <span className="nista-avatar" style={{ width: 32, height: 32 }}>{v.username.slice(0, 1).toUpperCase()}</span>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          @{v.username}
                          {v.liked && <Heart size={12} fill="#f43f5e" color="#f43f5e" />}
                          {trackLikeChanges && !v.liked && v.unlikedAt && (
                            <span
                              className="nista-badge danger"
                              style={{ marginLeft: 0 }}
                              title={`Unliked: ${formatCompactDate(v.unlikedAt, use24h, timeZone)}`}
                            >
                              Unliked {formatCompactDate(v.unlikedAt, use24h, timeZone)}
                            </span>
                          )}
                        </div>
                        <div className="nista-muted">
                          {selectedStoryId === 'all' ? `#${v.storyId.slice(-6)} · ` : ''}
                          {v.fullName || ''}
                          {typeof v.viewOrder === 'number' ? ` · #${v.viewOrder}` : ''}
                          {v.liked && v.likedAt ? ` · Liked ${formatExactDate(v.likedAt, use24h, timeZone)}` : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                          {formatCompactDate(v.firstDetectedAt, use24h, timeZone)}
                        </div>
                        <div className="nista-muted">
                          {timeAgoShort(v.firstDetectedAt)}
                          {v.lastDetectedAt && v.lastDetectedAt - v.firstDetectedAt > 60_000
                            ? ` · Last ${formatCompactDate(v.lastDetectedAt, use24h, timeZone)}`
                            : ''}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </>
            );
          })()}

          {tab === 'deleted' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                  <span>Deleted DMs</span>
                  <HelpTip text="Captured live while Nista is running so unsent messages stay readable here." />
                </div>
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
                        {m.text || (!m.mediaUrl && !m.mediaBlobKey ? '(empty payload)' : null)}
                        {(m.mediaUrl || m.mediaBlobKey || m.type === 'image' || m.type === 'voice' || m.type === 'video') && (
                          <CachedMediaPreview msg={m} />
                        )}
                      </div>
                      <div className="nista-muted" style={{ marginTop: 4 }}>
                        Sent {formatExactDate(m.timestamp, use24h, timeZone)}
                        {m.deletedAt ? ` · Unsent ${formatExactDate(m.deletedAt, use24h, timeZone)}` : ''}
                        {m.senderUsername ? ` · @${m.senderUsername}` : ''}
                      </div>
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'stories' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                  <span>Ghost History</span>
                  <HelpTip text="Stories opened while Ghost Mode hid your view receipt." />
                </div>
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
                        <div className="nista-muted">
                          {formatExactDate(s.viewedAt, use24h, timeZone)} · {timeAgoShort(s.viewedAt)}
                        </div>
                      </div>
                      {s.storyUrl && (
                        <button
                          type="button"
                          className="nista-btn"
                          onClick={() => safeSendBg({ type: 'NISTA_OPEN_TAB', url: s.storyUrl! })}
                        >
                          Open
                        </button>
                      )}
                    </div>
                  ))
              )}
            </>
          )}

          {tab === 'downloads' && (() => {
            const autoByUser = new Map<string, { count: number; lastAt: number }>();
            for (const rec of autoSaved) {
              const cur = autoByUser.get(rec.username) || { count: 0, lastAt: 0 };
              cur.count += 1;
              if (rec.savedAt > cur.lastAt) cur.lastAt = rec.savedAt;
              autoByUser.set(rec.username, cur);
            }
            const autoSummary = Array.from(autoByUser.entries()).sort((a, b) => b[1].lastAt - a[1].lastAt);

            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                    <span>Downloads</span>
                    <HelpTip text="Only completed downloads appear here. Cancelled or failed downloads are automatically excluded." />
                  </div>
                  {downloads.length > 0 && (
                    <button
                      type="button"
                      className="nista-btn danger"
                      onClick={async () => {
                        await safeSendBg({ type: 'NISTA_CLEAR_DOWNLOAD_LOG' });
                        window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                        await refresh();
                        onToast('Cleared download log.');
                      }}
                    >
                      <Trash2 size={12} /> Clear
                    </button>
                  )}
                </div>

                {autoSummary.length > 0 && (
                  <div className="nista-card" style={{ marginBottom: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                        <span>Auto-saved stories ({autoSaved.length})</span>
                        <HelpTip text="Stories saved silently in the background without marking them viewed." />
                      </div>
                      <button
                        type="button"
                        className="nista-btn danger"
                        style={{ padding: '3px 8px', fontSize: 10.5 }}
                        onClick={async () => {
                          await clearAutoSavedStories();
                          await refresh();
                          onToast('Cleared auto-save log.');
                        }}
                      >
                        Reset
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {autoSummary.map(([user, info]) => (
                        <span
                          key={user}
                          className="nista-badge"
                          style={{ marginLeft: 0 }}
                          title={`Last saved: ${formatExactDate(info.lastAt, use24h, timeZone)}`}
                        >
                          @{user} · {info.count}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {downloads.filter((d) => !q || d.filename.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)).length === 0 ? (
                  <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                    No completed downloads yet.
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
                        <div className="nista-muted" style={{ marginTop: 3 }}>
                          {d.mediaType.toUpperCase()}
                          {d.fileSize ? ` · ${formatBytes(d.fileSize)}` : ''}
                          {d.username ? ` · @${d.username}` : ''}
                          {` · ${formatExactDate(d.at, use24h, timeZone)}`}
                          {d.reason ? ` · ${d.reason}` : ''}
                        </div>
                      </div>
                    ))
                )}
              </>
            );
          })()}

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
      </div>
    </div>
  );
};
