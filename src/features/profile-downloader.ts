import {
  formatShortDate,
  guessExtension,
  pickBestSrcset,
  sanitizeFilename,
  sanitizeFolderName,
} from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type { BatchDownloadItem, BgMessage, DownloadSettings, MediaMeta } from '../shared/types';
import { isStoryAutoSaved, markStoryAutoSaved } from '../storage/db';

const IG_APP_ID = '936619743392459';
const IG_ASBD_ID = '129477';
const AUTO_CHECK_COOLDOWN_MS = 30 * 60 * 1000;
const DEFAULT_MAX_FEED_ITEMS = 180;

export interface ProfileInfo {
  userId: string;
  username: string;
  fullName?: string;
  hdProfilePicUrl?: string;
  isPrivate: boolean;
  isVerified?: boolean;
  isBusiness?: boolean;
  followedByViewer: boolean;
  mediaCount?: number;
  followerCount?: number;
  followingCount?: number;
  category?: string;
  biography?: string;
  externalUrl?: string;
  joinedDate?: string;
  country?: string;
  formerUsernames?: number;
  lastActiveNote?: string;
  source?: string;
}

export interface HighlightSummary {
  id: string;
  title: string;
  coverUrl?: string;
  mediaCount?: number;
}

export interface SelectableMediaItem extends BatchDownloadItem {
  id: string;
  thumbUrl?: string;
  takenAt?: number;
  label?: string;
  isCarousel?: boolean;
  slideCount?: number;
  slides?: BatchDownloadItem[];
}

export interface StoryItemPreview extends BatchDownloadItem {
  storyId: string;
  thumbUrl?: string;
  takenAt?: number;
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
    accept: '*/*',
    'x-ig-app-id': IG_APP_ID,
    'x-asbd-id': IG_ASBD_ID,
    'x-requested-with': 'XMLHttpRequest',
  };
  try {
    const claim = sessionStorage.getItem('www-claim-v2');
    if (claim) h['x-ig-www-claim'] = claim;
  } catch {
    // ignore
  }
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

function parseAbbreviatedCount(raw?: string): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/,/g, '').trim().toUpperCase();
  const m = cleaned.match(/^([\d.]+)([KMB]?)$/);
  if (!m?.[1]) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const mul = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(n * mul);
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
  const ct = res.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('json')) {
    throw new Error('Instagram returned a non-JSON response (login or challenge may be required).');
  }
  return (await res.json()) as T;
}

function extractUserIdFromText(text: string, username: string): string | undefined {
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`"username"\\s*:\\s*"${escaped}"[\\s\\S]{0,400}?"(?:id|pk)"\\s*:\\s*"?(\\d{5,})"?`, 'i'),
    new RegExp(`"(?:id|pk)"\\s*:\\s*"?(\\d{5,})"?[\\s\\S]{0,400}?"username"\\s*:\\s*"${escaped}"`, 'i'),
    /"profilePage_(\d{5,})"/,
    /"props":\{"id":"(\d{5,})"/,
    /"target_id":"(\d{5,})"/,
    /"profile_id":"(\d{5,})"/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  return undefined;
}

export function readDomProfileSnapshot(username: string): Partial<ProfileInfo> {
  const clean = username.replace(/^@/, '').trim().toLowerCase();
  const isCurrentProfilePage = location.pathname.toLowerCase().replace(/\/+$/, '') === `/${clean}`;
  if (!isCurrentProfilePage) return {};

  const out: Partial<ProfileInfo> = { username: clean };
  const header = document.querySelector('main header, div[role="main"] header, header');
  if (header) {
    const img = header.querySelector('img[alt*="profile picture" i], img') as HTMLImageElement | null;
    if (img) out.hdProfilePicUrl = pickBestSrcset(img.getAttribute('srcset'), img.currentSrc || img.src);

    const text = header.textContent || '';
    const postMatch = text.match(/([\d.,]+[KMB]?)\s+posts?/i);
    const folMatch = text.match(/([\d.,]+[KMB]?)\s+followers?/i);
    const flgMatch = text.match(/([\d.,]+[KMB]?)\s+following/i);
    if (postMatch?.[1]) out.mediaCount = parseAbbreviatedCount(postMatch[1]);
    if (folMatch?.[1]) out.followerCount = parseAbbreviatedCount(folMatch[1]);
    if (flgMatch?.[1]) out.followingCount = parseAbbreviatedCount(flgMatch[1]);

    if (header.querySelector('svg[aria-label="Verified"]')) out.isVerified = true;

    const extLink = header.querySelector('a[href^="https://l.instagram.com"], a[rel*="nofollow"][target="_blank"]') as HTMLAnchorElement | null;
    if (extLink?.textContent?.trim()) out.externalUrl = extLink.textContent.trim();
  }

  // Scan page inline JSON scripts for profile user_id
  const scripts = Array.from(document.querySelectorAll('script[type="application/json"], script'));
  for (const sc of scripts) {
    const content = sc.textContent || '';
    if (content.length < 40 || content.length > 2_000_000) continue;
    if (!content.toLowerCase().includes(clean) && !content.includes('profilePage_') && !content.includes('profile_id')) {
      continue;
    }
    const uid = extractUserIdFromText(content, clean);
    if (uid) {
      out.userId = uid;
      break;
    }
  }

  return out;
}

interface RawUserInfoResp {
  user?: {
    pk?: string | number;
    id?: string | number;
    username?: string;
    full_name?: string;
    biography?: string;
    external_url?: string;
    profile_pic_url?: string;
    profile_pic_url_hd?: string;
    hd_profile_pic_url_info?: { url?: string; width?: number; height?: number };
    hd_profile_pic_versions?: Array<{ url?: string; width?: number; height?: number }>;
    is_private?: boolean;
    is_verified?: boolean;
    is_business?: boolean;
    category?: string;
    category_name?: string;
    media_count?: number;
    follower_count?: number;
    following_count?: number;
    friendship_status?: { following?: boolean };
  };
}

async function fetchUserInfoById(userId: string, signal?: AbortSignal): Promise<Partial<ProfileInfo>> {
  const json = await igGetJson<RawUserInfoResp>(
    `https://www.instagram.com/api/v1/users/${encodeURIComponent(userId)}/info/`,
    signal,
  );
  const u = json.user;
  if (!u) return {};
  let bestPfp: string | undefined;
  let bestScore = -1;
  for (const v of u.hd_profile_pic_versions || []) {
    if (!v?.url) continue;
    const score = (v.width || 0) * (v.height || 0);
    if (score > bestScore) {
      bestScore = score;
      bestPfp = v.url;
    }
  }
  if (u.hd_profile_pic_url_info?.url) {
    const score = (u.hd_profile_pic_url_info.width || 0) * (u.hd_profile_pic_url_info.height || 0) || 1;
    if (score > bestScore) {
      bestScore = score;
      bestPfp = u.hd_profile_pic_url_info.url;
    }
  }
  const hdProfilePicUrl = bestPfp || u.profile_pic_url_hd || u.profile_pic_url;
  return {
    userId: String(u.pk || u.id || userId),
    username: u.username,
    fullName: u.full_name,
    biography: u.biography || undefined,
    externalUrl: u.external_url || undefined,
    hdProfilePicUrl,
    isPrivate: Boolean(u.is_private),
    isVerified: Boolean(u.is_verified),
    isBusiness: Boolean(u.is_business),
    category: u.category || u.category_name || undefined,
    mediaCount: u.media_count,
    followerCount: u.follower_count,
    followingCount: u.following_count,
    followedByViewer: Boolean(u.friendship_status?.following),
  };
}

async function fetchAboutInfo(
  userId: string,
  signal?: AbortSignal,
): Promise<{ joinedDate?: string; country?: string; formerUsernames?: number }> {
  // Primary: /api/v1/users/{id}/about/
  try {
    const about = await igGetJson<{
      date_joined?: string;
      country?: string;
      former_usernames?: number;
    }>(`https://www.instagram.com/api/v1/users/${encodeURIComponent(userId)}/about/`, signal);
    if (about?.date_joined || about?.country || typeof about?.former_usernames === 'number') {
      return {
        joinedDate: about.date_joined,
        country: about.country,
        formerUsernames: about.former_usernames,
      };
    }
  } catch {
    // Try secondary endpoint below
  }

  // Fallback: /api/v1/users/{id}/account_info/ (sometimes exposes date_joined)
  try {
    const info = await igGetJson<{
      date_joined?: string;
      country?: string;
    }>(`https://www.instagram.com/api/v1/users/${encodeURIComponent(userId)}/account_info/`, signal);
    if (info?.date_joined || info?.country) {
      return { joinedDate: info.date_joined, country: info.country };
    }
  } catch {
    // Not exposed for this account
  }
  return {};
}

async function resolveUserIdFallback(
  clean: string,
  signal?: AbortSignal,
): Promise<Partial<ProfileInfo> | null> {
  // Fallback A: /api/v1/users/search/
  try {
    const s = await igGetJson<{
      users?: Array<{
        pk?: string | number;
        id?: string | number;
        username?: string;
        full_name?: string;
        profile_pic_url?: string;
        is_private?: boolean;
        is_verified?: boolean;
      }>;
    }>(`https://www.instagram.com/api/v1/users/search/?q=${encodeURIComponent(clean)}`, signal);
    const match = s.users?.find((u) => u.username?.toLowerCase() === clean.toLowerCase());
    if (match && (match.pk || match.id)) {
      return {
        userId: String(match.pk || match.id),
        username: match.username || clean,
        fullName: match.full_name,
        hdProfilePicUrl: match.profile_pic_url,
        isPrivate: Boolean(match.is_private),
        isVerified: Boolean(match.is_verified),
        source: 'search',
      };
    }
  } catch {
    // continue
  }

  // Fallback B: /api/v1/web/search/topsearch/
  try {
    const s = await igGetJson<{
      users?: Array<{
        user?: {
          pk?: string | number;
          id?: string | number;
          username?: string;
          full_name?: string;
          profile_pic_url?: string;
          is_private?: boolean;
          is_verified?: boolean;
        };
      }>;
    }>(
      `https://www.instagram.com/api/v1/web/search/topsearch/?context=blended&query=${encodeURIComponent(clean)}`,
      signal,
    );
    const match = s.users
      ?.map((e) => e.user)
      .find((u) => u?.username?.toLowerCase() === clean.toLowerCase());
    if (match && (match.pk || match.id)) {
      return {
        userId: String(match.pk || match.id),
        username: match.username || clean,
        fullName: match.full_name,
        hdProfilePicUrl: match.profile_pic_url,
        isPrivate: Boolean(match.is_private),
        isVerified: Boolean(match.is_verified),
        source: 'topsearch',
      };
    }
  } catch {
    // continue
  }

  // Fallback C: live DOM + inline script tags
  const domSnap = readDomProfileSnapshot(clean);
  if (domSnap.userId) {
    return { ...domSnap, source: 'dom' };
  }

  // Fallback D: fetch profile HTML and parse embedded user_id
  try {
    const htmlRes = await fetch(`https://www.instagram.com/${encodeURIComponent(clean)}/`, {
      credentials: 'include',
      signal,
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const uid = extractUserIdFromText(html, clean);
      if (uid) {
        return { ...domSnap, userId: uid, username: clean, source: 'html' };
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function resolveProfileInfo(
  username: string,
  signal?: AbortSignal,
): Promise<ProfileInfo> {
  const clean = username.replace(/^@/, '').trim();
  const domSnap = readDomProfileSnapshot(clean);
  let base: Partial<ProfileInfo> | null = null;

  // 1. Primary: web_profile_info (works on older/some sessions, sometimes 404s on newer IG Web)
  try {
    const data = await igGetJson<{
      data?: {
        user?: {
          id?: string;
          username?: string;
          full_name?: string;
          biography?: string;
          external_url?: string;
          profile_pic_url_hd?: string;
          profile_pic_url?: string;
          is_private?: boolean;
          is_verified?: boolean;
          is_business_account?: boolean;
          followed_by_viewer?: boolean;
          category_name?: string;
          edge_owner_to_timeline_media?: { count?: number };
          edge_followed_by?: { count?: number };
          edge_follow?: { count?: number };
        };
      };
    }>(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(clean)}`, signal);

    const u = data?.data?.user;
    if (u?.id) {
      base = {
        userId: String(u.id),
        username: u.username || clean,
        fullName: u.full_name,
        biography: u.biography || undefined,
        externalUrl: u.external_url || undefined,
        hdProfilePicUrl: u.profile_pic_url_hd || u.profile_pic_url,
        isPrivate: Boolean(u.is_private),
        isVerified: Boolean(u.is_verified),
        isBusiness: Boolean(u.is_business_account),
        followedByViewer: Boolean(u.followed_by_viewer),
        mediaCount: u.edge_owner_to_timeline_media?.count,
        followerCount: u.edge_followed_by?.count,
        followingCount: u.edge_follow?.count,
        category: u.category_name || undefined,
        source: 'web_profile_info',
      };
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    // Gracefully fall through to search / DOM / HTML strategies
  }

  // 2. Fallback resolution if web_profile_info returned 404 or empty
  if (!base?.userId) {
    base = await resolveUserIdFallback(clean, signal);
  }

  // 3. Enrich with /users/{id}/info/ whenever we have a userId
  if (base?.userId) {
    const resolvedId = base.userId;
    try {
      const detailed = await fetchUserInfoById(resolvedId, signal);
      base = {
        ...domSnap,
        ...base,
        ...Object.fromEntries(Object.entries(detailed).filter(([, v]) => v !== undefined)),
      };
    } catch {
      base = { ...domSnap, ...base };
    }

    const about = await fetchAboutInfo(resolvedId, signal);
    return {
      userId: base.userId || resolvedId,
      username: base.username || clean,
      fullName: base.fullName,
      hdProfilePicUrl: base.hdProfilePicUrl,
      isPrivate: Boolean(base.isPrivate),
      isVerified: base.isVerified,
      isBusiness: base.isBusiness,
      followedByViewer: Boolean(base.followedByViewer),
      mediaCount: base.mediaCount,
      followerCount: base.followerCount,
      followingCount: base.followingCount,
      category: base.category,
      biography: base.biography,
      externalUrl: base.externalUrl,
      joinedDate: about.joinedDate,
      country: about.country,
      formerUsernames: about.formerUsernames,
      source: base.source,
    };
  }

  // Last resort: return DOM snapshot so profile stats & HD avatar still work cleanly
  if (domSnap.hdProfilePicUrl || typeof domSnap.mediaCount === 'number') {
    return {
      userId: '',
      username: clean,
      hdProfilePicUrl: domSnap.hdProfilePicUrl,
      isPrivate: false,
      isVerified: domSnap.isVerified,
      followedByViewer: true,
      mediaCount: domSnap.mediaCount,
      followerCount: domSnap.followerCount,
      followingCount: domSnap.followingCount,
      externalUrl: domSnap.externalUrl,
      source: 'dom_only',
    };
  }

  throw new Error(`Could not resolve profile ID for @${clean}. Try scrolling the page once and reopening.`);
}

export async function listActiveStoriesMeta(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
): Promise<StoryItemPreview[]> {
  if (!userId) return [];
  let nodes: RawMediaNode[] = [];
  // Primary: /feed/user/{userId}/story/ (avoids HTTP 500 on deprecated GET /reels_media/)
  try {
    const storyJson = await igGetJson<{ reel?: { items?: RawMediaNode[] } }>(
      `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/story/`,
      signal,
    );
    nodes = storyJson.reel?.items || [];
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }
  if (!nodes.length) {
    const json = await igGetJson<{
      reels?: Record<string, { items?: RawMediaNode[] }>;
      reels_media?: Array<{ items?: RawMediaNode[] }>;
      reel?: { items?: RawMediaNode[] };
    }>(`https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`, signal);

    nodes =
      json.reels?.[userId]?.items ||
      json.reels_media?.[0]?.items ||
      json.reel?.items ||
      [];
  }

  const out: StoryItemPreview[] = [];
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
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'image',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    } else if (vidUrl) {
      out.push({
        storyId: id,
        url: vidUrl,
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'video',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.mp4`,
      });
    } else if (imgUrl) {
      out.push({
        storyId: id,
        url: imgUrl,
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'image',
        subfolder: 'Stories',
        filename: `${safeUser}_${dateTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    }
  }
  return out;
}

export async function fetchProfileStories(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
): Promise<Array<BatchDownloadItem & { storyId: string }>> {
  return listActiveStoriesMeta(userId, username, preferPhotoForMusicStories, signal);
}

export async function listHighlightsMeta(
  userId: string,
  signal?: AbortSignal,
  username?: string,
): Promise<HighlightSummary[]> {
  if (userId) {
    try {
      const tray = await igGetJson<{
        tray?: Array<{
          id?: string;
          title?: string;
          media_count?: number;
          cover_media?: { cropped_image_version?: { url?: string } };
        }>;
      }>(`https://www.instagram.com/api/v1/highlights/${encodeURIComponent(userId)}/highlights_tray/`, signal);

      const apiList = (tray.tray || [])
        .filter((h) => Boolean(h.id))
        .map((h) => ({
          id: String(h.id),
          title: h.title || 'Highlight',
          coverUrl: h.cover_media?.cropped_image_version?.url,
          mediaCount: h.media_count,
        }));
      if (apiList.length > 0) return apiList;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      // Newer IG Web sessions return HTTP 404 on highlights_tray — fall back to DOM & HTML!
    }
  }

  // Fallback 1: Scrape live highlight circles rendered on the current profile page
  const domHighlights: HighlightSummary[] = [];
  const seenIds = new Set<string>();
  const anchors = Array.from(document.querySelectorAll('a[href*="/stories/highlights/"]'));
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/\/stories\/highlights\/(\d+)/i);
    if (!m?.[1]) continue;
    const hid = `highlight:${m[1]}`;
    if (seenIds.has(hid)) continue;
    seenIds.add(hid);
    const img = a.querySelector('img') as HTMLImageElement | null;
    const coverUrl = img ? pickBestSrcset(img.getAttribute('srcset'), img.currentSrc || img.src) : undefined;
    const label = (a.textContent || img?.alt || 'Highlight').trim().replace(/\s+/g, ' ').slice(0, 40) || 'Highlight';
    domHighlights.push({ id: hid, title: label, coverUrl });
  }
  if (domHighlights.length > 0) return domHighlights;

  // Fallback 2: Scan inline <script type="application/json"> for highlight IDs
  const cleanUser = (username || '').replace(/^@/, '').trim().toLowerCase();
  const scripts = Array.from(document.querySelectorAll('script[type="application/json"]'));
  for (const sc of scripts) {
    const txt = sc.textContent || '';
    if (!txt.includes('highlight:') && !txt.includes('highlights_tray')) continue;
    const matches = txt.matchAll(/"id"\s*:\s*"(highlight:\d+)"[\s\S]{0,240}?"title"\s*:\s*"([^"]*)"/g);
    for (const mm of matches) {
      if (!mm[1] || seenIds.has(mm[1])) continue;
      seenIds.add(mm[1]);
      domHighlights.push({ id: mm[1], title: mm[2] || 'Highlight' });
    }
    if (domHighlights.length > 0) return domHighlights;
  }

  // Fallback 3: If we have a username, fetch profile HTML once to grab highlight IDs
  if (cleanUser) {
    try {
      const r = await fetch(`https://www.instagram.com/${encodeURIComponent(cleanUser)}/`, {
        credentials: 'include',
        signal,
      });
      if (r.ok) {
        const html = await r.text();
        const matches = html.matchAll(/"id"\s*:\s*"(highlight:\d+)"[\s\S]{0,240}?"title"\s*:\s*"([^"]*)"/g);
        for (const mm of matches) {
          if (!mm[1] || seenIds.has(mm[1])) continue;
          seenIds.add(mm[1]);
          domHighlights.push({ id: mm[1], title: mm[2] || 'Highlight' });
        }
        if (domHighlights.length > 0) return domHighlights;
      }
    } catch {
      // ignore
    }
  }

  return [];
}

export async function listProfileFeedPreviews(
  userId: string,
  username: string,
  filter: 'photos' | 'reels',
  signal?: AbortSignal,
  maxItems = 60,
): Promise<SelectableMediaItem[]> {
  const safeUser = sanitizeFilename(username);
  const items: SelectableMediaItem[] = [];

  if (userId) {
    try {
      if (filter === 'reels') {
        const body = new URLSearchParams({
          target_user_id: userId,
          page_size: String(Math.min(50, maxItems)),
          include_feed_video: 'true',
        });
        const res = await fetch('https://www.instagram.com/api/v1/clips/user/', {
          method: 'POST',
          credentials: 'include',
          headers: { ...igHeaders(), 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          signal,
        });
        if (res.ok) {
          const json = (await res.json()) as { items?: Array<{ media?: RawMediaNode }> };
          for (const entry of json.items || []) {
            const node = entry.media;
            if (!node) continue;
            const code = nodeId(node);
            const dateTag = nodeDateTag(node);
            const vidUrl = pickBestVideo(node);
            const thumbUrl = pickBestImage(node);
            if (!vidUrl) continue;
            const slide: BatchDownloadItem = {
              url: vidUrl,
              kind: 'video',
              subfolder: 'Reels',
              filename: `${safeUser}_${dateTag}_${code}.mp4`,
            };
            items.push({
              ...slide,
              id: code,
              thumbUrl,
              takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
              label: code,
              isCarousel: false,
              slideCount: 1,
              slides: [slide],
            });
            if (items.length >= maxItems) break;
          }
          if (items.length > 0) return items;
        }
      } else {
        let json: { items?: RawMediaNode[] };
        const qs = new URLSearchParams({ count: String(Math.min(50, maxItems)) });
        try {
          json = await igGetJson(
            `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/?${qs.toString()}`,
            signal,
          );
        } catch {
          json = await igGetJson(
            `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(username)}/username/?${qs.toString()}`,
            signal,
          );
        }
        for (const node of json.items || []) {
          const code = nodeId(node);
          const dateTag = nodeDateTag(node);
          const rawSlides =
            Array.isArray(node.carousel_media) && node.carousel_media.length > 0
              ? node.carousel_media
              : [node];
          const isCarousel = rawSlides.length > 1;
          const slides: BatchDownloadItem[] = [];
          rawSlides.forEach((sub, idx) => {
            const pad = isCarousel ? `_${String(idx + 1).padStart(2, '0')}` : '';
            const vUrl = pickBestVideo(sub);
            const iUrl = pickBestImage(sub);
            if (vUrl) {
              slides.push({
                url: vUrl,
                kind: 'video',
                subfolder: isCarousel ? `Posts/${dateTag}_${code}` : node.product_type === 'clips' ? 'Reels' : 'Videos',
                filename: `${safeUser}_${dateTag}_${code}${pad}.mp4`,
              });
            } else if (iUrl) {
              slides.push({
                url: iUrl,
                kind: 'image',
                subfolder: isCarousel ? `Posts/${dateTag}_${code}` : 'Photos',
                filename: `${safeUser}_${dateTag}_${code}${pad}.${guessExtension(iUrl, 'image')}`,
              });
            }
          });
          if (!slides.length) continue;
          const coverUrl = pickBestImage(rawSlides[0]) || pickBestImage(node);
          items.push({
            ...slides[0]!,
            id: code,
            thumbUrl: coverUrl,
            takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
            label: code,
            isCarousel,
            slideCount: slides.length,
            slides,
          });
          if (items.length >= maxItems) break;
        }
        if (items.length > 0) return items;
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      // Fall back to visible DOM profile grid below!
    }
  }

  // Fallback: scrape visible profile grid links (/p/ and /reel/) on the live page (detecting carousels!)
  const selector =
    filter === 'reels'
      ? 'main a[href*="/reel/"], div[role="main"] a[href*="/reel/"]'
      : 'main a[href*="/p/"], main a[href*="/reel/"], div[role="main"] a[href*="/p/"]';
  const anchors = Array.from(document.querySelectorAll(selector));
  const seen = new Set<string>();
  for (const a of anchors) {
    const href = a.getAttribute('href') || '';
    const codeMatch = href.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/i);
    const code = codeMatch?.[1];
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const img = a.querySelector('img') as HTMLImageElement | null;
    const imgUrl = img ? pickBestSrcset(img.getAttribute('srcset'), img.currentSrc || img.src) : undefined;
    const isReel = /\/reels?\//i.test(href);
    const isCarousel = Boolean(a.querySelector('svg[aria-label*="Carousel" i], svg[aria-label*="Sidecar" i]'));
    if (filter === 'reels' && !isReel) continue;
    const permalink = `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${code}/`;
    const item: SelectableMediaItem = {
      id: code,
      url: isCarousel || isReel ? permalink : imgUrl || permalink,
      thumbUrl: imgUrl,
      kind: isReel ? 'video' : 'image',
      subfolder: isReel ? 'Reels' : 'Photos',
      filename: `${safeUser}_${formatShortDate(Date.now())}_${code}.${isReel ? 'mp4' : guessExtension(imgUrl || '', 'image')}`,
      label: code,
      isCarousel,
      slideCount: isCarousel ? undefined : 1,
      slides: [
        {
          url: isCarousel || isReel ? permalink : imgUrl || permalink,
          kind: isReel ? 'video' : 'image',
          subfolder: isReel ? 'Reels' : 'Photos',
          filename: `${safeUser}_${formatShortDate(Date.now())}_${code}.${isReel ? 'mp4' : guessExtension(imgUrl || '', 'image')}`,
        },
      ],
    };
    items.push(item);
    if (items.length >= maxItems) break;
  }
  return items;
}

export async function downloadSelectedBatch(
  items: BatchDownloadItem[],
  username: string,
  label: string,
  asZip: boolean,
  onProgress?: (p: ProgressUpdate) => void,
): Promise<ProfileDownloadResult> {
  if (!items.length) return { ok: false, count: 0, message: 'No items selected.' };
  const safeUser = sanitizeFilename(username);
  // Expand any /p/{code}/ or /reel/{code}/ permalink items into ALL carousel_media slides at max resolution!
  const resolvedItems: BatchDownloadItem[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i]!;
    if (/instagram\.com\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/i.test(it.url)) {
      const m = it.url.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/i);
      const code = m?.[1];
      if (code) {
        onProgress?.({
          stage: `Expanding post ${i + 1}/${items.length}…`,
          collected: resolvedItems.length,
        });
        let id = 0n;
        const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        let valid = true;
        for (const ch of code) {
          const idx = alpha.indexOf(ch);
          if (idx < 0) { valid = false; break; }
          id = id * 64n + BigInt(idx);
        }
        if (valid && id > 0n) {
          try {
            const resp = await igGetJson<{ items?: RawMediaNode[] }>(
              `https://www.instagram.com/api/v1/media/${id.toString()}/info/`,
            );
            const node = resp.items?.[0];
            if (node) {
              const dateTag = nodeDateTag(node);
              const subItems =
                Array.isArray(node.carousel_media) && node.carousel_media.length > 0
                  ? node.carousel_media
                  : [node];
              const isMulti = subItems.length > 1;
              subItems.forEach((sub, idx) => {
                const pad = isMulti ? `_${String(idx + 1).padStart(2, '0')}` : '';
                const vUrl = pickBestVideo(sub);
                const iUrl = pickBestImage(sub);
                if (vUrl) {
                  resolvedItems.push({
                    url: vUrl,
                    kind: 'video',
                    subfolder: isMulti ? `Posts/${dateTag}_${code}` : node.product_type === 'clips' ? 'Reels' : 'Videos',
                    filename: `${safeUser}_${dateTag}_${code}${pad}.mp4`,
                  });
                } else if (iUrl) {
                  resolvedItems.push({
                    url: iUrl,
                    kind: 'image',
                    subfolder: isMulti ? `Posts/${dateTag}_${code}` : 'Photos',
                    filename: `${safeUser}_${dateTag}_${code}${pad}.${guessExtension(iUrl, 'image')}`,
                  });
                }
              });
              continue;
            }
          } catch {
            // skip unresolvable permalink
          }
        }
      }
      continue;
    }
    resolvedItems.push(it);
  }
  if (!resolvedItems.length) {
    return { ok: false, count: 0, message: 'Could not resolve direct media URLs for the selected items.' };
  }
  if (resolvedItems.length === 1 && !asZip) {
    return downloadSingleProfileItem(resolvedItems[0]!, username, label);
  }
  const zipName = `${safeUser}_${sanitizeFilename(label)}_${formatShortDate(Date.now())}.zip`;
  onProgress?.({
    stage: asZip ? `Zipping ${resolvedItems.length} selected items…` : `Downloading ${resolvedItems.length} selected items…`,
    collected: resolvedItems.length,
  });
  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_BATCH',
    items: resolvedItems,
    category: safeUser,
    reason: label,
    username,
    asZip,
    zipName,
  } satisfies BgMessage)) as { ok: boolean; count?: number; error?: string };
  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  return res?.ok
    ? {
        ok: true,
        count: res.count ?? resolvedItems.length,
        message: asZip
          ? `Saved ${res.count ?? resolvedItems.length} items in Nista/${safeUser}/${zipName}`
          : `Saved ${res.count ?? resolvedItems.length} separate files to Nista/${safeUser}/`,
      }
    : { ok: false, count: 0, message: res?.error || 'Download failed.' };
}

export async function fetchHighlightItemsByIds(
  ids: string[],
  username: string,
  preferPhotoForMusicStories: boolean,
  onProgress?: (p: ProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<BatchDownloadItem[]> {
  if (!ids.length) return [];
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
      const hTitle = sanitizeFolderName(reel?.title || 'Highlight') || 'Highlight';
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
    onProgress?.({
      stage: `Fetched highlights (${Math.min(i + chunkSize, ids.length)}/${ids.length})…`,
      collected: out.length,
    });
    if (i + chunkSize < ids.length) await sleep(420, signal);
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
  const list = await listHighlightsMeta(userId, signal, username);
  if (!list.length) return [];
  return fetchHighlightItemsByIds(
    list.map((h) => h.id),
    username,
    preferPhotoForMusicStories,
    onProgress,
    signal,
  );
}

export async function downloadSingleProfileItem(
  item: BatchDownloadItem,
  username: string,
  reason: string,
): Promise<ProfileDownloadResult> {
  const safeUser = sanitizeFilename(username);
  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_SINGLE',
    payload: {
      url: item.url,
      filename: item.filename,
      category: item.subfolder ? `${safeUser}/${item.subfolder}` : safeUser,
      reason,
      mediaType: item.kind,
      username,
    },
  } satisfies BgMessage)) as { ok: boolean; error?: string };
  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  return res?.ok
    ? { ok: true, count: 1, message: `Saved ${item.filename}` }
    : { ok: false, count: 0, message: res?.error || 'Download failed.' };
}

export async function downloadSelectedHighlight(
  highlight: HighlightSummary,
  username: string,
  downloadSettings: DownloadSettings,
  onProgress?: (p: ProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<ProfileDownloadResult> {
  const safeUser = sanitizeFilename(username);
  const safeTitle = sanitizeFilename(highlight.title || 'highlight');
  onProgress?.({ stage: `Fetching "${highlight.title}"…`, collected: 0 });
  const items = await fetchHighlightItemsByIds(
    [highlight.id],
    username,
    downloadSettings.preferPhotoForMusicStories,
    onProgress,
    signal,
  );
  if (!items.length) {
    return { ok: false, count: 0, message: `No items found in "${highlight.title}".` };
  }
  if (items.length === 1) {
    return downloadSingleProfileItem(items[0]!, username, `Highlight: ${highlight.title}`);
  }
  const asZip = downloadSettings.bundleCarouselAsZip;
  const zipName = `${safeUser}_${safeTitle}_${formatShortDate(Date.now())}.zip`;
  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_BATCH',
    items,
    category: safeUser,
    reason: `Highlight: ${highlight.title}`,
    username,
    asZip,
    zipName,
  } satisfies BgMessage)) as { ok: boolean; count?: number; error?: string };
  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  return res?.ok
    ? {
        ok: true,
        count: res.count ?? items.length,
        message: asZip
          ? `Saved "${highlight.title}" (${res.count ?? items.length} items) to Nista/${safeUser}/${zipName}`
          : `Saved ${res.count ?? items.length} items from "${highlight.title}".`,
      }
    : { ok: false, count: 0, message: res?.error || 'Highlight download failed.' };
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
      let json: {
        items?: RawMediaNode[];
        more_available?: boolean;
        next_max_id?: string;
      };
      try {
        json = await igGetJson(
          `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/?${qs.toString()}`,
          signal,
        );
      } catch {
        json = await igGetJson(
          `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(username)}/username/?${qs.toString()}`,
          signal,
        );
      }

      for (const node of json.items || []) {
        const id = nodeId(node);
        const dateTag = nodeDateTag(node);
        const subItems =
          Array.isArray(node.carousel_media) && node.carousel_media.length > 0
            ? node.carousel_media
            : [node];

        subItems.forEach((sub, idx) => {
          if (out.length >= maxItems) return;
          const suffix = subItems.length > 1 ? `_${String(idx + 1).padStart(2, '0')}` : '';
          const vidUrl = pickBestVideo(sub);
          const imgUrl = pickBestImage(sub);

          if (vidUrl && filter === 'all') {
            out.push({
              url: vidUrl,
              kind: 'video',
              subfolder: subItems.length > 1 ? `Posts/${dateTag}_${id}` : node.product_type === 'clips' ? 'Reels' : 'Videos',
              filename: `${safeUser}_${dateTag}_${id}${suffix}.mp4`,
            });
          } else if (imgUrl && (!vidUrl || filter === 'photos')) {
            out.push({
              url: imgUrl,
              kind: 'image',
              subfolder: subItems.length > 1 ? `Posts/${dateTag}_${id}` : 'Photos',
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
    const res = (await safeSendBg({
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

  if (!info.userId) {
    return {
      ok: false,
      count: 0,
      message: `Could not resolve numeric user ID for @${info.username}. Scroll the profile once and retry.`,
    };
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

  onProgress?.({
    stage: asZip ? `Zipping ${items.length} files…` : `Saving ${items.length} files…`,
    collected: items.length,
  });
  const batchRes = (await safeSendBg({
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
  const storyId = String(meta.key).split('_')[0] || meta.key;
  if (await isStoryAutoSaved(storyId)) return false;

  const preferPhoto = settings.preferPhotoForMusicStories && meta.hasAudio;
  const url = preferPhoto ? meta.imageUrl || meta.videoUrl : meta.videoUrl || meta.imageUrl;
  if (!url) return false;
  const mediaType: 'image' | 'video' = url === meta.videoUrl ? 'video' : 'image';
  const dateTag = meta.takenAt ? formatShortDate(meta.takenAt) : formatShortDate(Date.now());
  const safeUser = sanitizeFilename(user);

  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_SINGLE',
    payload: {
      url,
      filename: `${safeUser}_${dateTag}_story_${storyId}.${guessExtension(url, mediaType)}`,
      category: `AutoStories/${safeUser}`,
      reason: 'Auto-saved story',
      mediaType,
      username: user,
    },
  } satisfies BgMessage)) as { ok: boolean };

  if (res?.ok) {
    await markStoryAutoSaved({ storyId, username: user, mediaType, savedAt: Date.now() });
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
      if (!info.userId) continue;
      if (info.isPrivate && !info.followedByViewer) continue;
      const stories = await fetchProfileStories(info.userId, info.username, settings.preferPhotoForMusicStories);
      const pending: Array<BatchDownloadItem & { storyId: string }> = [];
      for (const s of stories) {
        if (!(await isStoryAutoSaved(s.storyId))) {
          pending.push(s);
        }
      }

      if (pending.length === 1) {
        const s = pending[0]!;
        const res = (await safeSendBg({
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
      } else if (pending.length > 1) {
        const batchRes = (await safeSendBg({
          type: 'NISTA_DOWNLOAD_BATCH',
          items: pending.map(({ storyId: _sid, ...rest }) => rest),
          category: `AutoStories/${sanitizeFilename(info.username)}`,
          reason: 'Auto-saved stories',
          username: info.username,
          asZip: settings.bundleCarouselAsZip,
          zipName: `${sanitizeFilename(info.username)}_stories_${formatShortDate(Date.now())}.zip`,
        } satisfies BgMessage)) as { ok: boolean; count?: number };
        if (batchRes?.ok) {
          for (const s of pending) {
            await markStoryAutoSaved({
              storyId: s.storyId,
              username: info.username,
              mediaType: s.kind === 'video' ? 'video' : 'image',
              savedAt: Date.now(),
            });
          }
          saved += batchRes.count ?? pending.length;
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
