import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  Check,
  CheckSquare,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  Film,
  Heart,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  MessageCircle,
  MessageSquarePlus,
  Search,
  SlidersHorizontal,
  Square,
  StickyNote,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  countSavedStoriesToday,
  formatAutoSaveStatusLine,
  getAutoSaveStatusKey,
  getTrackedUsersForAccount,
  normalizeUsername,
} from '../shared/autosave';
import {
  getRememberedFolderStatus,
  isDirectoryPickerSupported,
  regrantRememberedFolderPermission,
  type FolderPermissionState,
} from '../features/folder-writer';
import {
  buildStructuredPath,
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
  AutoSaveAccountStatus,
  AutoSavedStoryRecord,
  ContactNote,
  DownloadLogEntry,
  NistaSettings,
  PinnedItem,
  QuickReplyTemplate,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from '../shared/types';
import {
  computeViewerInsights,
  groupDeletedByThread,
  isTodayEpoch,
  toCsv,
  validateVaultBackup,
  type VaultStorageStats,
} from '../shared/vault-utils';
import {
  clearMediaBlobCache,
  clearPinnedItems,
  clearStoryHistory,
  clearStoryViewers,
  clearVaultMessages,
  deleteContactNote,
  deleteMessagesByIds,
  deleteQuickReply,
  deleteStoryHistoryByIds,
  deleteStoryViewersByKeys,
  exportAllVaultData,
  getAllStoryViewers,
  getContactNotes,
  getDeletedMessages,
  getMediaBlob,
  getPinnedItems,
  getQuickReplies,
  getStoryHistory,
  getVaultStorageStats,
  importVaultData,
  removePinnedItem,
  saveContactNote,
  saveQuickReply,
} from '../storage/db';
import type { SettingsPatch } from '../storage/settings';

const VAULT_PREF_KEY = 'nista_vault_ui_prefs_v1';

interface VaultUiPrefs {
  rememberTab: boolean;
  lastTab?: VaultTab;
  accountScope?: 'active' | 'all';
}

function loadVaultPrefs(): VaultUiPrefs {
  try {
    const raw = localStorage.getItem(VAULT_PREF_KEY);
    if (!raw) return { rememberTab: true };
    const parsed = JSON.parse(raw) as Partial<VaultUiPrefs>;
    return {
      rememberTab: parsed.rememberTab !== false,
      lastTab: parsed.lastTab,
      accountScope: parsed.accountScope === 'all' ? 'all' : 'active',
    };
  } catch {
    return { rememberTab: true };
  }
}

function saveVaultPrefs(patch: Partial<VaultUiPrefs>): void {
  try {
    const cur = loadVaultPrefs();
    localStorage.setItem(VAULT_PREF_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    // ignore storage errors
  }
}

function triggerTextDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const HelpTip: React.FC<{ text: string }> = ({ text }) => (
  <span className="nista-help-wrap" tabIndex={0}>
    <button type="button" className="nista-help-btn" aria-label={text}>?</button>
    <span className="nista-help-tip">{text}</span>
  </span>
);

export type VaultTab =
  | 'overview'
  | 'deleted'
  | 'viewers'
  | 'stories'
  | 'downloads'
  | 'pinned'
  | 'replies'
  | 'preferences';

interface Props {
  initialTab?: VaultTab;
  use24h: boolean;
  timeZone?: string;
  trackLikeChanges?: boolean;
  activeAccountId?: string;
  activeUsername?: string;
  settings?: NistaSettings;
  onUpdateSettings?: (patch: SettingsPatch) => void;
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
    return <audio controls src={src} style={{ width: '100%', marginTop: 6, maxWidth: 340 }} />;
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

const TAB_META: Record<VaultTab, { title: string; tip: string }> = {
  overview: {
    title: 'Overview',
    tip: 'Command center showing critical alerts, deleted chats, Story insights, auto-save status, and local storage.',
  },
  deleted: {
    title: 'Deleted DMs',
    tip: 'Unsent messages captured live by Nista. Grouped by chat so you can immediately see which conversations deleted messages.',
  },
  viewers: {
    title: 'Story Viewers',
    tip: 'Snapshots of who viewed or liked your stories, plus repeat-viewer analytics. Instagram hides exact server view times.',
  },
  stories: {
    title: 'Ghost History',
    tip: 'Stories you opened while Ghost Mode hid your view receipt.',
  },
  downloads: {
    title: 'Downloads',
    tip: 'Completed downloads and background auto-saved stories. Failed or canceled downloads are excluded.',
  },
  pinned: {
    title: 'Pinned',
    tip: 'Posts, Reels, and Stories bookmarked locally on this device.',
  },
  replies: {
    title: 'Replies & Notes',
    tip: 'Reusable quick-reply snippets and private contact notes stored locally.',
  },
  preferences: {
    title: 'Preferences',
    tip: 'Memorized Vault defaults, backup import/export, and IndexedDB storage controls.',
  },
};

export const VaultDrawer: React.FC<Props> = ({
  initialTab,
  use24h,
  timeZone,
  trackLikeChanges = true,
  activeAccountId,
  activeUsername,
  settings,
  onUpdateSettings,
  onClose,
  onToast,
}) => {
  const initialPrefs = useMemo(() => loadVaultPrefs(), []);
  const [rememberTab, setRememberTab] = useState<boolean>(initialPrefs.rememberTab);
  const [tab, setTab] = useState<VaultTab>(
    initialTab || (initialPrefs.rememberTab && initialPrefs.lastTab ? initialPrefs.lastTab : 'overview'),
  );
  const [search, setSearch] = useState('');
  const [accountScope, setAccountScope] = useState<'active' | 'all'>(
    activeAccountId ? initialPrefs.accountScope || 'active' : 'all',
  );

  // Filters
  const [selectedThreadId, setSelectedThreadId] = useState<string>('all');
  const [dmTypeFilter, setDmTypeFilter] = useState<'all' | 'text' | 'media' | 'today'>('all');
  const [selectedStoryId, setSelectedStoryId] = useState<string>('all');
  const [viewerFilter, setViewerFilter] = useState<'all' | 'liked' | 'unliked'>('all');
  const [viewerView, setViewerView] = useState<'timeline' | 'repeat'>('timeline');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Loaded data
  const [allPinned, setPinned] = useState<PinnedItem[]>([]);
  const [allDeleted, setDeleted] = useState<VaultMessage[]>([]);
  const [allViewers, setViewers] = useState<StoryViewerRecord[]>([]);
  const [allStories, setStories] = useState<StoryHistoryEntry[]>([]);
  const [allDownloads, setDownloads] = useState<DownloadLogEntry[]>([]);
  const [autoSaved, setAutoSaved] = useState<AutoSavedStoryRecord[]>([]);
  const [autoStatuses, setAutoStatuses] = useState<Record<string, AutoSaveAccountStatus>>({});
  const [folderName, setFolderName] = useState<string | null>(null);
  const [folderPerm, setFolderPerm] = useState<FolderPermissionState>('none');
  const [confirmClear, setConfirmClear] = useState<
    null | 'deleted' | 'viewers' | 'stories' | 'downloads' | 'autosave' | 'pinned' | 'media'
  >(null);
  const [storageStats, setStorageStats] = useState<VaultStorageStats | null>(null);
  const [replies, setReplies] = useState<QuickReplyTemplate[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);

  // Replies & Notes form
  const [newLabel, setNewLabel] = useState('');
  const [newText, setNewText] = useState('');
  const [noteUser, setNoteUser] = useState('');
  const [noteTag, setNoteTag] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setSelectedKeys(new Set());
    setConfirmClear(null);
    if (rememberTab) saveVaultPrefs({ lastTab: tab });
  }, [tab, rememberTab]);

  useEffect(() => {
    saveVaultPrefs({ accountScope });
    setSelectedKeys(new Set());
  }, [accountScope]);

  const refresh = async () => {
    const [p, d, v, s, dlRes, autoRes, stats, r, n] = await Promise.all([
      getPinnedItems(500),
      getDeletedMessages(500),
      getAllStoryViewers(1000),
      getStoryHistory(500),
      safeSendBg({ type: 'NISTA_GET_DOWNLOAD_LOG' }) as Promise<{
        ok: boolean;
        log?: DownloadLogEntry[];
      }>,
      safeSendBg({ type: 'NISTA_AUTOSAVE_STATUS' }) as Promise<{
        ok: boolean;
        saved?: AutoSavedStoryRecord[];
        statuses?: Record<string, AutoSaveAccountStatus>;
      }>,
      getVaultStorageStats().catch(() => null),
      getQuickReplies(),
      getContactNotes(),
    ]);
    setPinned(p);
    setDeleted(d);
    setViewers(v);
    setStories(s);
    setDownloads(dlRes?.ok && dlRes.log ? dlRes.log : []);
    setAutoSaved(autoRes?.ok && Array.isArray(autoRes.saved) ? autoRes.saved : []);
    setAutoStatuses(autoRes?.ok && autoRes.statuses ? autoRes.statuses : {});
    if (isDirectoryPickerSupported()) {
      void getRememberedFolderStatus().then((st) => {
        setFolderName(st.name);
        setFolderPerm(st.permission);
      });
    }
    setStorageStats(stats);
    setReplies(r);
    setNotes(n);
  };

  useEffect(() => {
    void refresh();
    const onCountsChanged = () => {
      void refresh();
    };
    window.addEventListener('nista:counts-changed', onCountsChanged);
    window.addEventListener('nista:autosave-updated', onCountsChanged);
    return () => {
      window.removeEventListener('nista:counts-changed', onCountsChanged);
      window.removeEventListener('nista:autosave-updated', onCountsChanged);
    };
  }, []);

  // Per-account isolation
  const matchesAccount = (ownerUserId?: string) =>
    accountScope === 'all' || !activeAccountId ? true : ownerUserId === activeAccountId;
  const pinned = useMemo(() => allPinned.filter((i) => matchesAccount(i.ownerUserId)), [allPinned, accountScope, activeAccountId]);
  const deleted = useMemo(() => allDeleted.filter((i) => matchesAccount(i.ownerUserId)), [allDeleted, accountScope, activeAccountId]);
  const viewers = useMemo(() => allViewers.filter((i) => matchesAccount(i.ownerUserId)), [allViewers, accountScope, activeAccountId]);
  const stories = useMemo(() => allStories.filter((i) => matchesAccount(i.ownerUserId)), [allStories, accountScope, activeAccountId]);
  const downloads = useMemo(() => allDownloads.filter((i) => matchesAccount(i.ownerUserId)), [allDownloads, accountScope, activeAccountId]);

  const deletedThreads = useMemo(() => groupDeletedByThread(deleted), [deleted]);
  const viewerInsights = useMemo(
    () => computeViewerInsights(viewers, trackLikeChanges),
    [viewers, trackLikeChanges],
  );
  const q = search.trim().toLowerCase();

  const deletedTodayCount = useMemo(
    () => deleted.filter((m) => isTodayEpoch(m.deletedAt || m.timestamp)).length,
    [deleted],
  );
  const totalDownloadBytes = useMemo(
    () => downloads.reduce((sum, d) => sum + (d.fileSize || 0), 0),
    [downloads],
  );

  // Filtered lists per tab
  const filteredDeleted = useMemo(() => {
    return deleted.filter((m) => {
      if (selectedThreadId !== 'all' && m.threadId !== selectedThreadId) return false;
      const isMedia = m.type !== 'text' && m.type !== 'link' && m.type !== 'unknown';
      if (dmTypeFilter === 'text' && isMedia) return false;
      if (dmTypeFilter === 'media' && !isMedia) return false;
      if (dmTypeFilter === 'today' && !isTodayEpoch(m.deletedAt || m.timestamp)) return false;
      if (!q) return true;
      return (
        (m.text || '').toLowerCase().includes(q) ||
        (m.senderUsername || '').toLowerCase().includes(q) ||
        m.threadId.toLowerCase().includes(q) ||
        m.type.toLowerCase().includes(q)
      );
    });
  }, [deleted, selectedThreadId, dmTypeFilter, q]);

  const activeStoryViewers = useMemo(
    () => (selectedStoryId === 'all' ? viewers : viewers.filter((v) => v.storyId === selectedStoryId)),
    [viewers, selectedStoryId],
  );

  const filteredViewers = useMemo(() => {
    return activeStoryViewers.filter((v) => {
      if (viewerFilter === 'liked' && !v.liked) return false;
      if (viewerFilter === 'unliked' && !(trackLikeChanges && !v.liked && v.unlikedAt)) return false;
      if (!q) return true;
      return (
        v.username.toLowerCase().includes(q) ||
        (v.fullName || '').toLowerCase().includes(q) ||
        v.storyId.toLowerCase().includes(q)
      );
    });
  }, [activeStoryViewers, viewerFilter, trackLikeChanges, q]);

  const filteredStories = useMemo(
    () =>
      stories.filter(
        (s) =>
          !q ||
          s.username.toLowerCase().includes(q) ||
          s.mediaType.toLowerCase().includes(q),
      ),
    [stories, q],
  );

  const filteredDownloads = useMemo(
    () =>
      downloads.filter(
        (d) =>
          !q ||
          d.filename.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          (d.username || '').toLowerCase().includes(q) ||
          (d.reason || '').toLowerCase().includes(q),
      ),
    [downloads, q],
  );

  const filteredPinned = useMemo(
    () =>
      pinned.filter(
        (p) =>
          !q ||
          p.username.toLowerCase().includes(q) ||
          (p.caption || '').toLowerCase().includes(q) ||
          p.kind.toLowerCase().includes(q),
      ),
    [pinned, q],
  );

  // Active list keys for multi-select bar
  const visibleKeys = useMemo(() => {
    if (tab === 'deleted') return filteredDeleted.map((m) => m.messageId);
    if (tab === 'viewers' && viewerView === 'timeline') return filteredViewers.map((v) => v.key);
    if (tab === 'stories') return filteredStories.map((s) => s.id);
    if (tab === 'downloads') return filteredDownloads.map((d) => d.id);
    if (tab === 'pinned') return filteredPinned.map((p) => p.key);
    return [];
  }, [tab, viewerView, filteredDeleted, filteredViewers, filteredStories, filteredDownloads, filteredPinned]);

  const selectedVisibleCount = visibleKeys.filter((k) => selectedKeys.has(k)).length;
  const allVisibleSelected = visibleKeys.length > 0 && selectedVisibleCount === visibleKeys.length;

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(visibleKeys));
    }
  };

  const handleExportAll = async () => {
    const data = await exportAllVaultData();
    const dlRes = (await safeSendBg({
      type: 'NISTA_GET_DOWNLOAD_LOG',
    })) as { ok: boolean; log?: DownloadLogEntry[] };
    const merged = {
      ...data,
      downloadLog: dlRes?.ok && dlRes.log ? dlRes.log : [],
    };
    triggerTextDownload(
      JSON.stringify(merged, null, 2),
      `nista-vault-backup-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json',
    );
    onToast('Vault JSON backup exported.');
  };

  const handleExportCsv = () => {
    let rows: Array<Record<string, unknown>> = [];
    let name = `nista-${tab}.csv`;
    if (tab === 'deleted') {
      const src = selectedKeys.size ? filteredDeleted.filter((m) => selectedKeys.has(m.messageId)) : filteredDeleted;
      rows = src.map((m) => ({
        messageId: m.messageId,
        threadId: m.threadId,
        sender: m.senderUsername || '',
        type: m.type,
        text: m.text || '',
        sentAt: formatExactDate(m.timestamp, use24h, timeZone),
        unsentAt: m.deletedAt ? formatExactDate(m.deletedAt, use24h, timeZone) : '',
      }));
      name = 'nista-deleted-dms.csv';
    } else if (tab === 'viewers') {
      const src = selectedKeys.size ? filteredViewers.filter((v) => selectedKeys.has(v.key)) : filteredViewers;
      rows = src.map((v) => ({
        storyId: v.storyId,
        username: v.username,
        fullName: v.fullName || '',
        liked: v.liked ? 'yes' : 'no',
        firstSeenAt: formatExactDate(v.firstDetectedAt, use24h, timeZone),
        lastSeenAt: v.lastDetectedAt ? formatExactDate(v.lastDetectedAt, use24h, timeZone) : '',
        unlikedAt: v.unlikedAt ? formatExactDate(v.unlikedAt, use24h, timeZone) : '',
      }));
      name = 'nista-story-viewers.csv';
    } else if (tab === 'downloads') {
      const src = selectedKeys.size ? filteredDownloads.filter((d) => selectedKeys.has(d.id)) : filteredDownloads;
      rows = src.map((d) => ({
        filename: d.filename,
        category: d.category,
        type: d.mediaType,
        username: d.username || '',
        bytes: d.fileSize || 0,
        at: formatExactDate(d.at, use24h, timeZone),
        reason: d.reason || '',
      }));
      name = 'nista-downloads.csv';
    } else if (tab === 'stories') {
      const src = selectedKeys.size ? filteredStories.filter((s) => selectedKeys.has(s.id)) : filteredStories;
      rows = src.map((s) => ({
        username: s.username,
        mediaType: s.mediaType,
        viewedAt: formatExactDate(s.viewedAt, use24h, timeZone),
        storyUrl: s.storyUrl || '',
      }));
      name = 'nista-ghost-history.csv';
    } else if (tab === 'pinned') {
      const src = selectedKeys.size ? filteredPinned.filter((p) => selectedKeys.has(p.key)) : filteredPinned;
      rows = src.map((p) => ({
        username: p.username,
        kind: p.kind,
        postUrl: p.postUrl,
        caption: p.caption || '',
        pinnedAt: formatExactDate(p.pinnedAt, use24h, timeZone),
      }));
      name = 'nista-pinned.csv';
    }
    if (!rows.length) {
      onToast('Nothing to export as CSV on this tab.', true);
      return;
    }
    triggerTextDownload(toCsv(rows), name, 'text/csv;charset=utf-8');
    onToast(`Exported ${rows.length} rows to ${name}.`);
  };

  const handleExportSelectedJson = () => {
    const keys = selectedKeys;
    let payload: unknown = [];
    if (tab === 'deleted') payload = filteredDeleted.filter((m) => keys.has(m.messageId));
    else if (tab === 'viewers') payload = filteredViewers.filter((v) => keys.has(v.key));
    else if (tab === 'stories') payload = filteredStories.filter((s) => keys.has(s.id));
    else if (tab === 'downloads') payload = filteredDownloads.filter((d) => keys.has(d.id));
    else if (tab === 'pinned') payload = filteredPinned.filter((p) => keys.has(p.key));
    const arr = Array.isArray(payload) ? payload : [];
    if (!arr.length) return;
    triggerTextDownload(
      JSON.stringify(arr, null, 2),
      `nista-${tab}-selected-${arr.length}.json`,
      'application/json',
    );
    onToast(`Exported ${arr.length} selected item${arr.length > 1 ? 's' : ''}.`);
  };

  const handleCopySelected = async () => {
    let lines: string[] = [];
    if (tab === 'deleted') {
      lines = filteredDeleted
        .filter((m) => selectedKeys.has(m.messageId))
        .map((m) => `[${formatExactDate(m.deletedAt || m.timestamp, use24h, timeZone)}] ${m.senderUsername ? `@${m.senderUsername}` : m.threadId}: ${m.text || `[${m.type}]`}`);
    } else if (tab === 'viewers') {
      lines = filteredViewers
        .filter((v) => selectedKeys.has(v.key))
        .map((v) => `@${v.username} (${formatCompactDate(v.firstDetectedAt, use24h, timeZone)})${v.liked ? ' ♥' : ''}`);
    } else if (tab === 'stories') {
      lines = filteredStories
        .filter((s) => selectedKeys.has(s.id))
        .map((s) => `@${s.username} · ${s.mediaType} · ${formatCompactDate(s.viewedAt, use24h, timeZone)}`);
    } else if (tab === 'downloads') {
      lines = filteredDownloads
        .filter((d) => selectedKeys.has(d.id))
        .map((d) => d.filename);
    } else if (tab === 'pinned') {
      lines = filteredPinned
        .filter((p) => selectedKeys.has(p.key))
        .map((p) => `@${p.username}: ${p.postUrl}`);
    }
    if (!lines.length) return;
    await navigator.clipboard.writeText(lines.join('\n'));
    onToast(`Copied ${lines.length} selected item${lines.length > 1 ? 's' : ''}.`);
  };

  const handleDeleteSelected = async () => {
    const ids = visibleKeys.filter((k) => selectedKeys.has(k));
    if (!ids.length) return;
    if (tab === 'deleted') await deleteMessagesByIds(ids);
    else if (tab === 'viewers') await deleteStoryViewersByKeys(ids);
    else if (tab === 'stories') await deleteStoryHistoryByIds(ids);
    else if (tab === 'downloads') await safeSendBg({ type: 'NISTA_DELETE_DOWNLOAD_LOG_IDS', ids });
    else if (tab === 'pinned') {
      for (const k of ids) await removePinnedItem(k);
    }
    setSelectedKeys(new Set());
    window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    await refresh();
    onToast(`Removed ${ids.length} selected item${ids.length > 1 ? 's' : ''}.`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const check = validateVaultBackup(parsed);
      if (!check.ok || !check.data) {
        onToast(check.error || 'Invalid backup file.', true);
        return;
      }
      const imported = await importVaultData(check.data);
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
      await refresh();
      onToast(`Merged ${imported} records from backup.`);
    } catch {
      onToast('Could not read JSON backup file.', true);
    }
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

  const totalRecords =
    deleted.length + viewers.length + stories.length + downloads.length + pinned.length + replies.length + notes.length;

  const navItems: Array<{
    id: VaultTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
    danger?: boolean;
  }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={14} /> },
    { id: 'deleted', label: 'Deleted DMs', icon: <Archive size={14} />, count: deleted.length, danger: deletedTodayCount > 0 },
    { id: 'viewers', label: 'Story Viewers', icon: <Eye size={14} />, count: viewers.length },
    { id: 'stories', label: 'Ghost History', icon: <History size={14} />, count: stories.length },
    { id: 'downloads', label: 'Downloads', icon: <Download size={14} />, count: downloads.length },
    { id: 'pinned', label: 'Pinned', icon: <Bookmark size={14} />, count: pinned.length },
    { id: 'replies', label: 'Replies & Notes', icon: <MessageSquarePlus size={14} />, count: replies.length + notes.length },
    { id: 'preferences', label: 'Preferences', icon: <SlidersHorizontal size={14} /> },
  ];

  const trackedForActive = settings
    ? getTrackedUsersForAccount(settings.downloads, activeAccountId)
    : [];
  const autoSaveErrors = trackedForActive.filter((u) => {
    const key = normalizeUsername(u);
    const st = autoStatuses[getAutoSaveStatusKey(key, activeAccountId)] || autoStatuses[key];
    return st?.lastResult === 'error' || st?.lastResult === 'needs_permission';
  });
  const autoSaveTodayTotal = trackedForActive.reduce(
    (sum, u) => sum + countSavedStoriesToday(autoSaved, u, Date.now(), timeZone),
    0,
  );
  const needsFolderAllow = Boolean(folderName && folderPerm !== 'granted');

  const canExportCsv = ['deleted', 'viewers', 'stories', 'downloads', 'pinned'].includes(tab);

  return (
    <div className="nista-drawer-backdrop" onClick={onClose}>
      <div className="nista-modal nista-vault-modal" onClick={(e) => e.stopPropagation()}>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFile(e)}
        />

        {/* Standalone App Header */}
        <div className="nista-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div className="nista-vault-app-icon">
              <Database size={14} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>Nista Vault</span>
                <span className="nista-badge" style={{ marginLeft: 0 }}>{TAB_META[tab].title}</span>
                <HelpTip text={TAB_META[tab].tip} />
              </div>
              <div className="nista-muted" style={{ fontSize: 10.5 }}>
                Local-only encrypted browser storage · {totalRecords} items{storageStats?.mediaBlobBytes ? ` · ${formatBytes(storageStats.mediaBlobBytes)} cached media` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="nista-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Merge a previously exported Vault JSON backup"
            >
              <Upload size={12} /> Import
            </button>
            {canExportCsv && (
              <button
                type="button"
                className="nista-btn"
                onClick={handleExportCsv}
                title="Export this tab (or selected rows) as CSV"
              >
                CSV
              </button>
            )}
            <button type="button" className="nista-btn" onClick={() => void handleExportAll()}>
              <Download size={12} /> Backup
            </button>
            <button type="button" className="nista-btn" onClick={onClose} aria-label="Close Vault">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* 2-Column App Shell */}
        <div className="nista-vault-shell">
          <aside className="nista-vault-nav">
            <div className="nista-vault-nav-list">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nista-vault-nav-btn ${tab === item.id ? 'active' : ''}`}
                  onClick={() => setTab(item.id)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {item.icon}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.label}
                    </span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span className={`nista-badge ${item.danger ? 'danger' : ''}`} style={{ marginLeft: 4 }}>
                      {item.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="nista-vault-nav-footer">
              <div className="nista-muted" style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', marginBottom: 4 }}>
                ACCOUNT SCOPE
              </div>
              {activeAccountId ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <button
                    type="button"
                    className={`nista-vault-scope-btn ${accountScope === 'active' ? 'active' : ''}`}
                    onClick={() => {
                      setAccountScope('active');
                      setSelectedStoryId('all');
                      setSelectedThreadId('all');
                    }}
                  >
                    {activeUsername ? `@${activeUsername}` : `ID ${activeAccountId.slice(-6)}`}
                  </button>
                  <button
                    type="button"
                    className={`nista-vault-scope-btn ${accountScope === 'all' ? 'active' : ''}`}
                    onClick={() => {
                      setAccountScope('all');
                      setSelectedStoryId('all');
                      setSelectedThreadId('all');
                    }}
                  >
                    All Accounts
                  </button>
                </div>
              ) : (
                <div className="nista-muted" style={{ fontSize: 10.5 }}>All local data</div>
              )}

              {storageStats && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--n-border)' }}>
                  <div className="nista-muted" style={{ fontSize: 10, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Cache</span>
                    <span>{formatBytes(storageStats.mediaBlobBytes)}</span>
                  </div>
                  <div className="nista-vault-meter">
                    <div
                      className="nista-vault-meter-fill"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (storageStats.mediaBlobBytes /
                              (Math.max(10, settings?.vault.maxMediaCacheMb || 250) * 1024 * 1024)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </aside>

          <main className="nista-vault-main">
            {/* Search Bar on list tabs */}
            {tab !== 'overview' && tab !== 'replies' && tab !== 'preferences' && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <Search size={13} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--n-muted)' }} />
                  <input
                    className="nista-input"
                    style={{ paddingLeft: 30 }}
                    placeholder={`Search ${TAB_META[tab].title.toLowerCase()}...`}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                {visibleKeys.length > 0 && (
                  <button
                    type="button"
                    className="nista-btn"
                    onClick={toggleSelectAll}
                    title={allVisibleSelected ? 'Clear selection' : 'Select all visible items'}
                  >
                    {allVisibleSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                    {allVisibleSelected ? 'Clear' : `Select All (${visibleKeys.length})`}
                  </button>
                )}
              </div>
            )}

            {/* Live Selection Action Bar */}
            {selectedVisibleCount > 0 && (
              <div className="nista-vault-select-bar">
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12 }}>
                  <Check size={13} />
                  <span>{selectedVisibleCount} selected</span>
                  <span className="nista-muted" style={{ fontWeight: 500 }}>of {visibleKeys.length}</span>
                </div>
                <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="nista-btn" style={{ padding: '4px 9px' }} onClick={() => void handleCopySelected()}>
                    <Copy size={11} /> Copy
                  </button>
                  <button type="button" className="nista-btn" style={{ padding: '4px 9px' }} onClick={handleExportSelectedJson}>
                    <Download size={11} /> JSON
                  </button>
                  {canExportCsv && (
                    <button type="button" className="nista-btn" style={{ padding: '4px 9px' }} onClick={handleExportCsv}>
                      CSV
                    </button>
                  )}
                  <button type="button" className="nista-btn danger" style={{ padding: '4px 9px' }} onClick={() => void handleDeleteSelected()}>
                    <Trash2 size={11} /> Delete ({selectedVisibleCount})
                  </button>
                  <button type="button" className="nista-btn" style={{ padding: '4px 8px' }} onClick={() => setSelectedKeys(new Set())}>
                    Clear
                  </button>
                </div>
              </div>
            )}

            {/* ── OVERVIEW DASHBOARD ── */}
            {tab === 'overview' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="nista-vault-kpi-grid">
                  <button type="button" className="nista-vault-kpi" onClick={() => setTab('deleted')}>
                    <div className="nista-stat-k">Deleted DMs</div>
                    <div className="nista-stat-v">{deleted.length}</div>
                    <div className="nista-muted" style={{ fontSize: 10.5 }}>
                      {deletedThreads.length} chat{deletedThreads.length === 1 ? '' : 's'} · {deletedTodayCount} today
                    </div>
                  </button>
                  <button type="button" className="nista-vault-kpi" onClick={() => setTab('viewers')}>
                    <div className="nista-stat-k">Story Viewers</div>
                    <div className="nista-stat-v">{viewers.length}</div>
                    <div className="nista-muted" style={{ fontSize: 10.5 }}>
                      {viewerInsights.likedCount} likes · {viewerInsights.unlikedCount} unliked
                    </div>
                  </button>
                  <button type="button" className="nista-vault-kpi" onClick={() => setTab('downloads')}>
                    <div className="nista-stat-k">Downloads</div>
                    <div className="nista-stat-v">{downloads.length}</div>
                    <div className="nista-muted" style={{ fontSize: 10.5 }}>
                      {autoSaved.length} auto-saved{totalDownloadBytes ? ` · ${formatBytes(totalDownloadBytes)}` : ''}
                    </div>
                  </button>
                  <button type="button" className="nista-vault-kpi" onClick={() => setTab('stories')}>
                    <div className="nista-stat-k">Ghost History</div>
                    <div className="nista-stat-v">{stories.length}</div>
                    <div className="nista-muted" style={{ fontSize: 10.5 }}>
                      {pinned.length} pinned · {replies.length + notes.length} notes
                    </div>
                  </button>
                </div>

                {/* Critical Alerts */}
                {(autoSaveErrors.length > 0 || needsFolderAllow || viewerInsights.unlikedCount > 0 || deletedTodayCount > 0) && (
                  <div className="nista-card" style={{ borderColor: 'var(--n-danger)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12, marginBottom: 8 }}>
                      <AlertTriangle size={13} style={{ color: 'var(--n-danger)' }} />
                      <span>Critical Highlights</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                      {needsFolderAllow && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span>Download folder "{folderName}/" needs permission to resume silent auto-save after restart.</span>
                          <button
                            type="button"
                            className="nista-btn primary"
                            style={{ padding: '3px 9px', flexShrink: 0 }}
                            onClick={async () => {
                              const res = await regrantRememberedFolderPermission();
                              if (res.status === 'granted') {
                                setFolderName(res.handle.name);
                                setFolderPerm('granted');
                                onToast(`Folder "${res.handle.name}/" unlocked.`);
                              } else {
                                onToast('Folder permission was not granted.', true);
                              }
                            }}
                          >
                            ALLOW
                          </button>
                        </div>
                      )}
                      {deletedTodayCount > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>{deletedTodayCount} message{deletedTodayCount > 1 ? 's' : ''} unsent today across {deletedThreads.length} chat{deletedThreads.length > 1 ? 's' : ''}.</span>
                          <button type="button" className="nista-btn" style={{ padding: '3px 9px' }} onClick={() => { setDmTypeFilter('today'); setTab('deleted'); }}>
                            Inspect
                          </button>
                        </div>
                      )}
                      {viewerInsights.unlikedCount > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>{viewerInsights.unlikedCount} viewer{viewerInsights.unlikedCount > 1 ? 's' : ''} unliked your story.</span>
                          <button type="button" className="nista-btn" style={{ padding: '3px 9px' }} onClick={() => { setViewerFilter('unliked'); setTab('viewers'); }}>
                            View
                          </button>
                        </div>
                      )}
                      {autoSaveErrors.length > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Auto-save needs attention for {autoSaveErrors.map((u) => `@${u}`).join(', ')}.</span>
                          <button type="button" className="nista-btn" style={{ padding: '3px 9px' }} onClick={() => setTab('downloads')}>
                            Check
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
                  {/* Chats that deleted messages */}
                  <div className="nista-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <MessageCircle size={13} /> Chats with Deleted DMs
                      </strong>
                      {deletedThreads.length > 0 && (
                        <button type="button" className="nista-vault-link-btn" onClick={() => setTab('deleted')}>
                          See all
                        </button>
                      )}
                    </div>
                    {deletedThreads.length === 0 ? (
                      <div className="nista-muted">No deleted chats captured yet.</div>
                    ) : (
                      deletedThreads.slice(0, 5).map((t) => (
                        <button
                          key={t.threadId}
                          type="button"
                          className="nista-vault-mini-row"
                          onClick={() => {
                            setSelectedThreadId(t.threadId);
                            setTab('deleted');
                          }}
                        >
                          <div style={{ minWidth: 0, textAlign: 'left' }}>
                            <div style={{ fontWeight: 600, fontSize: 12 }}>{t.senderLabel}</div>
                            <div className="nista-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {t.preview}
                            </div>
                          </div>
                          <span className="nista-badge danger" style={{ marginLeft: 8, flexShrink: 0 }}>
                            {t.count} unsent
                          </span>
                        </button>
                      ))
                    )}
                  </div>

                  {/* Top Repeat Story Viewers */}
                  <div className="nista-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Users size={13} /> Top Story Viewers
                      </strong>
                      {viewerInsights.repeatViewers.length > 0 && (
                        <button type="button" className="nista-vault-link-btn" onClick={() => { setViewerView('repeat'); setTab('viewers'); }}>
                          Leaderboard
                        </button>
                      )}
                    </div>
                    {viewerInsights.repeatViewers.length === 0 ? (
                      <div className="nista-muted">Open your story Viewers list to start tracking.</div>
                    ) : (
                      viewerInsights.repeatViewers.slice(0, 5).map((u) => (
                        <div key={u.viewerId || u.username} className="nista-vault-mini-row" style={{ cursor: 'default' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 12 }}>@{u.username}</div>
                            <div className="nista-muted">
                              {u.storiesSeen} stor{u.storiesSeen === 1 ? 'y' : 'ies'}
                              {u.likesGiven > 0 ? ` · ${u.likesGiven} liked` : ''}
                              {u.unlikesGiven > 0 ? ` · ${u.unlikesGiven} unliked` : ''}
                            </div>
                          </div>
                          <span className="nista-muted" style={{ fontSize: 10.5, flexShrink: 0 }}>
                            {timeAgoShort(u.latestAt)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Tracked Auto-Save Health */}
                {(trackedForActive.length > 0 || folderName) && (
                  <div className="nista-card" style={{ marginBottom: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                        Auto-Save Status{' '}
                        {activeUsername
                          ? activeAccountId
                            ? `(@${activeUsername} · ID ${activeAccountId})`
                            : `(@${activeUsername})`
                          : activeAccountId
                            ? `(ID ${activeAccountId})`
                            : ''}
                      </div>
                      <span className="nista-muted" style={{ fontSize: 10.5 }}>
                        {autoSaveTodayTotal} saved today
                      </span>
                    </div>
                    {isDirectoryPickerSupported() && (
                      <div
                        style={{
                          fontSize: 11,
                          marginBottom: trackedForActive.length > 0 ? 8 : 0,
                          color: needsFolderAllow ? 'var(--n-danger)' : 'var(--n-muted)',
                        }}
                      >
                        Folder:{' '}
                        {folderName
                          ? folderPerm === 'granted'
                            ? `${folderName}/ (silent auto-save active)`
                            : `${folderName}/ — ALLOW required after restart`
                          : 'Default Downloads/Nista/'}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {trackedForActive.map((u) => {
                        const key = normalizeUsername(u);
                        const st = autoStatuses[getAutoSaveStatusKey(key, activeAccountId)] || autoStatuses[key];
                        return (
                          <div key={u} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11.5 }}>
                            <strong>@{key}</strong>
                            <span
                              style={{
                                color:
                                  st?.lastResult === 'error' || st?.lastResult === 'needs_permission'
                                    ? 'var(--n-danger)'
                                    : 'var(--n-muted)',
                                textAlign: 'right',
                              }}
                            >
                              {formatAutoSaveStatusLine(st, autoSaved, key, timeZone)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── DELETED DMs (with Deleted Chats Grouping!) ── */}
            {tab === 'deleted' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'all', label: `All (${deleted.length})` },
                        { id: 'today', label: `Today (${deletedTodayCount})` },
                        { id: 'text', label: 'Text' },
                        { id: 'media', label: 'Media / Voice' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`nista-tab ${dmTypeFilter === f.id ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '3px 9px' }}
                        onClick={() => setDmTypeFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  {deleted.length > 0 && (
                    confirmClear === 'deleted' ? (
                      <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="nista-btn danger"
                          onClick={async () => {
                            await clearVaultMessages();
                            setConfirmClear(null);
                            setSelectedKeys(new Set());
                            setSelectedThreadId('all');
                            window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                            await refresh();
                            onToast('Cleared DM vault.');
                          }}
                        >
                          Confirm Clear All
                        </button>
                        <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={() => setConfirmClear('deleted')}
                      >
                        <Trash2 size={12} /> Clear All
                      </button>
                    )
                  )}
                </div>

                {/* Deleted Chats Selector */}
                {deletedThreads.length > 0 && (
                  <div className="nista-vault-chip-strip">
                    <button
                      type="button"
                      className={`nista-tab ${selectedThreadId === 'all' ? 'active' : ''}`}
                      style={{ fontSize: 11, padding: '4px 9px' }}
                      onClick={() => setSelectedThreadId('all')}
                    >
                      All Chats ({deletedThreads.length})
                    </button>
                    {deletedThreads.map((t) => (
                      <button
                        key={t.threadId}
                        type="button"
                        className={`nista-tab ${selectedThreadId === t.threadId ? 'active' : ''}`}
                        style={{ fontSize: 11, padding: '4px 9px' }}
                        onClick={() => setSelectedThreadId(t.threadId)}
                      >
                        {t.senderLabel} · {t.count}
                        {t.mediaCount > 0 ? ` (${t.mediaCount} media)` : ''}
                      </button>
                    ))}
                  </div>
                )}

                {filteredDeleted.length === 0 ? (
                  <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 28 }}>
                    No unsent messages match this filter.
                  </div>
                ) : (
                  filteredDeleted.map((m) => {
                    const checked = selectedKeys.has(m.messageId);
                    return (
                      <div
                        key={m.messageId}
                        className={`nista-card nista-vault-item ${checked ? 'selected' : ''}`}
                        style={{ borderColor: checked ? 'var(--n-accent-bg)' : 'rgba(244,63,94,0.32)' }}
                      >
                        <button
                          type="button"
                          className="nista-vault-check"
                          onClick={() => toggleSelect(m.messageId)}
                          aria-label="Select deleted message"
                        >
                          {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="nista-badge danger" style={{ marginLeft: 0 }}>Unsent · {m.type}</span>
                              <span style={{ fontWeight: 600, fontSize: 12 }}>
                                {m.senderUsername ? `@${m.senderUsername}` : `Chat #${m.threadId.slice(-6)}`}
                              </span>
                            </div>
                            <span className="nista-muted">{timeAgoShort(m.deletedAt || m.timestamp)}</span>
                          </div>
                          <div style={{ fontSize: 13, wordBreak: 'break-word' }}>
                            {m.text || (!m.mediaUrl && !m.mediaBlobKey ? '(empty payload)' : null)}
                            {(m.mediaUrl || m.mediaBlobKey || m.type === 'image' || m.type === 'voice' || m.type === 'video') && (
                              <CachedMediaPreview msg={m} />
                            )}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                            <div className="nista-muted">
                              Sent {formatExactDate(m.timestamp, use24h, timeZone)}
                              {m.deletedAt ? ` · Unsent ${formatExactDate(m.deletedAt, use24h, timeZone)}` : ''}
                            </div>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              {m.text && (
                                <button
                                  type="button"
                                  className="nista-btn"
                                  style={{ padding: '3px 7px', fontSize: 10.5 }}
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(m.text || '');
                                    onToast('Copied message text.');
                                  }}
                                >
                                  <Copy size={11} />
                                </button>
                              )}
                              {m.threadId && (
                                <button
                                  type="button"
                                  className="nista-btn"
                                  style={{ padding: '3px 7px', fontSize: 10.5 }}
                                  onClick={() => safeSendBg({ type: 'NISTA_OPEN_TAB', url: `https://www.instagram.com/direct/t/${m.threadId}/` })}
                                  title="Open chat thread"
                                >
                                  <ExternalLink size={11} /> Chat
                                </button>
                              )}
                              <button
                                type="button"
                                className="nista-btn danger"
                                style={{ padding: '3px 7px', fontSize: 10.5 }}
                                onClick={async () => {
                                  await deleteMessagesByIds([m.messageId]);
                                  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                                  await refresh();
                                }}
                                title="Delete record"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}

            {/* ── STORY VIEWERS (Timeline + Repeat Leaderboard) ── */}
            {tab === 'viewers' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
                  <div style={{ display: 'inline-flex', gap: 5 }}>
                    <button
                      type="button"
                      className={`nista-tab ${viewerView === 'timeline' ? 'active' : ''}`}
                      style={{ fontSize: 11, padding: '4px 9px' }}
                      onClick={() => setViewerView('timeline')}
                    >
                      Timeline ({activeStoryViewers.length})
                    </button>
                    <button
                      type="button"
                      className={`nista-tab ${viewerView === 'repeat' ? 'active' : ''}`}
                      style={{ fontSize: 11, padding: '4px 9px' }}
                      onClick={() => setViewerView('repeat')}
                    >
                      Repeat Viewers ({viewerInsights.repeatViewers.length})
                    </button>
                  </div>
                  {viewers.length > 0 && (
                    confirmClear === 'viewers' ? (
                      <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="nista-btn danger"
                          onClick={async () => {
                            await clearStoryViewers();
                            setConfirmClear(null);
                            setSelectedStoryId('all');
                            setSelectedKeys(new Set());
                            window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                            await refresh();
                            onToast('Cleared Story Viewers log.');
                          }}
                        >
                          Confirm Clear All
                        </button>
                        <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={() => setConfirmClear('viewers')}
                      >
                        <Trash2 size={12} /> Clear All
                      </button>
                    )
                  )}
                </div>

                {viewerInsights.storyGroups.length > 0 && viewerView === 'timeline' && (
                  <div className="nista-vault-chip-strip">
                    <button
                      type="button"
                      className={`nista-tab ${selectedStoryId === 'all' ? 'active' : ''}`}
                      style={{ fontSize: 11, padding: '4px 9px' }}
                      onClick={() => setSelectedStoryId('all')}
                    >
                      All Stories ({viewers.length})
                    </button>
                    {viewerInsights.storyGroups.map((g) => (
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

                {activeStoryViewers.length > 0 && (
                  <div className="nista-vault-kpi-grid" style={{ marginBottom: 10 }}>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Views</div>
                      <div className="nista-stat-v">{activeStoryViewers.length}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Likes</div>
                      <div className="nista-stat-v">{activeStoryViewers.filter((v) => v.liked).length}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">Unliked</div>
                      <div className="nista-stat-v">{activeStoryViewers.filter((v) => trackLikeChanges && !v.liked && v.unlikedAt).length}</div>
                    </div>
                    <div className="nista-stat-box">
                      <div className="nista-stat-k">First Seen</div>
                      <div className="nista-stat-v" style={{ fontSize: 10.5 }}>
                        {viewerInsights.earliestAt ? formatCompactDate(viewerInsights.earliestAt, use24h, timeZone) : '—'}
                      </div>
                    </div>
                  </div>
                )}

                {viewerView === 'repeat' ? (
                  viewerInsights.repeatViewers.filter((u) => !q || u.username.toLowerCase().includes(q)).length === 0 ? (
                    <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                      No repeat viewers yet.
                    </div>
                  ) : (
                    viewerInsights.repeatViewers
                      .filter((u) => !q || u.username.toLowerCase().includes(q))
                      .map((u, idx) => (
                        <div key={u.viewerId || u.username} className="nista-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className="nista-badge" style={{ marginLeft: 0, width: 28, textAlign: 'center' }}>#{idx + 1}</span>
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt={u.username} className="nista-avatar" style={{ width: 32, height: 32 }} />
                          ) : (
                            <span className="nista-avatar" style={{ width: 32, height: 32 }}>{u.username.slice(0, 1).toUpperCase()}</span>
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>@{u.username}</div>
                            <div className="nista-muted">{u.fullName || ''}</div>
                          </div>
                          <div style={{ textAlign: 'right', fontSize: 11.5 }}>
                            <strong>{u.storiesSeen} stor{u.storiesSeen === 1 ? 'y' : 'ies'}</strong>
                            <div className="nista-muted">
                              {u.likesGiven}♥{u.unlikesGiven > 0 ? ` · ${u.unlikesGiven} unliked` : ''}
                            </div>
                          </div>
                        </div>
                      ))
                  )
                ) : (
                  <>
                    {activeStoryViewers.length > 0 && (
                      <div style={{ display: 'flex', gap: 5, marginBottom: 10 }}>
                        {(
                          [
                            { id: 'all', label: `All (${activeStoryViewers.length})` },
                            { id: 'liked', label: `Liked (${activeStoryViewers.filter((v) => v.liked).length})` },
                            { id: 'unliked', label: `Unliked (${activeStoryViewers.filter((v) => trackLikeChanges && !v.liked && v.unlikedAt).length})` },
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
                    {filteredViewers.length === 0 ? (
                      <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                        {viewers.length === 0
                          ? 'No viewer snapshots yet. Open your Story and click Viewers.'
                          : 'No matching viewers for this filter.'}
                      </div>
                    ) : (
                      filteredViewers.map((v) => {
                        const checked = selectedKeys.has(v.key);
                        return (
                          <div key={v.key} className={`nista-card nista-vault-item ${checked ? 'selected' : ''}`}>
                            <button type="button" className="nista-vault-check" onClick={() => toggleSelect(v.key)} aria-label="Select viewer">
                              {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                            </button>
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
                                  <span className="nista-badge danger" style={{ marginLeft: 0 }}>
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
                              <div className="nista-muted">{timeAgoShort(v.firstDetectedAt)}</div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </>
                )}
              </>
            )}

            {/* ── GHOST HISTORY ── */}
            {tab === 'stories' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                  {stories.length > 0 && (
                    confirmClear === 'stories' ? (
                      <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="nista-btn danger"
                          onClick={async () => {
                            await clearStoryHistory();
                            setConfirmClear(null);
                            setSelectedKeys(new Set());
                            window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                            await refresh();
                            onToast('Cleared Ghost Story history.');
                          }}
                        >
                          Confirm Clear All
                        </button>
                        <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={() => setConfirmClear('stories')}
                      >
                        <Trash2 size={12} /> Clear All
                      </button>
                    )
                  )}
                </div>
                {filteredStories.length === 0 ? (
                  <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                    No stories logged yet.
                  </div>
                ) : (
                  filteredStories.map((s) => {
                    const checked = selectedKeys.has(s.id);
                    return (
                      <div key={s.id} className={`nista-card nista-vault-item ${checked ? 'selected' : ''}`}>
                        <button type="button" className="nista-vault-check" onClick={() => toggleSelect(s.id)} aria-label="Select story log">
                          {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
                        <div style={{ flex: 1, minWidth: 0 }}>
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
                          <button type="button" className="nista-btn" onClick={() => safeSendBg({ type: 'NISTA_OPEN_TAB', url: s.storyUrl! })}>
                            <ExternalLink size={12} /> Open
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </>
            )}

            {/* ── DOWNLOADS ── */}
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div className="nista-muted" style={{ fontSize: 11.5 }}>
                      Total logged: {downloads.length}{totalDownloadBytes ? ` · ${formatBytes(totalDownloadBytes)}` : ''}
                    </div>
                    {downloads.length > 0 && (
                      confirmClear === 'downloads' ? (
                        <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="nista-btn danger"
                            onClick={async () => {
                              await safeSendBg({ type: 'NISTA_CLEAR_DOWNLOAD_LOG' });
                              setConfirmClear(null);
                              setSelectedKeys(new Set());
                              window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                              await refresh();
                              onToast('Cleared download log (files on disk untouched).');
                            }}
                          >
                            Confirm Clear All
                          </button>
                          <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="nista-btn danger"
                          onClick={() => setConfirmClear('downloads')}
                        >
                          <Trash2 size={12} /> Clear All
                        </button>
                      )
                    )}
                  </div>

                  {autoSummary.length > 0 && (
                    <div className="nista-card" style={{ marginBottom: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong style={{ fontSize: 12 }}>Auto-saved stories ({autoSaved.length})</strong>
                        {confirmClear === 'autosave' ? (
                          <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="nista-btn danger"
                              style={{ padding: '3px 8px', fontSize: 10.5 }}
                              onClick={async () => {
                                await safeSendBg({ type: 'NISTA_AUTOSAVE_CLEAR_HISTORY' });
                                setConfirmClear(null);
                                await refresh();
                                onToast('Cleared auto-save log & check errors (tracked users kept).');
                              }}
                            >
                              Confirm Reset
                            </button>
                            <button
                              type="button"
                              className="nista-btn"
                              style={{ padding: '3px 8px', fontSize: 10.5 }}
                              onClick={() => setConfirmClear(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="nista-btn danger"
                            style={{ padding: '3px 8px', fontSize: 10.5 }}
                            onClick={() => setConfirmClear('autosave')}
                          >
                            Reset
                          </button>
                        )}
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

                  {filteredDownloads.length === 0 ? (
                    <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                      No completed downloads yet.
                    </div>
                  ) : (
                    filteredDownloads.map((d) => {
                      const checked = selectedKeys.has(d.id);
                      return (
                        <div key={d.id} className={`nista-card nista-vault-item ${checked ? 'selected' : ''}`}>
                          <button type="button" className="nista-vault-check" onClick={() => toggleSelect(d.id)} aria-label="Select download">
                            {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                          </button>
                          <div style={{ flex: 1, minWidth: 0 }}>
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
                        </div>
                      );
                    })
                  )}
                </>
              );
            })()}

            {/* ── PINNED ── */}
            {tab === 'pinned' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                  {pinned.length > 0 && (
                    confirmClear === 'pinned' ? (
                      <div style={{ display: 'inline-flex', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="nista-btn danger"
                          onClick={async () => {
                            await clearPinnedItems();
                            setConfirmClear(null);
                            setSelectedKeys(new Set());
                            window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                            await refresh();
                            onToast('Cleared all pinned items.');
                          }}
                        >
                          Confirm Clear Pinned
                        </button>
                        <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="nista-btn danger"
                        onClick={() => setConfirmClear('pinned')}
                      >
                        <Trash2 size={12} /> Clear Pinned
                      </button>
                    )
                  )}
                </div>
                {filteredPinned.length === 0 ? (
                  <div className="nista-card nista-muted" style={{ textAlign: 'center', padding: 24 }}>
                    No pinned posts yet. Click the Pin icon on any feed post, Reel, or Story.
                  </div>
                ) : (
                  filteredPinned.map((p) => {
                    const previewSrc = p.thumbnailUrl || (p.kind !== 'reel' ? p.mediaUrl : undefined);
                    const checked = selectedKeys.has(p.key);
                    return (
                      <div key={p.key} className={`nista-pinned-card ${checked ? 'selected' : ''}`}>
                        <button type="button" className="nista-vault-check" onClick={() => toggleSelect(p.key)} aria-label="Select pinned item">
                          {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                        </button>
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
                            <span className="nista-badge" style={{ marginLeft: 0, textTransform: 'uppercase' }}>{p.kind}</span>
                            <span className="nista-muted">{formatCompactDate(p.pinnedAt, use24h, timeZone)}</span>
                          </div>
                          <div className="nista-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {p.caption || p.postUrl}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <button type="button" className="nista-btn" style={{ padding: '5px 9px' }} onClick={() => safeSendBg({ type: 'NISTA_OPEN_TAB', url: p.postUrl })}>
                            <ExternalLink size={12} /> Open
                          </button>
                          {p.mediaUrl && /^https?:\/\//i.test(p.mediaUrl) && (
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
                                    category: buildStructuredPath('Pinned', p.username),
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

            {/* ── REPLIES & NOTES ── */}
            {tab === 'replies' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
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

            {/* ── PREFERENCES & STORAGE INSPECTOR ── */}
            {tab === 'preferences' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="nista-card" style={{ marginBottom: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 8 }}>Memorized UI Preferences</div>
                  <label className="nista-vault-pref-row">
                    <span>Remember last open Vault tab</span>
                    <input
                      type="checkbox"
                      checked={rememberTab}
                      onChange={(e) => {
                        setRememberTab(e.target.checked);
                        saveVaultPrefs({ rememberTab: e.target.checked });
                      }}
                    />
                  </label>
                  {settings && onUpdateSettings && (
                    <>
                      <label className="nista-vault-pref-row">
                        <span>Capture unsent / deleted DMs</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.enabled}
                          onChange={(e) => onUpdateSettings({ vault: { enabled: e.target.checked } })}
                        />
                      </label>
                      <label className="nista-vault-pref-row">
                        <span>Cache DM media blobs locally</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.cacheMediaLocally}
                          onChange={(e) => onUpdateSettings({ vault: { cacheMediaLocally: e.target.checked } })}
                        />
                      </label>
                      <label className="nista-vault-pref-row">
                        <span>Keep Ghost Story history</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.keepStoryGhostHistory}
                          onChange={(e) => onUpdateSettings({ vault: { keepStoryGhostHistory: e.target.checked } })}
                        />
                      </label>
                      <label className="nista-vault-pref-row">
                        <span>Track own Story viewers & timestamps</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.trackOwnStoryViewers}
                          onChange={(e) => onUpdateSettings({ vault: { trackOwnStoryViewers: e.target.checked } })}
                        />
                      </label>
                      <label className="nista-vault-pref-row">
                        <span>Show inline timestamps in IG Story Viewers</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.showInlineViewerTimes}
                          onChange={(e) => onUpdateSettings({ vault: { showInlineViewerTimes: e.target.checked } })}
                        />
                      </label>
                      <label className="nista-vault-pref-row">
                        <span>Detect Story like → unlike changes</span>
                        <input
                          type="checkbox"
                          checked={settings.vault.trackLikeChanges}
                          onChange={(e) => onUpdateSettings({ vault: { trackLikeChanges: e.target.checked } })}
                        />
                      </label>
                      <div className="nista-vault-pref-row">
                        <span>Max local media cache (MB)</span>
                        <input
                          type="number"
                          className="nista-input"
                          style={{ width: 90 }}
                          min={20}
                          max={2000}
                          value={settings.vault.maxMediaCacheMb}
                          onChange={(e) =>
                            onUpdateSettings({
                              vault: { maxMediaCacheMb: Math.max(20, Number(e.target.value) || 250) },
                            })
                          }
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="nista-card" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <strong style={{ fontSize: 12.5 }}>Local Storage Inspector (IndexedDB v6)</strong>
                    <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                      {confirmClear === 'media' ? (
                        <>
                          <button
                            type="button"
                            className="nista-btn danger"
                            onClick={async () => {
                              await clearMediaBlobCache();
                              setConfirmClear(null);
                              await refresh();
                              onToast('Cleared cached media blobs.');
                            }}
                          >
                            Confirm Clear Cache
                          </button>
                          <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                            Cancel
                          </button>
                        </>
                      ) : confirmClear === 'autosave' ? (
                        <>
                          <button
                            type="button"
                            className="nista-btn danger"
                            onClick={async () => {
                              await safeSendBg({ type: 'NISTA_AUTOSAVE_CLEAR_HISTORY' });
                              setConfirmClear(null);
                              await refresh();
                              onToast('Reset auto-save check state & history.');
                            }}
                          >
                            Confirm Reset Auto-Save
                          </button>
                          <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                            Cancel
                          </button>
                        </>
                      ) : confirmClear === 'downloads' ? (
                        <>
                          <button
                            type="button"
                            className="nista-btn danger"
                            onClick={async () => {
                              await safeSendBg({ type: 'NISTA_CLEAR_DOWNLOAD_LOG' });
                              setConfirmClear(null);
                              window.dispatchEvent(new CustomEvent('nista:counts-changed'));
                              await refresh();
                              onToast('Cleared download log (files on disk untouched).');
                            }}
                          >
                            Confirm Clear Log
                          </button>
                          <button type="button" className="nista-btn" onClick={() => setConfirmClear(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="nista-btn"
                            onClick={() => setConfirmClear('media')}
                          >
                            Clear Media Cache
                          </button>
                          <button
                            type="button"
                            className="nista-btn"
                            onClick={() => setConfirmClear('autosave')}
                          >
                            Reset Auto-Save Log
                          </button>
                          <button
                            type="button"
                            className="nista-btn"
                            onClick={() => setConfirmClear('downloads')}
                          >
                            Clear Download Log
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {storageStats ? (
                    <div className="nista-vault-kpi-grid">
                      <div className="nista-stat-box">
                        <div className="nista-stat-k">DM Messages</div>
                        <div className="nista-stat-v">{storageStats.totalMessages}</div>
                        <div className="nista-muted">{storageStats.deletedMessages} unsent</div>
                      </div>
                      <div className="nista-stat-box">
                        <div className="nista-stat-k">Media Blobs</div>
                        <div className="nista-stat-v">{storageStats.mediaBlobCount}</div>
                        <div className="nista-muted">{formatBytes(storageStats.mediaBlobBytes)}</div>
                      </div>
                      <div className="nista-stat-box">
                        <div className="nista-stat-k">Scheduled</div>
                        <div className="nista-stat-v">{storageStats.scheduledStoriesCount + storageStats.scheduledDmsCount}</div>
                        <div className="nista-muted">{storageStats.scheduledStoriesCount} story · {storageStats.scheduledDmsCount} DM</div>
                      </div>
                      <div className="nista-stat-box">
                        <div className="nista-stat-k">Saved Records</div>
                        <div className="nista-stat-v">{storageStats.storyViewerCount + storageStats.storyHistoryCount + storageStats.pinnedCount}</div>
                        <div className="nista-muted">{storageStats.autoSavedCount} auto-saved</div>
                      </div>
                    </div>
                  ) : (
                    <div className="nista-muted">Loading storage stats...</div>
                  )}
                </div>

                <div className="nista-card" style={{ marginBottom: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <strong style={{ fontSize: 12.5 }}>Backup & Restore</strong>
                    <div className="nista-muted">Export everything to JSON or merge a saved backup file without losing current records.</div>
                  </div>
                  <div style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
                    <button type="button" className="nista-btn" onClick={() => fileInputRef.current?.click()}>
                      <Upload size={12} /> Import JSON
                    </button>
                    <button type="button" className="nista-btn primary" onClick={() => void handleExportAll()}>
                      <Download size={12} /> Export JSON
                    </button>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
