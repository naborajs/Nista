import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  FolderOpen,
  Layers,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  acquireBulkDownloadDirectory,
  getRememberedFolderName,
  isDirectoryPickerSupported,
} from '../features/folder-writer';
import {
  downloadSelectedBatch,
  downloadSelectedHighlight,
  downloadSingleProfileItem,
  fetchHighlightItemsByIds,
  listActiveStoriesMeta,
  listHighlightsMeta,
  listProfileFeedPreviews,
  readDomProfileSnapshot,
  resolveProfileInfo,
  runProfileDownload,
  type HighlightSummary,
  type ProfileInfo,
  type ProgressUpdate,
  type SelectableMediaItem,
  type StoryItemPreview,
} from '../features/profile-downloader';
import {
  formatAutoSaveStatusLine,
  getAutoSaveStatusKey,
  getTrackedUsersForAccount,
} from '../shared/autosave';
import { formatCompactDate, getActiveIgUserIdFromCookie } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type {
  AutoSaveAccountStatus,
  AutoSavedStoryRecord,
  BatchDownloadItem,
  DownloadSettings,
} from '../shared/types';

interface Props {
  username: string;
  downloadSettings: DownloadSettings;
  activeAccountId?: string;
  timeZone?: string;
  onToggleAutoSaveUser: (username: string, enabled: boolean) => void;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type ModalTab = 'posts' | 'reels' | 'stories' | 'highlights';

const IG_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function fmtCount(n?: number): string {
  if (typeof n !== 'number') return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatAccountAge(joined?: string): string | null {
  if (!joined) return null;
  const parsed = Date.parse(joined);
  if (!Number.isFinite(parsed)) return null;
  const months = Math.max(0, Math.floor((Date.now() - parsed) / (1000 * 60 * 60 * 24 * 30.44)));
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y > 0) return `${y}y ${m}m old`;
  if (m > 0) return `${m}m old`;
  return 'New';
}

export const ProfileDownloadModal: React.FC<Props> = ({
  username,
  downloadSettings,
  activeAccountId,
  timeZone,
  onToggleAutoSaveUser,
  onClose,
  onToast,
}) => {
  const domSeed = readDomProfileSnapshot(username);
  const [info, setInfo] = useState<ProfileInfo | null>(
    domSeed.hdProfilePicUrl || typeof domSeed.mediaCount === 'number'
      ? {
          userId: domSeed.userId || '',
          username: domSeed.username || username,
          hdProfilePicUrl: domSeed.hdProfilePicUrl,
          isPrivate: false,
          isVerified: domSeed.isVerified,
          followedByViewer: true,
          mediaCount: domSeed.mediaCount,
          followerCount: domSeed.followerCount,
          followingCount: domSeed.followingCount,
          externalUrl: domSeed.externalUrl,
        }
      : null,
  );
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);
  const [tab, setTab] = useState<ModalTab>('posts');
  const [asZip, setAsZip] = useState<boolean>(downloadSettings.bundleCarouselAsZip);
  const [folderName, setFolderName] = useState<string | null>(null);
  const canPickFolder = isDirectoryPickerSupported();

  useEffect(() => {
    if (!canPickFolder) return;
    void getRememberedFolderName().then(setFolderName);
  }, [canPickFolder]);

  const [posts, setPosts] = useState<SelectableMediaItem[] | null>(null);
  const [reels, setReels] = useState<SelectableMediaItem[] | null>(null);
  const [stories, setStories] = useState<StoryItemPreview[] | null>(null);
  const [highlights, setHighlights] = useState<HighlightSummary[] | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveAccountStatus | undefined>(undefined);
  const [autoSaveRecords, setAutoSaveRecords] = useState<AutoSavedStoryRecord[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const normalized = username.toLowerCase();
  const ownerId = activeAccountId || getActiveIgUserIdFromCookie();
  const isAutoSaved = getTrackedUsersForAccount(downloadSettings, ownerId).includes(normalized);
  const effectiveSettings: DownloadSettings = { ...downloadSettings, bundleCarouselAsZip: asZip };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [busyAction, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadAutoSaveStatus = async () => {
      const res = (await safeSendBg({ type: 'NISTA_AUTOSAVE_STATUS' })) as {
        ok?: boolean;
        activeUserId?: string;
        statuses?: Record<string, AutoSaveAccountStatus>;
        saved?: AutoSavedStoryRecord[];
      };
      if (cancelled || !res?.ok) return;
      const key = getAutoSaveStatusKey(normalized, ownerId || res.activeUserId);
      setAutoSaveStatus(res.statuses?.[key] || res.statuses?.[normalized]);
      setAutoSaveRecords(Array.isArray(res.saved) ? res.saved : []);
    };
    void loadAutoSaveStatus();
    const onUpdated = () => void loadAutoSaveStatus();
    window.addEventListener('nista:autosave-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('nista:autosave-updated', onUpdated);
    };
  }, [normalized, ownerId, isAutoSaved]);

  // Resolve full profile metadata in background (DOM seed renders instantly on frame 0!)
  useEffect(() => {
    const controller = new AbortController();
    setLoadingInfo(true);
    setLoadError(null);
    setPosts(null);
    setReels(null);
    setStories(null);
    setHighlights(null);
    setSelectedIds(new Set());
    void resolveProfileInfo(username, controller.signal)
      .then((res) => {
        setInfo(res);
        setLoadingInfo(false);
      })
      .catch((err) => {
        if ((err as Error).name === 'AbortError') return;
        setLoadError(err instanceof Error ? err.message : 'Could not load profile details.');
        setLoadingInfo(false);
      });
    return () => controller.abort();
  }, [username]);

  // Auto-load whichever tab is open so thumbnails appear immediately
  useEffect(() => {
    let cancelled = false;
    setSubError(null);
    setSelectedIds(new Set());

    const load = async () => {
      const uid = info?.userId || '';
      const uname = info?.username || username;
      if (tab === 'posts') {
        if (posts !== null) {
          setSubLoading(false);
          setSelectedIds(new Set(posts.map((p) => p.id)));
          return;
        }
        setSubLoading(true);
        try {
          const list = await listProfileFeedPreviews(uid, uname, 'photos');
          if (!cancelled) {
            setPosts(list);
            setSelectedIds(new Set(list.map((p) => p.id)));
          }
        } catch (err) {
          if (!cancelled) setSubError(err instanceof Error ? err.message : 'Could not load posts.');
        } finally {
          if (!cancelled) setSubLoading(false);
        }
      } else if (tab === 'reels') {
        if (reels !== null) {
          setSubLoading(false);
          setSelectedIds(new Set(reels.map((r) => r.id)));
          return;
        }
        setSubLoading(true);
        try {
          const list = await listProfileFeedPreviews(uid, uname, 'reels');
          if (!cancelled) {
            setReels(list);
            setSelectedIds(new Set(list.map((r) => r.id)));
          }
        } catch (err) {
          if (!cancelled) setSubError(err instanceof Error ? err.message : 'Could not load reels.');
        } finally {
          if (!cancelled) setSubLoading(false);
        }
      } else if (tab === 'stories') {
        if (stories !== null) {
          setSubLoading(false);
          setSelectedIds(new Set(stories.map((s) => s.storyId)));
          return;
        }
        if (!uid) {
          setSubLoading(false);
          return;
        }
        setSubLoading(true);
        try {
          const list = await listActiveStoriesMeta(uid, uname, downloadSettings.preferPhotoForMusicStories);
          if (!cancelled) {
            setStories(list);
            setSelectedIds(new Set(list.map((s) => s.storyId)));
          }
        } catch (err) {
          if (!cancelled) setSubError(err instanceof Error ? err.message : 'Could not load stories.');
        } finally {
          if (!cancelled) setSubLoading(false);
        }
      } else if (tab === 'highlights') {
        if (highlights !== null) {
          setSubLoading(false);
          setSelectedIds(new Set(highlights.map((h) => h.id)));
          return;
        }
        setSubLoading(true);
        try {
          const list = await listHighlightsMeta(uid, undefined, uname);
          if (!cancelled) {
            setHighlights(list);
            setSelectedIds(new Set(list.map((h) => h.id)));
          }
        } catch (err) {
          if (!cancelled) setSubError(err instanceof Error ? err.message : 'Could not load highlights.');
        } finally {
          if (!cancelled) setSubLoading(false);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [tab, info?.userId, username]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const getTabIds = (): string[] => {
    if (tab === 'posts') return (posts || []).map((p) => p.id);
    if (tab === 'reels') return (reels || []).map((r) => r.id);
    if (tab === 'stories') return (stories || []).map((s) => s.storyId);
    return (highlights || []).map((h) => h.id);
  };

  const allTabIds = getTabIds();
  const allSelected = allTabIds.length > 0 && selectedIds.size === allTabIds.length;

  // Compute exact total files across multi-photo carousels
  const selectedFileStats = (() => {
    if (tab === 'posts') {
      const picked = (posts || []).filter((p) => selectedIds.has(p.id));
      let files = 0;
      let hasUnknownCarousel = false;
      for (const p of picked) {
        if (p.isCarousel && typeof p.slideCount !== 'number') hasUnknownCarousel = true;
        files += p.slides?.length || p.slideCount || 1;
      }
      return { posts: picked.length, files, hasUnknownCarousel };
    }
    return { posts: selectedIds.size, files: selectedIds.size, hasUnknownCarousel: false };
  })();

  const handleDownloadSelected = async () => {
    if (!info || busyAction) return;
    if (!selectedIds.size) {
      onToast('Select at least one item to download.', true);
      return;
    }
    // Acquire ONE folder picker inside the click gesture before any async fetches
    let dirHandle: FileSystemDirectoryHandle | null = null;
    if (!asZip && selectedFileStats.files > 1 && canPickFolder) {
      const acquired = await acquireBulkDownloadDirectory();
      if (acquired.status === 'cancelled') {
        onToast('Download cancelled.');
        return;
      }
      if (acquired.status === 'granted') {
        dirHandle = acquired.handle;
        setFolderName(acquired.handle.name);
      }
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyAction('selected');
    setProgress({ stage: 'Preparing files…', collected: 0 });
    try {
      if (tab === 'highlights') {
        const picked = (highlights || []).filter((h) => selectedIds.has(h.id));
        const items = await fetchHighlightItemsByIds(
          picked.map((h) => h.id),
          info.username,
          downloadSettings.preferPhotoForMusicStories,
          (p) => setProgress(p),
          controller.signal,
        );
        const res = await downloadSelectedBatch(items, info.username, 'highlights', asZip, (p) => setProgress(p), dirHandle);
        onToast(res.message, !res.ok);
      } else if (tab === 'stories') {
        const picked = (stories || []).filter((s) => selectedIds.has(s.storyId));
        const res = await downloadSelectedBatch(picked, info.username, 'stories', asZip, (p) => setProgress(p), dirHandle);
        onToast(res.message, !res.ok);
      } else {
        const source = tab === 'posts' ? posts || [] : reels || [];
        const picked = source.filter((p) => selectedIds.has(p.id));
        const expanded: BatchDownloadItem[] = [];
        for (const p of picked) {
          if (p.slides && p.slides.length > 0) expanded.push(...p.slides);
          else expanded.push(p);
        }
        const res = await downloadSelectedBatch(expanded, info.username, tab, asZip, (p) => setProgress(p), dirHandle);
        onToast(res.message, !res.ok);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') onToast('Cancelled.');
      else onToast(err instanceof Error ? err.message : 'Download failed.', true);
    } finally {
      abortRef.current = null;
      setBusyAction(null);
      setProgress(null);
    }
  };

  const handleQuickAction = async (action: 'avatar' | 'everything_zip') => {
    if (!info || busyAction) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyAction(action);
    setProgress({ stage: action === 'avatar' ? 'Saving HD photo…' : 'Collecting profile…', collected: 0 });
    try {
      const res = await runProfileDownload(info, action, effectiveSettings, (p) => setProgress(p), controller.signal);
      onToast(res.message, !res.ok);
    } catch (err) {
      if ((err as Error).name === 'AbortError') onToast('Cancelled.');
      else onToast(err instanceof Error ? err.message : 'Download failed.', true);
    } finally {
      abortRef.current = null;
      setBusyAction(null);
      setProgress(null);
    }
  };

  const ageLabel = formatAccountAge(info?.joinedDate);
  const metaParts: string[] = [];
  if (info?.category) metaParts.push(info.category);
  else if (info?.isBusiness) metaParts.push('Business');
  metaParts.push(info?.isPrivate ? 'Private' : 'Public');
  if (info?.joinedDate) metaParts.push(`Joined ${info.joinedDate}${ageLabel ? ` (${ageLabel})` : ''}`);
  if (info?.country) metaParts.push(info.country);
  if (typeof info?.formerUsernames === 'number' && info.formerUsernames > 0) {
    metaParts.push(`${info.formerUsernames} former name${info.formerUsernames === 1 ? '' : 's'}`);
  }

  return (
    <div className="nista-drawer-backdrop" onClick={() => !busyAction && onClose()}>
      <div
        className="nista-modal"
        style={{
          width: 'min(620px, 95vw)',
          height: 'min(700px, 90vh)',
          borderRadius: 16,
          fontFamily: IG_FONT,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Native Instagram-style Profile Header */}
        <div
          style={{
            padding: '16px 18px 12px',
            borderBottom: '1px solid var(--n-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              {info?.hdProfilePicUrl ? (
                <img
                  src={info.hdProfilePicUrl}
                  alt={username}
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: '1px solid var(--n-border)',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <span
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: '50%',
                    background: 'var(--n-bg-active)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 20,
                    flexShrink: 0,
                  }}
                >
                  {username.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.2, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{info?.username || username}</span>
                  {info?.isVerified && (
                    <span style={{ color: '#0095f6', fontSize: 14 }} aria-label="Verified">✓</span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--n-muted)', marginTop: 2 }}>
                  <strong style={{ color: 'var(--n-text)' }}>{fmtCount(info?.mediaCount)}</strong> posts ·{' '}
                  <strong style={{ color: 'var(--n-text)' }}>{fmtCount(info?.followerCount)}</strong> followers ·{' '}
                  <strong style={{ color: 'var(--n-text)' }}>{fmtCount(info?.followingCount)}</strong> following
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--n-muted)', marginTop: 2 }}>
                  {loadingInfo && !info?.userId ? 'Loading full details…' : metaParts.join(' · ')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(busyAction)}
              aria-label="Close"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                border: 'none',
                background: 'var(--n-bg-active)',
                color: 'var(--n-text)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* Quick Actions Row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => onToggleAutoSaveUser(normalized, !isAutoSaved)}
                style={{
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: isAutoSaved ? '#0095f6' : 'var(--n-bg-active)',
                  color: isAutoSaved ? '#ffffff' : 'var(--n-text)',
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: IG_FONT,
                  cursor: 'pointer',
                }}
              >
                {isAutoSaved ? 'Auto-save stories: ON' : 'Auto-save stories'}
              </button>
              <button
                type="button"
                disabled={!info?.hdProfilePicUrl || Boolean(busyAction)}
                onClick={() => void handleQuickAction('avatar')}
                style={{
                  height: 30,
                  padding: '0 11px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'var(--n-bg-active)',
                  color: 'var(--n-text)',
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: IG_FONT,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <User size={13} /> Save HD photo
              </button>
            </div>
            <button
              type="button"
              disabled={!allTabIds.length || Boolean(busyAction)}
              onClick={() => setSelectedIds(allSelected ? new Set() : new Set(allTabIds))}
              style={{
                height: 28,
                padding: '0 10px',
                borderRadius: 8,
                border: 'none',
                background: 'transparent',
                color: '#0095f6',
                fontSize: 12,
                fontWeight: 600,
                fontFamily: IG_FONT,
                cursor: 'pointer',
              }}
            >
              {allSelected ? 'Clear selection' : `Select all (${allTabIds.length})`}
            </button>
          </div>
          {(isAutoSaved ||
            autoSaveStatus?.lastResult === 'needs_permission' ||
            autoSaveStatus?.lastResult === 'error' ||
            autoSaveStatus?.lastResult === 'private_not_followed') && (
            <div
              style={{
                fontSize: 11.5,
                lineHeight: 1.35,
                color:
                  autoSaveStatus?.lastResult === 'error' ||
                  autoSaveStatus?.lastResult === 'private_not_followed'
                    ? 'var(--n-danger)'
                    : autoSaveStatus?.lastResult === 'needs_permission'
                      ? 'var(--n-warn-text, #f59e0b)'
                      : 'var(--n-muted)',
              }}
            >
              Auto-save: {formatAutoSaveStatusLine(autoSaveStatus, autoSaveRecords, normalized, timeZone)}
            </div>
          )}
        </div>

        {/* Clean Native Instagram Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            borderBottom: '1px solid var(--n-border)',
          }}
        >
          {(
            [
              { id: 'posts', label: 'Posts', count: posts?.length },
              { id: 'reels', label: 'Reels', count: reels?.length },
              { id: 'stories', label: 'Stories', count: stories?.length },
              { id: 'highlights', label: 'Highlights', count: highlights?.length },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                style={{
                  padding: '10px 6px',
                  border: 'none',
                  borderBottom: active ? '2px solid var(--n-text)' : '2px solid transparent',
                  background: 'transparent',
                  color: active ? 'var(--n-text)' : 'var(--n-muted)',
                  fontFamily: IG_FONT,
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                }}
              >
                {t.label}
                {typeof t.count === 'number' ? ` (${t.count})` : ''}
              </button>
            );
          })}
        </div>

        {/* Scrollable Media Grid */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {loadError && (
            <div style={{ color: 'var(--n-danger)', fontSize: 12, marginBottom: 10 }}>{loadError}</div>
          )}
          {subError && (
            <div style={{ color: 'var(--n-danger)', fontSize: 12, marginBottom: 10 }}>{subError}</div>
          )}
          {subLoading && (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--n-muted)', fontSize: 13 }}>
              Loading {tab}…
            </div>
          )}

          {!subLoading && (tab === 'posts' || tab === 'reels') && (() => {
            const list = tab === 'posts' ? posts : reels;
            if (!list || list.length === 0) {
              return (
                <div style={{ textAlign: 'center', padding: '44px 12px', color: 'var(--n-muted)', fontSize: 13 }}>
                  No {tab} loaded yet. Scroll down on the profile grid and reopen.
                </div>
              );
            }
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                {list.map((it) => {
                  const checked = selectedIds.has(it.id);
                  const multi = Boolean(it.isCarousel || (it.slideCount && it.slideCount > 1));
                  return (
                    <div
                      key={it.id}
                      onClick={() => toggleId(it.id)}
                      title={
                        multi
                          ? `${it.slideCount ? `${it.slideCount} files` : 'Multiple files'} in this post — saved as _01, _02, …`
                          : it.filename
                      }
                      style={{
                        position: 'relative',
                        aspectRatio: tab === 'reels' ? '9 / 14' : '1 / 1',
                        borderRadius: 8,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        background: '#111113',
                        outline: checked ? '2px solid #0095f6' : '2px solid transparent',
                        outlineOffset: -2,
                      }}
                    >
                      {it.thumbUrl ? (
                        <img
                          src={it.thumbUrl}
                          alt={it.label || it.id}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: checked ? 1 : 0.72 }}
                        />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a8a8a8' }}>
                          <Film size={22} />
                        </div>
                      )}
                      {/* Multi-file carousel badge */}
                      {multi && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 7,
                            right: 7,
                            background: 'rgba(0,0,0,0.68)',
                            color: '#ffffff',
                            borderRadius: 999,
                            padding: '2px 7px',
                            fontSize: 10.5,
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            backdropFilter: 'blur(6px)',
                          }}
                        >
                          <Layers size={10} />
                          {it.slideCount ? it.slideCount : 'Multi'}
                        </span>
                      )}
                      {/* Selection circle */}
                      <span
                        style={{
                          position: 'absolute',
                          top: 7,
                          left: 7,
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: checked ? 'none' : '1.5px solid rgba(255,255,255,0.85)',
                          background: checked ? '#0095f6' : 'rgba(0,0,0,0.38)',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {checked && <Check size={12} strokeWidth={3} />}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {!subLoading && tab === 'stories' && (() => {
            if (!loadingInfo && !info?.userId) {
              return (
                <div style={{ textAlign: 'center', padding: '44px 12px', color: 'var(--n-danger)', fontSize: 13 }}>
                  Could not resolve user ID for @{username} to load stories.
                </div>
              );
            }
            if (!stories || stories.length === 0) {
              return (
                <div style={{ textAlign: 'center', padding: '44px 12px', color: 'var(--n-muted)', fontSize: 13 }}>
                  {loadingInfo && !info?.userId
                    ? 'Resolving profile…'
                    : `No active stories for @${info?.username || username}.`}
                </div>
              );
            }
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                {stories.map((s) => {
                  const checked = selectedIds.has(s.storyId);
                  return (
                    <div
                      key={s.storyId}
                      onClick={() => toggleId(s.storyId)}
                      style={{
                        position: 'relative',
                        aspectRatio: '9 / 14',
                        borderRadius: 8,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        background: '#111113',
                        outline: checked ? '2px solid #0095f6' : '2px solid transparent',
                        outlineOffset: -2,
                      }}
                    >
                      {s.thumbUrl ? (
                        <img src={s.thumbUrl} alt={s.storyId} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', opacity: checked ? 1 : 0.72 }} />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a8a8a8' }}>
                          <Sparkles size={20} />
                        </div>
                      )}
                      <span
                        style={{
                          position: 'absolute',
                          top: 7,
                          left: 7,
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: checked ? 'none' : '1.5px solid rgba(255,255,255,0.85)',
                          background: checked ? '#0095f6' : 'rgba(0,0,0,0.38)',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {checked && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span
                        style={{
                          position: 'absolute',
                          bottom: 6,
                          left: 6,
                          right: 6,
                          fontSize: 10,
                          fontWeight: 600,
                          color: '#ffffff',
                          textShadow: '0 1px 4px rgba(0,0,0,0.9)',
                        }}
                      >
                        {s.takenAt ? formatCompactDate(s.takenAt) : s.kind.toUpperCase()}
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (!info || busyAction) return;
                          setBusyAction(`st_${s.storyId}`);
                          try {
                            const res = await downloadSingleProfileItem(s, info.username, 'Story');
                            onToast(res.message, !res.ok);
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        style={{
                          position: 'absolute',
                          bottom: 6,
                          right: 6,
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          border: 'none',
                          background: 'rgba(0,0,0,0.58)',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                        title="Download this story"
                      >
                        <Download size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {!subLoading && tab === 'highlights' && (() => {
            if (!highlights || highlights.length === 0) {
              return (
                <div style={{ textAlign: 'center', padding: '44px 12px', color: 'var(--n-muted)', fontSize: 13 }}>
                  No highlights found for @{info?.username || username}.
                </div>
              );
            }
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {highlights.map((h) => {
                  const checked = selectedIds.has(h.id);
                  return (
                    <div
                      key={h.id}
                      onClick={() => toggleId(h.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 10,
                        border: `1px solid ${checked ? '#0095f6' : 'var(--n-border)'}`,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            border: checked ? 'none' : '1.5px solid var(--n-muted)',
                            background: checked ? '#0095f6' : 'transparent',
                            color: '#ffffff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {checked && <Check size={12} strokeWidth={3} />}
                        </span>
                        {h.coverUrl ? (
                          <img src={h.coverUrl} alt={h.title} style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                        ) : (
                          <Layers size={18} />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {h.title}
                          </div>
                          {typeof h.mediaCount === 'number' && (
                            <div style={{ fontSize: 11.5, color: 'var(--n-muted)' }}>
                              {h.mediaCount} item{h.mediaCount === 1 ? '' : 's'}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (!info) return;
                          let dirHandle: FileSystemDirectoryHandle | null = null;
                          if (!asZip && canPickFolder) {
                            const acquired = await acquireBulkDownloadDirectory();
                            if (acquired.status === 'cancelled') {
                              onToast('Download cancelled.');
                              return;
                            }
                            if (acquired.status === 'granted') {
                              dirHandle = acquired.handle;
                              setFolderName(acquired.handle.name);
                            }
                          }
                          setBusyAction(`hl_${h.id}`);
                          try {
                            const res = await downloadSelectedHighlight(h, info.username, effectiveSettings, (p) => setProgress(p), undefined, dirHandle);
                            onToast(res.message, !res.ok);
                          } finally {
                            setBusyAction(null);
                            setProgress(null);
                          }
                        }}
                        style={{
                          height: 28,
                          padding: '0 10px',
                          borderRadius: 8,
                          border: 'none',
                          background: 'var(--n-bg-active)',
                          color: 'var(--n-text)',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Download
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {/* Sticky Footer Action Bar */}
        <div
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--n-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {busyAction && progress && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
              <span>{progress.stage} ({progress.collected})</span>
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                style={{ border: 'none', background: 'transparent', color: 'var(--n-danger)', fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--n-bg-active)', borderRadius: 8, padding: 3 }}>
                <button
                  type="button"
                  onClick={() => setAsZip(true)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: 'none',
                    background: asZip ? 'var(--n-text)' : 'transparent',
                    color: asZip ? 'var(--n-bg)' : 'var(--n-muted)',
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  ZIP file
                </button>
                <button
                  type="button"
                  onClick={() => setAsZip(false)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: 'none',
                    background: !asZip ? 'var(--n-text)' : 'transparent',
                    color: !asZip ? 'var(--n-bg)' : 'var(--n-muted)',
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Separate files
                </button>
              </div>
              {!asZip && canPickFolder && (
                <button
                  type="button"
                  title="Choose one destination folder for all bulk separate-file downloads"
                  onClick={async () => {
                    const res = await acquireBulkDownloadDirectory({ forcePick: true });
                    if (res.status === 'granted') {
                      setFolderName(res.handle.name);
                      onToast(`Bulk download folder set to "${res.handle.name}".`);
                    }
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '5px 8px',
                    borderRadius: 7,
                    border: '1px solid var(--n-border)',
                    background: 'transparent',
                    color: 'var(--n-muted)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    maxWidth: 160,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <FolderOpen size={12} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {folderName || 'Pick folder'}
                  </span>
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                disabled={!info?.userId || Boolean(busyAction)}
                onClick={() => void handleQuickAction('everything_zip')}
                style={{
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: '1px solid var(--n-border)',
                  background: 'transparent',
                  color: 'var(--n-text)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  fontFamily: IG_FONT,
                  cursor: 'pointer',
                }}
              >
                Archive all
              </button>
              <button
                type="button"
                disabled={!selectedIds.size || Boolean(busyAction)}
                onClick={() => void handleDownloadSelected()}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: selectedIds.size ? '#0095f6' : 'var(--n-bg-active)',
                  color: selectedIds.size ? '#ffffff' : 'var(--n-muted)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  fontFamily: IG_FONT,
                  cursor: selectedIds.size ? 'pointer' : 'default',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Download size={14} />
                {tab === 'posts'
                  ? `Download ${selectedFileStats.files}${selectedFileStats.hasUnknownCarousel ? '+' : ''} file${selectedFileStats.files === 1 && !selectedFileStats.hasUnknownCarousel ? '' : 's'} (${selectedFileStats.posts} post${selectedFileStats.posts === 1 ? '' : 's'})`
                  : `Download selected (${selectedIds.size})`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
