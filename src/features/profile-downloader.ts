import { formatShortDate, guessExtension, sanitizeFilename, sanitizeFolderName } from '../shared/format';
import type { BatchDownloadItem, BgMessage, DownloadSettings, MediaMeta } from '../shared/types';
import { isStoryAutoSaved, markStoryAutoSaved } from '../storage/db';

const IG_APP_ID = '936619743392459';
const AUTO_CHECK_COOLDOWN_MS = 30 * 60 * 1000;
const DEFAULT_MAX_FEED_ITEMS = 180;

export interface ProfileInfo {
  userId: string;
  username: string;
  fullName?: string;
  hdProfilePicUrl?: string;
  isPrivate: boolean;
  isVerified?: boolean;
  followedByViewer: boolean;
  mediaCount?: number;
  followerCount?: number;
  followingCount?: number;
  category?: string;
  joinedDate?: string;
  lastActiveNote?: string;
}

export interface ProgressUpdate {
  stage: string;
  collected: number;
}

export interface ProfileDownloadResult {
  ok: boolean;
  count: number;
  message: string;
}

interface RawMediaNode {
  id?: string | number;
  pk?: string | number;
  code?: string;
  taken_at?: number;
  media_type?: number;
  product_type?: string;
  has_audio?: boolean;
  music_metadata?: unknown;
  story_music_stickers?: unknown[];
  image_versions2?: { candidates?: Array<{ url?: string; width?: number; height?: number }> };
  video_versions?: Array<{ url?: string; width?: number; height?: number }>;
  carousel_media?: RawMediaNode[];
}

function getCsrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return m?.[1] ? decodeURIComponent(m[1]) : '';
}

function igHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    'x-ig-app-id': IG_APP_ID,
    'x-requested-with': 'XMLHttpRequest',
  };
  const csrf = getCsrfToken();
  if (csrf) h['x-csrftoken'] = csrf;
  return h;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
    const t = window.setTimeout(() => resolve(), ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(t);
        reject(new DOMException('Cancelled', 'AbortError'));
      },
      { once: true },
    );
  });
}

function pickBestImage(node?: RawMediaNode): string | undefined {
  const list = node?.image_versions2?.candidates;
  if (!Array.isArray(list) || !list.length) return undefined;
  let bestUrl: string | undefined;
  let bestScore = -1;
  for (const c of list) {
    if (!c?.url) continue;
    const score = (c.width || 0) * (c.height || 0);
    if (score > bestScore) {
      bestScore = score;
      bestUrl = c.url;
    }
  }
  return bestUrl;
}

function pickBestVideo(node?: RawMediaNode): string | undefined {
  const list = node?.video_versions;
  if (!Array.isArray(list) || !list.length) return undefined;
  let bestUrl: string | undefined;
  let bestScore = -1;
  for (const v of list) {
    if (!v?.url) continue;
    const score = (v.width || 0) * (v.height || 0) || 1;
    if (score > bestScore) {
      bestScore = score;
      bestUrl = v.url;
    }
  }
  return bestUrl;
}

function nodeId(node: RawMediaNode): string {
  return String(node.code || node.pk || node.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
}

function nodeDateTag(node: RawMediaNode): string {
  return node.taken_at ? formatShortDate(node.taken_at * 1000) : formatShortDate(Date.now());
}

function isMusicPhotoNode(node: RawMediaNode): boolean {
  return Boolean(
    (Array.isArray(node.story_music_stickers) && node.story_music_stickers.length > 0) ||
      node.music_metadata,
  );
}

async function igGetJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: igHeaders(),
    signal,
  });
  if (res.status === 429) {
    throw new Error('Instagram temporarily rate-limited requests (HTTP 429). Wait a few minutes and try again.');
  }
  if (!res.ok) {
    throw new Error(`Instagram returned HTTP ${res.status} for this request.`);
  }
  return (await res.json()) as T;
}

export async function resolveProfileInfo(
  username: string,
  signal?: AbortSignal,
): Promise<ProfileInfo> {
  const clean = username.replace(/^@/, '').trim();
  const data = await igGetJson<{
    data?: {
      user?: {
        id?: string;
        username?: string;
        full_name?: string;
        profile_pic_url_hd?: string;
        profile_pic_url?: string;
        is_private?: boolean;
        is_verified?: boolean;
        followed_by_viewer?: boolean;
        category_name?: string;
        edge_owner_to_timeline_media?: { count?: number };
        edge_followed_by?: { count?: number };
        edge_follow?: { count?: number };
      };
    };
  }>(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(clean)}`, signal);

  const u = data?.data?.user;
  if (!u?.id) {
    throw new Error(`Could not load profile info for @${clean}.`);
  }

  // Optional best-effort "Date Joined" lookup via Instagram's account info endpoint
  let joinedDate: string | undefined;
  try {
    const about = await igGetJson<{
      date_joined?: string;
      country?: string;
    }>(`https://www.instagram.com/api/v1/users/${encodeURIComponent(String(u.id))}/about/`, signal);
    if (about?.date_joined) joinedDate = about.date_joined;
  } catch {
    // Endpoint is optional / restricted on some accounts
  }

  return {
    userId: String(u.id),
    username: u.username || clean,
    fullName: u.full_name,
    hdProfilePicUrl: u.profile_pic_url_hd || u.profile_pic_url,
    isPrivate: Boolean(u.is_private),
    isVerified: Boolean(u.is_verified),
    followedByViewer: Boolean(u.followed_by_viewer),
    mediaCount: u.edge_owner_to_timeline_media?.count,
    followerCount: u.edge_followed_by?.count,
    followingCount: u.edge_follow?.count,
    category: u.category_name || undefined,
    joinedDate,
  };
}

export async function fetchProfileStories(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
): Promise<Array<BatchDownloadItem & { storyId: string }>> {
  const json = await igGetJson<{
    reels?: Record<string, { items?: RawMediaNode[] }>;
    reels_media?: Array<{ items?: RawMediaNode[] }>;
    reel?: { items?: RawMediaNode[] };
  }>(`https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`, signal);

  const nodes =
    json.reels?.[userId]?.items ||
    json.reels_media?.[0]?.items ||
    json.reel?.items ||
    [];

  const out: Array<BatchDownloadItem & { storyId: string }> = [];
  const safeUser = sanitizeFilename(username);

  for (const node of nodes) {
    const id = String(node.pk || node.id || '').split('_')[0] || nodeId(node);
    const dateTag = nodeDateTag(node);
    const imgUrl = pickBestImage(node);
    const vidUrl = pickBestVideo(node);
    const musicPhoto = isMusicPhotoNode(node);

    if (preferPhotoForMusicStories && musicPhoto && imgUrl) {
      out.push({
        storyId: id,
        url: imgUrl,
        kind: 'image',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    } else if (vidUrl) {
      out.push({
        storyId: id,
        url: vidUrl,
        kind: 'video',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.mp4`,
      });
    } else if (imgUrl) {
      out.push({
        storyId: id,
        url: imgUrl,
        kind: 'image',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    }
  }
  return out;
}

export async function fetchProfileHighlights(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  onProgress?: (p: ProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<BatchDownloadItem[]> {
  onProgress?.({ stage: 'Loading highlights list…', collected: 0 });
  const tray = await igGetJson<{
    tray?: Array<{ id?: string; title?: string }>;
  }>(`https://www.instagram.com/api/v1/highlights/${encodeURIComponent(userId)}/highlights_tray/`, signal);

  const highlights = tray.tray || [];
  if (!highlights.length) return [];

  const titleById = new Map<string, string>();
  const ids: string[] = [];
  for (const h of highlights) {
    if (!h.id) continue;
    ids.push(h.id);
    titleById.set(h.id, sanitizeFolderName(h.title || 'Highlight') || 'Highlight');
  }

  const out: BatchDownloadItem[] = [];
  const safeUser = sanitizeFilename(username);
  const chunkSize = 5;

  for (let i = 0; i < ids.length; i += chunkSize) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const slice = ids.slice(i, i + chunkSize);
    const q = slice.map((id) => `reel_ids=${encodeURIComponent(id)}`).join('&');
    const reelsJson = await igGetJson<{
      reels?: Record<string, { id?: string; title?: string; items?: RawMediaNode[] }>;
    }>(`https://www.instagram.com/api/v1/feed/reels_media/?${q}`, signal);

    const reelsMap = reelsJson.reels || {};
    for (const hid of slice) {
      const reel = reelsMap[hid];
      const items = reel?.items || [];
      const hTitle = sanitizeFolderName(reel?.title || titleById.get(hid) || 'Highlight') || 'Highlight';
      for (const node of items) {
        const id = String(node.pk || node.id || '').split('_')[0] || nodeId(node);
        const dateTag = nodeDateTag(node);
        const imgUrl = pickBestImage(node);
        const vidUrl = pickBestVideo(node);
        const musicPhoto = isMusicPhotoNode(node);

        if (preferPhotoForMusicStories && musicPhoto && imgUrl) {
          out.push({
            url: imgUrl,
            kind: 'image',
            subfolder: `Highlights/${hTitle}`,
            filename: `${safeUser}_${dateTag}_${id}.${guessExtension(imgUrl, 'image')}`,
          });
        } else if (vidUrl) {
          out.push({
            url: vidUrl,
            kind: 'video',
            subfolder: `Highlights/${hTitle}`,
            filename: `${safeUser}_${dateTag}_${id}.mp4`,
          });
        } else if (imgUrl) {
          out.push({
            url: imgUrl,
            kind: 'image',
            subfolder: `Highlights/${hTitle}`,
            filename: `${safeUser}_${dateTag}_${id}.${guessExtension(imgUrl, 'image')}`,
          });
        }
      }
    }
    onProgress?.({ stage: `Fetched highlights (${Math.min(i + chunkSize, ids.length)}/${ids.length})…`, collected: out.length });
    if (i + chunkSize < ids.length) {
      await sleep(480, signal);
    }
  }
  return out;
}

export async function fetchProfileFeedItems(
  userId: string,
  username: string,
  filter: 'photos' | 'reels' | 'all',
  onProgress?: (p: ProgressUpdate) => void,
  signal?: AbortSignal,
  maxItems = DEFAULT_MAX_FEED_ITEMS,
): Promise<BatchDownloadItem[]> {
  const out: BatchDownloadItem[] = [];
  const safeUser = sanitizeFilename(username);
  let nextMaxId: string | undefined;
  let hasMore = true;
  let page = 0;

  while (hasMore && out.length < maxItems && page < 15) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    page += 1;

    if (filter === 'reels') {
      const body = new URLSearchParams({
        target_user_id: userId,
        page_size: '24',
        include_feed_video: 'true',
      });
      if (nextMaxId) body.set('max_id', nextMaxId);

      const res = await fetch('https://www.instagram.com/api/v1/clips/user/', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...igHeaders(),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal,
      });
      if (res.status === 429) {
        throw new Error('Instagram rate-limited Reels requests (HTTP 429). Try again shortly.');
      }
      if (!res.ok) throw new Error(`Instagram returned HTTP ${res.status} loading Reels.`);
      const json = (await res.json()) as {
        items?: Array<{ media?: RawMediaNode }>;
        paging_info?: { max_id?: string; more_available?: boolean };
      };

      for (const entry of json.items || []) {
        const node = entry.media;
        if (!node) continue;
        const vidUrl = pickBestVideo(node);
        if (!vidUrl) continue;
        out.push({
          url: vidUrl,
          kind: 'video',
          subfolder: 'Reels',
          filename: `${safeUser}_${nodeDateTag(node)}_${nodeId(node)}.mp4`,
        });
        if (out.length >= maxItems) break;
      }

      hasMore = Boolean(json.paging_info?.more_available && json.paging_info?.max_id);
      nextMaxId = json.paging_info?.max_id;
    } else {
      const qs = new URLSearchParams({ count: '24' });
      if (nextMaxId) qs.set('max_id', nextMaxId);
      const json = await igGetJson<{
        items?: RawMediaNode[];
        more_available?: boolean;
        next_max_id?: string;
      }>(`https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/?${qs.toString()}`, signal);

      for (const node of json.items || []) {
        const id = nodeId(node);
        const dateTag = nodeDateTag(node);
        const subItems = Array.isArray(node.carousel_media) && node.carousel_media.length > 0
          ? node.carousel_media
          : [node];

        subItems.forEach((sub, idx) => {
          if (out.length >= maxItems) return;
          const suffix = subItems.length > 1 ? `_${idx + 1}` : '';
          const vidUrl = pickBestVideo(sub);
          const imgUrl = pickBestImage(sub);

          if (vidUrl && filter === 'all') {
            out.push({
              url: vidUrl,
              kind: 'video',
              subfolder: node.product_type === 'clips' ? 'Reels' : 'Videos',
              filename: `${safeUser}_${dateTag}_${id}${suffix}.mp4`,
            });
          } else if (imgUrl && (!vidUrl || filter === 'photos')) {
            out.push({
              url: imgUrl,
              kind: 'image',
              subfolder: 'Photos',
              filename: `${safeUser}_${dateTag}_${id}${suffix}.${guessExtension(imgUrl, 'image')}`,
            });
          }
        });
      }

      hasMore = Boolean(json.more_available && json.next_max_id);
      nextMaxId = json.next_max_id;
    }

    onProgress?.({
      stage: filter === 'reels' ? 'Fetching Reels…' : filter === 'photos' ? 'Fetching photos…' : 'Fetching posts…',
      collected: out.length,
    });

    if (hasMore && out.length < maxItems) {
      await sleep(650, signal);
    }
  }

  return out;
}

export async function runProfileDownload(
  info: ProfileInfo,
  action: 'avatar' | 'stories' | 'highlights' | 'photos' | 'reels' | 'everything_zip',
  downloadSettings: DownloadSettings,
  onProgress?: (p: ProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<ProfileDownloadResult> {
  const safeUser = sanitizeFilename(info.username);

  if (action === 'avatar') {
    if (!info.hdProfilePicUrl) {
      return { ok: false, count: 0, message: 'No profile picture URL available.' };
    }
    const res = (await chrome.runtime.sendMessage({
      type: 'NISTA_DOWNLOAD_SINGLE',
      payload: {
        url: info.hdProfilePicUrl,
        filename: `${safeUser}_avatar.${guessExtension(info.hdProfilePicUrl, 'image')}`,
        category: safeUser,
        reason: 'Profile Picture',
        mediaType: 'image',
        username: info.username,
      },
    } satisfies BgMessage)) as { ok: boolean; error?: string };
    window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    return res?.ok
      ? { ok: true, count: 1, message: `Saved HD avatar for @${info.username}.` }
      : { ok: false, count: 0, message: res?.error || 'Avatar download failed.' };
  }

  if (info.isPrivate && !info.followedByViewer) {
    return { ok: false, count: 0, message: `@${info.username} is private — follow this account first.` };
  }

  const preferPhoto = downloadSettings.preferPhotoForMusicStories;
  let items: BatchDownloadItem[] = [];
  let asZip = false;
  let zipName: string | undefined;

  if (action === 'stories') {
    onProgress?.({ stage: 'Fetching active stories…', collected: 0 });
    const stories = await fetchProfileStories(info.userId, info.username, preferPhoto, signal);
    items = stories.map(({ storyId: _s, ...rest }) => rest);
    if (!items.length) return { ok: false, count: 0, message: `No active stories found for @${info.username}.` };
    if (downloadSettings.bundleCarouselAsZip && items.length > 1) {
      asZip = true;
      zipName = `${safeUser}_stories_${formatShortDate(Date.now())}.zip`;
    }
  } else if (action === 'highlights') {
    items = await fetchProfileHighlights(info.userId, info.username, preferPhoto, onProgress, signal);
    if (!items.length) return { ok: false, count: 0, message: `No highlights found for @${info.username}.` };
    if (downloadSettings.bundleCarouselAsZip && items.length > 1) {
      asZip = true;
      zipName = `${safeUser}_highlights_${formatShortDate(Date.now())}.zip`;
    }
  } else if (action === 'photos') {
    items = await fetchProfileFeedItems(info.userId, info.username, 'photos', onProgress, signal);
    if (!items.length) return { ok: false, count: 0, message: `No photos found for @${info.username}.` };
    if (downloadSettings.bundleCarouselAsZip && items.length > 1) {
      asZip = true;
      zipName = `${safeUser}_photos_${formatShortDate(Date.now())}.zip`;
    }
  } else if (action === 'reels') {
    items = await fetchProfileFeedItems(info.userId, info.username, 'reels', onProgress, signal);
    if (!items.length) return { ok: false, count: 0, message: `No Reels found for @${info.username}.` };
    if (downloadSettings.bundleCarouselAsZip && items.length > 1) {
      asZip = true;
      zipName = `${safeUser}_reels_${formatShortDate(Date.now())}.zip`;
    }
  } else {
    asZip = true;
    zipName = `${safeUser}_archive_${formatShortDate(Date.now())}.zip`;
    if (info.hdProfilePicUrl) {
      items.push({
        url: info.hdProfilePicUrl,
        kind: 'image',
        subfolder: 'Avatar',
        filename: `${safeUser}_avatar.${guessExtension(info.hdProfilePicUrl, 'image')}`,
      });
    }
    onProgress?.({ stage: 'Fetching active stories…', collected: items.length });
    const stories = await fetchProfileStories(info.userId, info.username, preferPhoto, signal).catch(() => []);
    items.push(...stories.map(({ storyId: _s, ...rest }) => rest));
    await sleep(450, signal);

    const highlights = await fetchProfileHighlights(info.userId, info.username, preferPhoto, onProgress, signal).catch(() => []);
    items.push(...highlights);
    await sleep(450, signal);

    const feed = await fetchProfileFeedItems(info.userId, info.username, 'all', onProgress, signal, 140).catch(() => []);
    items.push(...feed);

    if (!items.length) return { ok: false, count: 0, message: `No downloadable media found for @${info.username}.` };
  }

  onProgress?.({ stage: asZip ? `Zipping ${items.length} files…` : `Saving ${items.length} files…`, collected: items.length });
  const batchRes = (await chrome.runtime.sendMessage({
    type: 'NISTA_DOWNLOAD_BATCH',
    items,
    category: safeUser,
    reason: `Profile ${action}`,
    username: info.username,
    asZip,
    zipName,
  } satisfies BgMessage)) as { ok: boolean; count?: number; error?: string };

  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  if (!batchRes?.ok) {
    return { ok: false, count: 0, message: batchRes?.error || 'Download failed.' };
  }
  const saved = batchRes.count ?? items.length;
  return {
    ok: true,
    count: saved,
    message: asZip
      ? `Saved ${saved} items inside Nista/${safeUser}/${zipName}`
      : `Saved ${saved} items to Nista/${safeUser}/`,
  };
}

export async function maybeAutoSavePassiveStory(
  meta: MediaMeta,
  settings: DownloadSettings,
): Promise<boolean> {
  if (!settings.autoSaveStories || !meta.isStory || !meta.username) return false;
  const user = meta.username.toLowerCase();
  if (!settings.autoSaveStoryUsers.includes(user)) return false;
  if (await isStoryAutoSaved(meta.key)) return false;

  const preferPhoto = settings.preferPhotoForMusicStories && meta.hasAudio;
  const url = preferPhoto ? meta.imageUrl || meta.videoUrl : meta.videoUrl || meta.imageUrl;
  if (!url) return false;
  const mediaType: 'image' | 'video' = url === meta.videoUrl ? 'video' : 'image';
  const dateTag = meta.takenAt ? formatShortDate(meta.takenAt) : formatShortDate(Date.now());
  const safeUser = sanitizeFilename(user);

  const res = (await chrome.runtime.sendMessage({
    type: 'NISTA_DOWNLOAD_SINGLE',
    payload: {
      url,
      filename: `${safeUser}_${dateTag}_story_${meta.key}.${guessExtension(url, mediaType)}`,
      category: `AutoStories/${safeUser}`,
      reason: 'Auto-saved story',
      mediaType,
      username: user,
    },
  } satisfies BgMessage)) as { ok: boolean };

  if (res?.ok) {
    await markStoryAutoSaved({ storyId: meta.key, username: user, mediaType, savedAt: Date.now() });
    window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    return true;
  }
  return false;
}

export async function checkAutoSaveStoriesForUsers(
  settings: DownloadSettings,
  options?: { force?: boolean; onUpdateLastChecked?: (nextMap: Record<string, number>) => void },
): Promise<{ saved: number; checked: number }> {
  if (!settings.autoSaveStories || !settings.autoSaveStoryUsers.length) {
    return { saved: 0, checked: 0 };
  }

  const now = Date.now();
  const nextChecked = { ...(settings.autoSaveLastChecked || {}) };
  let saved = 0;
  let checked = 0;

  for (const rawUser of settings.autoSaveStoryUsers) {
    const user = rawUser.toLowerCase().trim();
    if (!user) continue;
    const last = nextChecked[user] || 0;
    if (!options?.force && now - last < AUTO_CHECK_COOLDOWN_MS) continue;

    checked += 1;
    nextChecked[user] = now;
    try {
      const info = await resolveProfileInfo(user);
      if (info.isPrivate && !info.followedByViewer) continue;
      const stories = await fetchProfileStories(info.userId, info.username, settings.preferPhotoForMusicStories);
      for (const s of stories) {
        if (await isStoryAutoSaved(s.storyId)) continue;
        const res = (await chrome.runtime.sendMessage({
          type: 'NISTA_DOWNLOAD_SINGLE',
          payload: {
            url: s.url,
            filename: s.filename,
            category: `AutoStories/${sanitizeFilename(info.username)}`,
            reason: 'Auto-saved story',
            mediaType: s.kind === 'video' ? 'video' : 'image',
            username: info.username,
          },
        } satisfies BgMessage)) as { ok: boolean };
        if (res?.ok) {
          await markStoryAutoSaved({
            storyId: s.storyId,
            username: info.username,
            mediaType: s.kind === 'video' ? 'video' : 'image',
            savedAt: Date.now(),
          });
          saved += 1;
        }
      }
      await sleep(1100);
    } catch {
      // skip failing account quietly during background auto-check
    }
  }

  if (checked > 0) {
    options?.onUpdateLastChecked?.(nextChecked);
    if (saved > 0) window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  }
  return { saved, checked };
}
