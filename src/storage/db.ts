import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { VaultBackupPayload, VaultStorageStats } from '../shared/vault-utils';
import type {
  AutoSavedStoryRecord,
  ContactNote,
  DownloadLogEntry,
  MediaMeta,
  PinnedItem,
  QuickReplyTemplate,
  ScheduledDmRecord,
  ScheduledStoryRecord,
  StoryHistoryEntry,
  StoryViewerRecord,
  VaultMessage,
} from '../shared/types';

interface MediaBlobRecord {
  key: string;
  mime: string;
  size: number;
  blob: Blob;
  savedAt: number;
}

interface CryptoKeyRecord {
  id: string;
  key: CryptoKey;
}

interface NistaDbSchema extends DBSchema {
  messages: {
    key: string;
    value: VaultMessage;
    indexes: {
      'by-thread': string;
      'by-deleted': number;
      'by-timestamp': number;
    };
  };
  media_blobs: {
    key: string;
    value: MediaBlobRecord;
    indexes: { 'by-savedAt': number };
  };
  story_history: {
    key: string;
    value: StoryHistoryEntry;
    indexes: { 'by-viewedAt': number };
  };
  story_viewers: {
    key: string;
    value: StoryViewerRecord;
    indexes: { 'by-storyId': string; 'by-firstDetectedAt': number };
  };
  media_meta: {
    key: string;
    value: MediaMeta;
    indexes: { 'by-updatedAt': number; 'by-username': string };
  };
  download_log: {
    key: string;
    value: DownloadLogEntry;
    indexes: { 'by-at': number };
  };
  quick_replies: {
    key: string;
    value: QuickReplyTemplate;
  };
  contact_notes: {
    key: string;
    value: ContactNote;
  };
  crypto_keys: {
    key: string;
    value: CryptoKeyRecord;
  };
  pinned_items: {
    key: string;
    value: PinnedItem;
    indexes: { 'by-pinnedAt': number };
  };
  auto_saved_stories: {
    key: string;
    value: AutoSavedStoryRecord;
    indexes: { 'by-username': string; 'by-savedAt': number };
  };
  scheduled_stories: {
    key: string;
    value: ScheduledStoryRecord;
    indexes: { 'by-scheduledAt': number };
  };
  scheduled_dms: {
    key: string;
    value: ScheduledDmRecord;
    indexes: { 'by-scheduledAt': number; 'by-thread': string };
  };
}

let dbPromise: Promise<IDBPDatabase<NistaDbSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<NistaDbSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<NistaDbSchema>('nista_vault', 6, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'messageId' });
          msgStore.createIndex('by-thread', 'threadId');
          msgStore.createIndex('by-deleted', 'deletedAt');
          msgStore.createIndex('by-timestamp', 'timestamp');

          const blobStore = db.createObjectStore('media_blobs', { keyPath: 'key' });
          blobStore.createIndex('by-savedAt', 'savedAt');

          const storyStore = db.createObjectStore('story_history', { keyPath: 'id' });
          storyStore.createIndex('by-viewedAt', 'viewedAt');

          const metaStore = db.createObjectStore('media_meta', { keyPath: 'key' });
          metaStore.createIndex('by-updatedAt', 'updatedAt');
          metaStore.createIndex('by-username', 'username');

          const dlStore = db.createObjectStore('download_log', { keyPath: 'id' });
          dlStore.createIndex('by-at', 'at');

          db.createObjectStore('quick_replies', { keyPath: 'id' });
          db.createObjectStore('contact_notes', { keyPath: 'username' });
          db.createObjectStore('crypto_keys', { keyPath: 'id' });
        }
        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains('story_viewers')) {
            const viewerStore = db.createObjectStore('story_viewers', { keyPath: 'key' });
            viewerStore.createIndex('by-storyId', 'storyId');
            viewerStore.createIndex('by-firstDetectedAt', 'firstDetectedAt');
          }
        }
        if (oldVersion < 3) {
          if (!db.objectStoreNames.contains('pinned_items')) {
            const pinnedStore = db.createObjectStore('pinned_items', { keyPath: 'key' });
            pinnedStore.createIndex('by-pinnedAt', 'pinnedAt');
          }
        }
        if (oldVersion < 4) {
          if (!db.objectStoreNames.contains('auto_saved_stories')) {
            const autoStore = db.createObjectStore('auto_saved_stories', { keyPath: 'storyId' });
            autoStore.createIndex('by-username', 'username');
            autoStore.createIndex('by-savedAt', 'savedAt');
          }
        }
        if (oldVersion < 5) {
          if (!db.objectStoreNames.contains('scheduled_stories')) {
            const schedStore = db.createObjectStore('scheduled_stories', { keyPath: 'id' });
            schedStore.createIndex('by-scheduledAt', 'scheduledAt');
          }
        }
        if (oldVersion < 6) {
          if (!db.objectStoreNames.contains('scheduled_dms')) {
            const dmSchedStore = db.createObjectStore('scheduled_dms', { keyPath: 'id' });
            dmSchedStore.createIndex('by-scheduledAt', 'scheduledAt');
            dmSchedStore.createIndex('by-thread', 'threadId');
          }
        }
      },
      blocking(_currentVersion, _blockedVersion, event) {
        const target = event?.target as IDBDatabase | null;
        try {
          target?.close();
        } catch {
          // ignore close errors
        }
        const current = dbPromise;
        dbPromise = null;
        void current?.then((d) => d.close()).catch(() => {});
      },
      terminated() {
        dbPromise = null;
      },
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export async function upsertVaultMessages(messages: VaultMessage[]): Promise<void> {
  if (!messages.length) return;
  const db = await getDb();
  const tx = db.transaction('messages', 'readwrite');
  for (const msg of messages) {
    const existing = await tx.store.get(msg.messageId);
    if (existing) {
      await tx.store.put({
        ...existing,
        ...msg,
        senderUsername: msg.senderUsername || existing.senderUsername,
        ownerUserId: msg.ownerUserId || existing.ownerUserId,
        text: msg.text || existing.text,
        mediaUrl: msg.mediaUrl || existing.mediaUrl,
        mediaBlobKey: existing.mediaBlobKey || msg.mediaBlobKey,
        deletedAt: existing.deletedAt ?? msg.deletedAt,
      });
    } else {
      await tx.store.put(msg);
    }
  }
  await tx.done;
}

export async function markMessagesDeleted(
  threadId: string,
  messageIds: string[],
  deletedAt = Date.now(),
): Promise<VaultMessage[]> {
  if (!messageIds.length) return [];
  const db = await getDb();
  const tx = db.transaction('messages', 'readwrite');
  const updated: VaultMessage[] = [];
  for (const id of messageIds) {
    const existing = await tx.store.get(id);
    if (existing) {
      const next: VaultMessage = {
        ...existing,
        threadId: existing.threadId || threadId,
        deletedAt: existing.deletedAt ?? deletedAt,
      };
      await tx.store.put(next);
      updated.push(next);
    }
  }
  await tx.done;
  return updated;
}

export async function getDeletedMessages(limit = 200): Promise<VaultMessage[]> {
  const db = await getDb();
  const all = await db.getAll('messages');
  return all
    .filter((m) => typeof m.deletedAt === 'number' && m.deletedAt > 0)
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
    .slice(0, limit);
}

export async function getThreadMessages(threadId: string): Promise<VaultMessage[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('messages', 'by-thread', threadId);
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getVaultCounts(): Promise<{ total: number; deleted: number }> {
  const db = await getDb();
  const all = await db.getAll('messages');
  let deleted = 0;
  for (const m of all) {
    if (m.deletedAt) deleted += 1;
  }
  return { total: all.length, deleted };
}

export async function clearVaultMessages(): Promise<void> {
  const db = await getDb();
  await db.clear('messages');
  await db.clear('media_blobs');
}

export async function hasMediaBlob(key: string): Promise<boolean> {
  const db = await getDb();
  const existing = await db.getKey('media_blobs', key);
  return existing !== undefined;
}

export async function getMediaBlob(key: string): Promise<Blob | undefined> {
  const db = await getDb();
  const rec = await db.get('media_blobs', key);
  return rec?.blob;
}

export async function saveMediaBlobWithCap(
  key: string,
  blob: Blob,
  maxMb = 250,
): Promise<void> {
  const db = await getDb();
  const maxBytes = Math.max(10, maxMb) * 1024 * 1024;
  if (blob.size > maxBytes * 0.25) return;

  await db.put('media_blobs', {
    key,
    mime: blob.type || 'application/octet-stream',
    size: blob.size,
    blob,
    savedAt: Date.now(),
  });

  const all = await db.getAllFromIndex('media_blobs', 'by-savedAt');
  let totalSize = all.reduce((sum, item) => sum + item.size, 0);
  if (totalSize <= maxBytes) return;

  const tx = db.transaction('media_blobs', 'readwrite');
  for (const item of all) {
    if (totalSize <= maxBytes) break;
    await tx.store.delete(item.key);
    totalSize -= item.size;
  }
  await tx.done;
}

export async function addStoryHistory(entry: StoryHistoryEntry): Promise<void> {
  const db = await getDb();
  await db.put('story_history', entry);
  const all = await db.getAllFromIndex('story_history', 'by-viewedAt');
  if (all.length > 500) {
    const tx = db.transaction('story_history', 'readwrite');
    for (const old of all.slice(0, all.length - 500)) {
      await tx.store.delete(old.id);
    }
    await tx.done;
  }
}

export async function getStoryHistory(limit = 150): Promise<StoryHistoryEntry[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('story_history', 'by-viewedAt');
  return all.reverse().slice(0, limit);
}

export async function clearStoryHistory(): Promise<void> {
  const db = await getDb();
  await db.clear('story_history');
}

export async function upsertStoryViewers(
  storyId: string,
  viewers: Omit<StoryViewerRecord, 'key' | 'firstDetectedAt' | 'lastDetectedAt'>[],
): Promise<{ added: number; unliked: number }> {
  if (!viewers.length) return { added: 0, unliked: 0 };
  const cleanStoryId = (storyId || '').trim().split('_')[0] || (storyId || '').trim();
  const db = await getDb();
  const tx = db.transaction('story_viewers', 'readwrite');
  const now = Date.now();
  let newlyAdded = 0;
  let unlikedCount = 0;

  for (const v of viewers) {
    const key = `${cleanStoryId}_${v.viewerId}`;
    const existing = await tx.store.get(key);
    if (existing) {
      const wasLiked = existing.liked;
      const isExplicit = v.likedExplicit !== false;
      const isLikedNow = isExplicit ? Boolean(v.liked) : wasLiked;
      let likedAt = existing.likedAt;
      let unlikedAt = existing.unlikedAt;

      if (isExplicit) {
        if (!wasLiked && isLikedNow) {
          likedAt = now;
          unlikedAt = undefined;
        } else if (wasLiked && !isLikedNow) {
          unlikedAt = now;
          unlikedCount += 1;
        }
      }

      await tx.store.put({
        ...existing,
        storyId: cleanStoryId,
        username: v.username || existing.username,
        fullName: v.fullName || existing.fullName,
        avatarUrl: v.avatarUrl || existing.avatarUrl,
        ownerUserId: v.ownerUserId || existing.ownerUserId,
        liked: isLikedNow,
        likedAt,
        unlikedAt,
        lastDetectedAt: now,
        viewOrder: v.viewOrder ?? existing.viewOrder,
      });
    } else {
      newlyAdded += 1;
      await tx.store.put({
        key,
        storyId: cleanStoryId,
        viewerId: v.viewerId,
        username: v.username,
        fullName: v.fullName,
        avatarUrl: v.avatarUrl,
        ownerUserId: v.ownerUserId,
        liked: Boolean(v.liked),
        likedAt: v.liked ? now : undefined,
        firstDetectedAt: now,
        lastDetectedAt: now,
        viewOrder: v.viewOrder,
      });
    }
  }
  await tx.done;
  return { added: newlyAdded, unliked: unlikedCount };
}

export async function getAllStoryViewers(limit = 300): Promise<StoryViewerRecord[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('story_viewers', 'by-firstDetectedAt');
  return all.reverse().slice(0, limit);
}

export async function clearStoryViewers(): Promise<void> {
  const db = await getDb();
  await db.clear('story_viewers');
}

export async function upsertMediaMetaBatch(items: MediaMeta[]): Promise<void> {
  if (!items.length) return;
  const db = await getDb();
  const tx = db.transaction('media_meta', 'readwrite');
  for (const item of items) {
    const prev = await tx.store.get(item.key);
    await tx.store.put({
      ...prev,
      ...item,
      carouselItems:
        item.carouselItems.length > 0 ? item.carouselItems : prev?.carouselItems ?? [],
      hdProfilePicUrl: item.hdProfilePicUrl || prev?.hdProfilePicUrl,
      imageUrl: item.imageUrl || prev?.imageUrl,
      videoUrl: item.videoUrl || prev?.videoUrl,
      audioUrl: item.audioUrl || prev?.audioUrl,
      takenAt: item.takenAt || prev?.takenAt,
      caption: item.caption || prev?.caption,
      username: item.username || prev?.username,
      userId: item.userId || prev?.userId,
      isStory: item.isStory || prev?.isStory,
      isReel: item.isReel || prev?.isReel,
      isCarousel: item.isCarousel || prev?.isCarousel,
      hasAudio: item.hasAudio || prev?.hasAudio,
    });
  }
  await tx.done;
}

export async function getMediaMeta(key: string): Promise<MediaMeta | undefined> {
  const db = await getDb();
  return db.get('media_meta', key);
}

export async function getProfilePicByUsername(username: string): Promise<string | undefined> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('media_meta', 'by-username', username.toLowerCase());
  const hit = rows
    .filter((r) => Boolean(r.hdProfilePicUrl))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return hit?.hdProfilePicUrl;
}

export async function getLatestMediaMetaForUser(
  username: string,
  opts?: { storyOnly?: boolean },
): Promise<MediaMeta | undefined> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('media_meta', 'by-username', username.toLowerCase());
  // Never fall back to profile Reels/Posts when storyOnly is requested!
  const pool = opts?.storyOnly ? rows.filter((r) => Boolean(r.isStory)) : rows;
  return pool
    .filter((r) => Boolean(r.videoUrl || r.imageUrl || r.userId))
    .sort((a, b) => {
      const aHasVid = a.videoUrl ? 1 : 0;
      const bHasVid = b.videoUrl ? 1 : 0;
      if (aHasVid !== bHasVid && opts?.storyOnly) return bHasVid - aHasVid;
      return b.updatedAt - a.updatedAt;
    })[0];
}

export async function logDownload(entry: DownloadLogEntry): Promise<void> {
  const db = await getDb();
  await db.put('download_log', entry);
}

export async function getDownloadLog(limit = 200): Promise<DownloadLogEntry[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('download_log', 'by-at');
  return all.reverse().slice(0, limit);
}

export async function clearDownloadLog(): Promise<void> {
  const db = await getDb();
  await db.clear('download_log');
}

export async function deleteDownloadLogByIds(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await getDb();
  const tx = db.transaction('download_log', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function getDownloadCount(): Promise<number> {
  const db = await getDb();
  return db.count('download_log');
}

export async function upsertPinnedItem(item: PinnedItem): Promise<void> {
  const db = await getDb();
  await db.put('pinned_items', item);
}

export async function removePinnedItem(key: string): Promise<void> {
  const db = await getDb();
  await db.delete('pinned_items', key);
}

export async function getPinnedItems(limit = 200): Promise<PinnedItem[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('pinned_items', 'by-pinnedAt');
  return all.reverse().slice(0, limit);
}

export async function isItemPinned(key: string): Promise<boolean> {
  const db = await getDb();
  const item = await db.get('pinned_items', key);
  return Boolean(item);
}

export async function clearPinnedItems(): Promise<void> {
  const db = await getDb();
  await db.clear('pinned_items');
}

export async function getPinnedCount(): Promise<number> {
  const db = await getDb();
  return db.count('pinned_items');
}

function normalizeStoryId(storyId: string): string {
  const trimmed = (storyId || '').trim();
  return trimmed.split('_')[0] || trimmed;
}

export async function isStoryAutoSaved(storyId: string): Promise<boolean> {
  const db = await getDb();
  const normalized = normalizeStoryId(storyId);
  if (normalized && (await db.get('auto_saved_stories', normalized))) {
    return true;
  }
  if (storyId && storyId !== normalized) {
    return Boolean(await db.get('auto_saved_stories', storyId));
  }
  return false;
}

export async function markStoryAutoSaved(record: AutoSavedStoryRecord): Promise<void> {
  const db = await getDb();
  await db.put('auto_saved_stories', {
    ...record,
    storyId: normalizeStoryId(record.storyId),
    username: record.username.toLowerCase(),
  });
}

export async function getAutoSavedStoriesCount(): Promise<number> {
  const db = await getDb();
  return db.count('auto_saved_stories');
}

export async function getAutoSavedStories(limit = 300): Promise<AutoSavedStoryRecord[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('auto_saved_stories', 'by-savedAt');
  return rows.reverse().slice(0, limit);
}

export async function clearAutoSavedStories(): Promise<void> {
  const db = await getDb();
  await db.clear('auto_saved_stories');
}

export async function saveScheduledStory(record: ScheduledStoryRecord): Promise<void> {
  const db = await getDb();
  await db.put('scheduled_stories', record);
}

export async function getScheduledStory(id: string): Promise<ScheduledStoryRecord | undefined> {
  const db = await getDb();
  return db.get('scheduled_stories', id);
}

export async function listScheduledStories(): Promise<ScheduledStoryRecord[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('scheduled_stories', 'by-scheduledAt');
  return rows.sort((a, b) => a.scheduledAt - b.scheduledAt);
}

export async function deleteScheduledStory(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('scheduled_stories', id);
}

export async function saveScheduledDm(record: ScheduledDmRecord): Promise<void> {
  const db = await getDb();
  await db.put('scheduled_dms', record);
}

export async function getScheduledDm(id: string): Promise<ScheduledDmRecord | undefined> {
  const db = await getDb();
  return db.get('scheduled_dms', id);
}

export async function listScheduledDms(threadId?: string): Promise<ScheduledDmRecord[]> {
  const db = await getDb();
  const rows = threadId
    ? await db.getAllFromIndex('scheduled_dms', 'by-thread', threadId)
    : await db.getAllFromIndex('scheduled_dms', 'by-scheduledAt');
  return rows.sort((a, b) => a.scheduledAt - b.scheduledAt);
}

export async function deleteScheduledDm(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('scheduled_dms', id);
}

export async function getQuickReplies(): Promise<QuickReplyTemplate[]> {
  const db = await getDb();
  const rows = await db.getAll('quick_replies');
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveQuickReply(tpl: QuickReplyTemplate): Promise<void> {
  const db = await getDb();
  await db.put('quick_replies', tpl);
}

export async function deleteQuickReply(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('quick_replies', id);
}

export async function getContactNotes(): Promise<ContactNote[]> {
  const db = await getDb();
  const rows = await db.getAll('contact_notes');
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveContactNote(note: ContactNote): Promise<void> {
  const db = await getDb();
  await db.put('contact_notes', { ...note, username: note.username.toLowerCase() });
}

export async function deleteContactNote(username: string): Promise<void> {
  const db = await getDb();
  await db.delete('contact_notes', username.toLowerCase());
}

export async function exportAllVaultData(): Promise<Record<string, unknown>> {
  const db = await getDb();
  return {
    exportedAt: new Date().toISOString(),
    messages: await db.getAll('messages'),
    storyHistory: await db.getAll('story_history'),
    storyViewers: await db.getAll('story_viewers'),
    downloadLog: await db.getAll('download_log'),
    pinnedItems: await db.getAll('pinned_items'),
    quickReplies: await db.getAll('quick_replies'),
    contactNotes: await db.getAll('contact_notes'),
  };
}

export async function deleteMessagesByIds(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await getDb();
  const tx = db.transaction(['messages', 'media_blobs'], 'readwrite');
  for (const id of ids) {
    const existing = await tx.objectStore('messages').get(id);
    await tx.objectStore('messages').delete(id);
    await tx.objectStore('media_blobs').delete(id);
    if (existing?.mediaBlobKey && existing.mediaBlobKey !== id) {
      await tx.objectStore('media_blobs').delete(existing.mediaBlobKey);
    }
  }
  await tx.done;
}

export async function deleteStoryViewersByKeys(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const db = await getDb();
  const tx = db.transaction('story_viewers', 'readwrite');
  for (const k of keys) await tx.store.delete(k);
  await tx.done;
}

export async function deleteStoryHistoryByIds(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await getDb();
  const tx = db.transaction('story_history', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function clearMediaBlobCache(): Promise<void> {
  const db = await getDb();
  await db.clear('media_blobs');
}

export async function getVaultStorageStats(): Promise<VaultStorageStats> {
  const db = await getDb();
  const [
    messages,
    blobs,
    storyHistoryCount,
    storyViewerCount,
    pinnedCount,
    downloadLogCount,
    autoSavedCount,
    scheduledStoriesCount,
    scheduledDmsCount,
    quickRepliesCount,
    contactNotesCount,
  ] = await Promise.all([
    db.getAll('messages'),
    db.getAll('media_blobs'),
    db.count('story_history'),
    db.count('story_viewers'),
    db.count('pinned_items'),
    db.count('download_log'),
    db.count('auto_saved_stories'),
    db.count('scheduled_stories'),
    db.count('scheduled_dms'),
    db.count('quick_replies'),
    db.count('contact_notes'),
  ]);
  const deletedMessages = messages.filter((m) => typeof m.deletedAt === 'number' && m.deletedAt > 0).length;
  const mediaBlobBytes = blobs.reduce((sum, b) => sum + (b.size || 0), 0);
  return {
    totalMessages: messages.length,
    deletedMessages,
    mediaBlobCount: blobs.length,
    mediaBlobBytes,
    storyHistoryCount,
    storyViewerCount,
    pinnedCount,
    downloadLogCount,
    autoSavedCount,
    scheduledStoriesCount,
    scheduledDmsCount,
    quickRepliesCount,
    contactNotesCount,
  };
}

export async function importVaultData(payload: VaultBackupPayload): Promise<number> {
  const db = await getDb();
  let imported = 0;
  if (payload.messages?.length) {
    const tx = db.transaction('messages', 'readwrite');
    for (const m of payload.messages) {
      await tx.store.put(m);
      imported += 1;
    }
    await tx.done;
  }
  if (payload.storyHistory?.length) {
    const tx = db.transaction('story_history', 'readwrite');
    for (const s of payload.storyHistory) {
      await tx.store.put(s);
      imported += 1;
    }
    await tx.done;
  }
  if (payload.storyViewers?.length) {
    const tx = db.transaction('story_viewers', 'readwrite');
    for (const v of payload.storyViewers) {
      await tx.store.put(v);
      imported += 1;
    }
    await tx.done;
  }
  if (payload.pinnedItems?.length) {
    const tx = db.transaction('pinned_items', 'readwrite');
    for (const p of payload.pinnedItems) {
      await tx.store.put(p);
      imported += 1;
    }
    await tx.done;
  }
  if (payload.quickReplies?.length) {
    const tx = db.transaction('quick_replies', 'readwrite');
    for (const q of payload.quickReplies) {
      await tx.store.put(q);
      imported += 1;
    }
    await tx.done;
  }
  if (payload.contactNotes?.length) {
    const tx = db.transaction('contact_notes', 'readwrite');
    for (const n of payload.contactNotes) {
      await tx.store.put({ ...n, username: n.username.toLowerCase() });
      imported += 1;
    }
    await tx.done;
  }
  return imported;
}
