import type {
  ContactNote,
  DownloadLogEntry,
  PinnedItem,
  QuickReplyTemplate,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from './types.ts';

export interface DeletedThreadSummary {
  threadId: string;
  senderLabel: string;
  count: number;
  mediaCount: number;
  latestAt: number;
  preview: string;
}

export interface StoryGroupSummary {
  storyId: string;
  count: number;
  likes: number;
  unlikes: number;
  latestAt: number;
  firstAt: number;
}

export interface RepeatViewerSummary {
  viewerId: string;
  username: string;
  fullName?: string;
  avatarUrl?: string;
  storiesSeen: number;
  likesGiven: number;
  unlikesGiven: number;
  latestAt: number;
}

export interface VaultStorageStats {
  totalMessages: number;
  deletedMessages: number;
  mediaBlobCount: number;
  mediaBlobBytes: number;
  storyHistoryCount: number;
  storyViewerCount: number;
  pinnedCount: number;
  downloadLogCount: number;
  autoSavedCount: number;
  scheduledStoriesCount: number;
  scheduledDmsCount: number;
  quickRepliesCount: number;
  contactNotesCount: number;
}

export interface VaultBackupPayload {
  exportedAt?: string;
  messages?: VaultMessage[];
  storyHistory?: StoryHistoryEntry[];
  storyViewers?: StoryViewerRecord[];
  downloadLog?: DownloadLogEntry[];
  pinnedItems?: PinnedItem[];
  quickReplies?: QuickReplyTemplate[];
  contactNotes?: ContactNote[];
}

export function groupDeletedByThread(messages: VaultMessage[]): DeletedThreadSummary[] {
  const map = new Map<string, DeletedThreadSummary>();
  for (const m of messages) {
    const tid = m.threadId || 'unknown';
    const ts = m.deletedAt || m.timestamp || 0;
    const isMedia = m.type !== 'text' && m.type !== 'link' && m.type !== 'unknown';
    const existing = map.get(tid);
    const sender = m.senderUsername ? `@${m.senderUsername}` : `Chat #${tid.slice(-6)}`;
    const preview =
      (m.text || '').trim().slice(0, 72) ||
      (isMedia ? `[${m.type.toUpperCase()} attachment]` : '[unsent message]');
    if (!existing) {
      map.set(tid, {
        threadId: tid,
        senderLabel: sender,
        count: 1,
        mediaCount: isMedia ? 1 : 0,
        latestAt: ts,
        preview,
      });
    } else {
      existing.count += 1;
      if (isMedia) existing.mediaCount += 1;
      if (m.senderUsername && existing.senderLabel.startsWith('Chat #')) {
        existing.senderLabel = `@${m.senderUsername}`;
      }
      if (ts >= existing.latestAt) {
        existing.latestAt = ts;
        existing.preview = preview;
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.latestAt - a.latestAt);
}

export function computeViewerInsights(
  viewers: StoryViewerRecord[],
  trackLikeChanges = true,
): {
  storyGroups: StoryGroupSummary[];
  repeatViewers: RepeatViewerSummary[];
  likedCount: number;
  unlikedCount: number;
  earliestAt: number;
} {
  const storyMap = new Map<string, StoryGroupSummary>();
  const userMap = new Map<string, RepeatViewerSummary & { storyIds: Set<string> }>();
  let likedCount = 0;
  let unlikedCount = 0;
  let earliestAt = 0;

  for (const v of viewers) {
    if (v.liked) likedCount += 1;
    const isUnliked = Boolean(trackLikeChanges && !v.liked && v.unlikedAt);
    if (isUnliked) unlikedCount += 1;
    if (v.firstDetectedAt && (!earliestAt || v.firstDetectedAt < earliestAt)) {
      earliestAt = v.firstDetectedAt;
    }

    const sg = storyMap.get(v.storyId) || {
      storyId: v.storyId,
      count: 0,
      likes: 0,
      unlikes: 0,
      latestAt: 0,
      firstAt: v.firstDetectedAt || 0,
    };
    sg.count += 1;
    if (v.liked) sg.likes += 1;
    if (isUnliked) sg.unlikes += 1;
    if ((v.firstDetectedAt || 0) > sg.latestAt) sg.latestAt = v.firstDetectedAt || 0;
    if (!sg.firstAt || (v.firstDetectedAt || 0) < sg.firstAt) sg.firstAt = v.firstDetectedAt || 0;
    storyMap.set(v.storyId, sg);

    const uk = v.viewerId || v.username.toLowerCase();
    const u = userMap.get(uk) || {
      viewerId: v.viewerId,
      username: v.username,
      fullName: v.fullName,
      avatarUrl: v.avatarUrl,
      storiesSeen: 0,
      likesGiven: 0,
      unlikesGiven: 0,
      latestAt: 0,
      storyIds: new Set<string>(),
    };
    if (!u.storyIds.has(v.storyId)) {
      u.storyIds.add(v.storyId);
      u.storiesSeen += 1;
    }
    if (v.liked) u.likesGiven += 1;
    if (isUnliked) u.unlikesGiven += 1;
    if ((v.firstDetectedAt || 0) > u.latestAt) u.latestAt = v.firstDetectedAt || 0;
    if (!u.avatarUrl && v.avatarUrl) u.avatarUrl = v.avatarUrl;
    if (!u.fullName && v.fullName) u.fullName = v.fullName;
    userMap.set(uk, u);
  }

  const storyGroups = Array.from(storyMap.values()).sort((a, b) => b.latestAt - a.latestAt);
  const repeatViewers = Array.from(userMap.values())
    .map(({ storyIds: _s, ...rest }) => rest)
    .sort((a, b) => b.storiesSeen - a.storiesSeen || b.likesGiven - a.likesGiven || b.latestAt - a.latestAt);

  return { storyGroups, repeatViewers, likedCount, unlikedCount, earliestAt };
}

function escapeCsvCell(value: unknown): string {
  const s = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function toCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]!);
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return lines.join('\r\n');
}

export function validateVaultBackup(raw: unknown): {
  ok: boolean;
  data?: VaultBackupPayload;
  counts?: {
    messages: number;
    storyHistory: number;
    storyViewers: number;
    pinnedItems: number;
    quickReplies: number;
    contactNotes: number;
  };
  error?: string;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const arr = <T>(key: string): T[] => (Array.isArray(obj[key]) ? (obj[key] as T[]) : []);
  const messages = arr<VaultMessage>('messages').filter(
    (m) => m && typeof m.messageId === 'string' && typeof m.threadId === 'string',
  );
  const storyHistory = arr<StoryHistoryEntry>('storyHistory').filter(
    (s) => s && typeof s.id === 'string' && typeof s.username === 'string',
  );
  const storyViewers = arr<StoryViewerRecord>('storyViewers').filter(
    (v) => v && typeof v.key === 'string' && typeof v.storyId === 'string',
  );
  const pinnedItems = arr<PinnedItem>('pinnedItems').filter(
    (p) => p && typeof p.key === 'string' && typeof p.postUrl === 'string',
  );
  const quickReplies = arr<QuickReplyTemplate>('quickReplies').filter(
    (q) => q && typeof q.id === 'string' && typeof q.text === 'string',
  );
  const contactNotes = arr<ContactNote>('contactNotes').filter(
    (n) => n && typeof n.username === 'string' && typeof n.note === 'string',
  );
  const downloadLog = arr<DownloadLogEntry>('downloadLog').filter(
    (d) => d && typeof d.id === 'string' && typeof d.filename === 'string',
  );

  const total =
    messages.length +
    storyHistory.length +
    storyViewers.length +
    pinnedItems.length +
    quickReplies.length +
    contactNotes.length +
    downloadLog.length;
  if (total === 0) {
    return { ok: false, error: 'No valid Nista Vault records found in this JSON file.' };
  }

  return {
    ok: true,
    data: {
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
      messages,
      storyHistory,
      storyViewers,
      downloadLog,
      pinnedItems,
      quickReplies,
      contactNotes,
    },
    counts: {
      messages: messages.length,
      storyHistory: storyHistory.length,
      storyViewers: storyViewers.length,
      pinnedItems: pinnedItems.length,
      quickReplies: quickReplies.length,
      contactNotes: contactNotes.length,
    },
  };
}

export function isTodayEpoch(epochMs?: number, nowMs = Date.now()): boolean {
  if (!epochMs) return false;
  const a = new Date(epochMs);
  const b = new Date(nowMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
