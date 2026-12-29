import {
  buildStructuredPath,
  formatShortDate,
  formatTimestampForFile,
  guessExtension,
  pickBestSrcset,
  sanitizeFilename,
  sanitizeFolderName,
} from '../shared/format';
import {
  buildStoryGqlRequestBody,
  extractStoriesFromGraphql,
  extractStoriesFromHtml,
  getTrackedUsersForAccount,
} from '../shared/autosave';
import { getActiveIgUserIdFromCookie } from '../shared/format';
import { safeSendBg } from '../shared/runtime';
import type {
  BatchDownloadItem,
  BgMessage,
  DownloadSettings,
  MediaMeta,
  StoryGqlTemplate,
} from '../shared/types';
import { isStoryAutoSaved, markStoryAutoSaved } from '../storage/db';
import { acquireBulkDownloadDirectory, saveBatchToDirectoryHandle } from './folder-writer';

const IG_APP_ID = '936619743392459';
const IG_ASBD_ID = '129477';
const AUTO_CHECK_COOLDOWN_MS = 10 * 60 * 1000;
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
  video_url?: string;
  playable_url?: string;
  image_versions2?: { candidates?: Array<{ url?: string; width?: number; height?: number }> };
  video_versions?: Array<{ url?: string; width?: number; height?: number }>;
  video_resources?: Array<{ src?: string; url?: string; width?: number; height?: number; config_width?: number; config_height?: number }>;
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
  if (Array.isArray(list) && list.length) {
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
    if (bestUrl) return bestUrl;
  }
  const resources = node?.video_resources;
  if (Array.isArray(resources) && resources.length) {
    let bestUrl: string | undefined;
    let bestScore = -1;
    for (const r of resources) {
      const u = r?.url || r?.src;
      if (!u) continue;
      const score = (r.width ?? r.config_width ?? 0) * (r.height ?? r.config_height ?? 0) || 1;
      if (score > bestScore) {
        bestScore = score;
        bestUrl = u;
      }
    }
    if (bestUrl) return bestUrl;
  }
  if (typeof node?.video_url === 'string' && /^https?:\/\//i.test(node.video_url)) {
    return node.video_url;
  }
  if (typeof node?.playable_url === 'string' && /^https?:\/\//i.test(node.playable_url)) {
    return node.playable_url;
  }
  return undefined;
}

function nodeId(node: RawMediaNode): string {
  return String(node.code || node.pk || node.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
}

function nodeDateTag(node: RawMediaNode): string {
  return node.taken_at ? formatShortDate(node.taken_at * 1000) : formatShortDate(Date.now());
}

function isMusicPhotoNode(node: RawMediaNode): boolean {
  // Real videos (media_type === 2) must NEVER be downgraded to JPG thumbnails
  if (node.media_type === 2) return false;
  return Boolean(
    node.media_type === 1 &&
      ((Array.isArray(node.story_music_stickers) && node.story_music_stickers.length > 0) ||
        node.music_metadata),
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
  if (res.redirected && /\/accounts\/login|\/challenge/i.test(res.url || '')) {
    throw new Error('Instagram redirected to login/challenge.');
  }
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
  const json = (await res.json()) as T & { status?: string; message?: string; require_login?: boolean };
  if (json && typeof json === 'object') {
    if (json.require_login) {
      throw new Error('Instagram login required.');
    }
    if (json.status === 'fail') {
      throw new Error(json.message ? `Instagram error: ${json.message}` : 'Instagram returned status=fail.');
    }
  }
  return json;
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

function readLivePageTokens(): { fbDtsg?: string; lsd?: string } {
  let fbDtsg: string | undefined;
  let lsd: string | undefined;
  try {
    const dtsgInput = document.querySelector('input[name="fb_dtsg"]') as HTMLInputElement | null;
    if (dtsgInput?.value) fbDtsg = dtsgInput.value;
    const scripts = Array.from(document.querySelectorAll('script'));
    for (const sc of scripts) {
      const txt = sc.textContent || '';
      if (!fbDtsg && (txt.includes('DTSGInitialData') || txt.includes('DTSGInitData'))) {
        const m = txt.match(/"DTSG(?:Initial|Init)Data"[\s\S]{0,180}?"token"\s*:\s*"([^"]+)"/);
        if (m?.[1]) fbDtsg = m[1];
      }
      if (!lsd && txt.includes('"LSD"')) {
        const m = txt.match(/"LSD"[\s\S]{0,180}?"token"\s*:\s*"([^"]+)"/);
        if (m?.[1]) lsd = m[1];
      }
      if (fbDtsg && lsd) break;
    }
  } catch {
    // ignore DOM read errors
  }
  return { fbDtsg, lsd };
}

async function fetchStoriesViaGraphqlTemplate(
  template: StoryGqlTemplate,
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
): Promise<{ ok: boolean; stories: StoryItemPreview[]; error?: string }> {
  const cleanUser = username.replace(/^@+/, '').trim().toLowerCase();
  const tokens = readLivePageTokens();

  const attempt = async (
    stripStaleTokens: boolean,
  ): Promise<{ ok: boolean; stories: StoryItemPreview[]; shouldRetry?: boolean; error?: string }> => {
    const body = buildStoryGqlRequestBody(
      template,
      userId,
      stripStaleTokens ? { stripStaleTokens: true } : tokens,
    );
    const headers: Record<string, string> = {
      ...igHeaders(),
      'content-type': 'application/x-www-form-urlencoded',
    };
    if (template.friendlyName) headers['x-fb-friendly-name'] = template.friendlyName;
    if (!stripStaleTokens) {
      const lsdVal = tokens.lsd || template.extraFields.lsd;
      if (lsdVal) headers['x-fb-lsd'] = lsdVal;
    }

    const res = await fetch(template.endpoint || 'https://www.instagram.com/api/graphql', {
      method: 'POST',
      credentials: 'include',
      headers,
      body,
      signal,
    });
    if (res.redirected && /\/accounts\/login|\/challenge/i.test(res.url || '')) {
      return { ok: false, stories: [], shouldRetry: false, error: 'gql:login-redirect' };
    }
    if (!res.ok) {
      return {
        ok: false,
        stories: [],
        shouldRetry: res.status === 400 || res.status === 401 || res.status === 403,
        error: `gql:HTTP ${res.status}`,
      };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) {
      return { ok: false, stories: [], shouldRetry: true, error: 'gql:non-JSON' };
    }
    const json = (await res.json()) as { data?: unknown; errors?: Array<{ message?: string }> };
    const extracted = extractStoriesFromGraphql(json, cleanUser, preferPhotoForMusicStories, userId);
    if (extracted.length > 0) {
      const storyDir = buildStructuredPath('Stories', cleanUser);
      return {
        ok: true,
        stories: extracted.map((c) => ({
          storyId: c.storyId,
          url: c.url,
          thumbUrl: c.kind === 'image' ? c.url : undefined,
          takenAt: c.takenAt,
          kind: c.kind,
          subfolder: storyDir,
          filename: c.filename,
        })),
      };
    }
    if (json.errors?.length) {
      return {
        ok: false,
        stories: [],
        shouldRetry: true,
        error: `gql:${json.errors[0]?.message || 'error'}`,
      };
    }
    if (json.data === null || json.data === undefined) {
      return { ok: false, stories: [], shouldRetry: true, error: 'gql:empty-data' };
    }
    return { ok: true, stories: [] };
  };

  const first = await attempt(false);
  if (first.stories.length > 0 || (first.ok && !first.error)) return first;
  if (!first.ok && first.shouldRetry) {
    return attempt(true);
  }
  return first;
}

export async function listActiveStoriesWithDiagnostics(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
  gqlTemplate?: StoryGqlTemplate | null,
): Promise<{ stories: StoryItemPreview[]; error?: string }> {
  if (!userId) return { stories: [], error: 'Missing userId' };
  const cleanUser = username.replace(/^@+/, '').trim().toLowerCase();
  const errors: string[] = [];
  let anySucceeded = false;
  let nodes: RawMediaNode[] = [];

  // 0. Priority: Learned self-healing GraphQL story query (uses live Instagram doc_id!)
  let activeTpl = gqlTemplate || null;
  if (!activeTpl) {
    try {
      const store = await chrome.storage.local.get('nista_story_gql_template_v1');
      activeTpl = (store?.nista_story_gql_template_v1 as StoryGqlTemplate | undefined) || null;
    } catch {
      // ignore
    }
  }
  if (activeTpl?.docId) {
    try {
      const gqlRes = await fetchStoriesViaGraphqlTemplate(
        activeTpl,
        userId,
        cleanUser,
        preferPhotoForMusicStories,
        signal,
      );
      if (gqlRes.ok && gqlRes.stories.length > 0) {
        return { stories: gqlRes.stories };
      }
      if (gqlRes.ok) {
        anySucceeded = true;
      } else if (gqlRes.error) {
        errors.push(gqlRes.error);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      errors.push(`gql:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 1. Primary: /feed/user/{userId}/story/ (avoids HTTP 500 on deprecated GET /reels_media/)
  try {
    const storyJson = await igGetJson<{ reel?: { items?: RawMediaNode[] } | null; status?: string }>(
      `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/story/`,
      signal,
    );
    if (Array.isArray(storyJson.reel?.items) && storyJson.reel!.items!.length > 0) {
      nodes = storyJson.reel!.items!;
      anySucceeded = true;
    } else if (storyJson.status === 'ok' || storyJson.reel === null) {
      anySucceeded = true;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    errors.push(`story:${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Fallback: /api/v1/feed/reels_tray/ (live home tray; contains full items when followed)
  if (!nodes.length) {
    try {
      const trayJson = await igGetJson<{
        status?: string;
        tray?: Array<{
          id?: string | number;
          user?: { pk?: string | number; id?: string | number; username?: string };
          items?: RawMediaNode[];
        }>;
      }>('https://www.instagram.com/api/v1/feed/reels_tray/', signal);
      const hit = (trayJson.tray || []).find(
        (r) =>
          String(r.id || '') === userId ||
          String(r.user?.pk || r.user?.id || '') === userId ||
          (r.user?.username || '').toLowerCase() === cleanUser,
      );
      if (hit?.items?.length) {
        nodes = hit.items;
        anySucceeded = true;
      } else if (hit && Array.isArray(hit.items)) {
        // Only mark succeeded when the target user is explicitly present with an empty items array
        anySucceeded = true;
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      errors.push(`tray:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Fallback: POST /api/v1/feed/reels_media/
  if (!nodes.length) {
    try {
      const postRes = await fetch('https://www.instagram.com/api/v1/feed/reels_media/', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...igHeaders(),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ reel_ids: userId }).toString(),
        signal,
      });
      if (postRes.redirected && /\/accounts\/login|\/challenge/i.test(postRes.url || '')) {
        errors.push('post_reels:login-redirect');
      } else if (postRes.ok) {
        const ct = (postRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          const pJson = (await postRes.json()) as {
            status?: string;
            message?: string;
            reels?: Record<string, { items?: RawMediaNode[] }>;
            reels_media?: Array<{ items?: RawMediaNode[] }>;
            reel?: { items?: RawMediaNode[] };
          };
          if (pJson.status === 'fail') {
            errors.push(`post_reels:${pJson.message || 'fail'}`);
          } else {
            nodes = pJson.reels?.[userId]?.items || pJson.reels_media?.[0]?.items || pJson.reel?.items || [];
            if (!nodes.length) {
              const deep = extractStoriesFromGraphql(pJson, cleanUser, preferPhotoForMusicStories, userId);
              if (deep.length > 0) {
                const storyDir = buildStructuredPath('Stories', cleanUser);
                return {
                  stories: deep.map((c) => ({
                    storyId: c.storyId,
                    url: c.url,
                    thumbUrl: c.kind === 'image' ? c.url : undefined,
                    takenAt: c.takenAt,
                    kind: c.kind,
                    subfolder: storyDir,
                    filename: c.filename,
                  })),
                };
              }
            }
            if (pJson.status === 'ok' || nodes.length > 0) anySucceeded = true;
          }
        } else {
          errors.push('post_reels:non-JSON');
        }
      } else {
        errors.push(`post_reels:HTTP ${postRes.status}`);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      errors.push(`post_reels:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 4. Fallback: GET /api/v1/feed/reels_media/
  if (!nodes.length) {
    try {
      const json = await igGetJson<{
        status?: string;
        reels?: Record<string, { items?: RawMediaNode[] }>;
        reels_media?: Array<{ items?: RawMediaNode[] }>;
        reel?: { items?: RawMediaNode[] };
      }>(`https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`, signal);
      nodes =
        json.reels?.[userId]?.items ||
        json.reels_media?.[0]?.items ||
        json.reel?.items ||
        [];
      if (!nodes.length) {
        const deep = extractStoriesFromGraphql(json, cleanUser, preferPhotoForMusicStories, userId);
        if (deep.length > 0) {
          const storyDir = buildStructuredPath('Stories', cleanUser);
          return {
            stories: deep.map((c) => ({
              storyId: c.storyId,
              url: c.url,
              thumbUrl: c.kind === 'image' ? c.url : undefined,
              takenAt: c.takenAt,
              kind: c.kind,
              subfolder: storyDir,
              filename: c.filename,
            })),
          };
        }
      }
      if (json.status === 'ok' || nodes.length > 0) anySucceeded = true;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      errors.push(`get_reels:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 5. Fallback: GET /stories/{username}/ HTML inline JSON (zero seen receipt sent!)
  if (!nodes.length) {
    try {
      const htmlRes = await fetch(`https://www.instagram.com/stories/${encodeURIComponent(cleanUser)}/`, {
        credentials: 'include',
        signal,
      });
      if (htmlRes.redirected && /\/accounts\/login|\/challenge/i.test(htmlRes.url || '')) {
        errors.push('story_html:login-redirect');
      } else if (htmlRes.ok) {
        const html = await htmlRes.text();
        const extracted = extractStoriesFromHtml(html, cleanUser, preferPhotoForMusicStories, userId);
        if (extracted.length > 0) {
          const storyDir = buildStructuredPath('Stories', cleanUser);
          return {
            stories: extracted.map((c) => ({
              storyId: c.storyId,
              url: c.url,
              thumbUrl: c.kind === 'image' ? c.url : undefined,
              takenAt: c.takenAt,
              kind: c.kind,
              subfolder: storyDir,
              filename: c.filename,
            })),
          };
        }
        errors.push('story_html:no-story-json');
      } else {
        errors.push(`story_html:HTTP ${htmlRes.status}`);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      errors.push(`story_html:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!nodes.length) {
    if (!anySucceeded && errors.length) {
      return { stories: [], error: errors.join(' | ') };
    }
    return { stories: [], error: errors.length ? errors.join(' | ') : undefined };
  }

  const out: StoryItemPreview[] = [];
  const safeUser = sanitizeFilename(cleanUser || username);

  for (const node of nodes) {
    const id = String(node.pk || node.id || '').split('_')[0] || nodeId(node);
    const tsTag = node.taken_at ? formatTimestampForFile(node.taken_at * 1000) : nodeDateTag(node);
    const imgUrl = pickBestImage(node);
    const vidUrl = pickBestVideo(node);
    const musicPhoto = isMusicPhotoNode(node);
    const storyDir = buildStructuredPath('Stories', cleanUser || username);

    if (preferPhotoForMusicStories && musicPhoto && imgUrl) {
      out.push({
        storyId: id,
        url: imgUrl,
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'image',
        subfolder: storyDir,
        filename: `${safeUser}_${tsTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    } else if (vidUrl) {
      out.push({
        storyId: id,
        url: vidUrl,
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'video',
        subfolder: storyDir,
        filename: `${safeUser}_${tsTag}_story_${id}.${guessExtension(vidUrl, 'video')}`,
      });
    } else if (imgUrl) {
      out.push({
        storyId: id,
        url: imgUrl,
        thumbUrl: imgUrl,
        takenAt: node.taken_at ? node.taken_at * 1000 : undefined,
        kind: 'image',
        subfolder: storyDir,
        filename: `${safeUser}_${tsTag}_story_${id}.${guessExtension(imgUrl, 'image')}`,
      });
    }
  }
  return { stories: out };
}

export async function listActiveStoriesMeta(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  signal?: AbortSignal,
): Promise<StoryItemPreview[]> {
  const res = await listActiveStoriesWithDiagnostics(userId, username, preferPhotoForMusicStories, signal);
  return res.stories;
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
              subfolder: buildStructuredPath('Reels', username),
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
                subfolder: isCarousel
                  ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${code}`)
                  : node.product_type === 'clips'
                    ? buildStructuredPath('Reels', username)
                    : buildStructuredPath('Videos', username),
                filename: `${safeUser}_${dateTag}_${code}${pad}.mp4`,
              });
            } else if (iUrl) {
              slides.push({
                url: iUrl,
                kind: 'image',
                subfolder: isCarousel
                  ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${code}`)
                  : buildStructuredPath('Posts', username, 'Single'),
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
    const subfolder = isReel
      ? buildStructuredPath('Reels', username)
      : buildStructuredPath('Posts', username, 'Single');
    const filename = `${safeUser}_${formatShortDate(Date.now())}_${code}.${isReel ? 'mp4' : guessExtension(imgUrl || '', 'image')}`;
    const item: SelectableMediaItem = {
      id: code,
      url: isCarousel || isReel ? permalink : imgUrl || permalink,
      thumbUrl: imgUrl,
      kind: isReel ? 'video' : 'image',
      subfolder,
      filename,
      label: code,
      isCarousel,
      slideCount: isCarousel ? undefined : 1,
      slides: [
        {
          url: isCarousel || isReel ? permalink : imgUrl || permalink,
          kind: isReel ? 'video' : 'image',
          subfolder,
          filename,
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
  dirHandle?: FileSystemDirectoryHandle | null,
): Promise<ProfileDownloadResult> {
  if (!items.length) return { ok: false, count: 0, message: 'No items selected.' };
  const safeUser = sanitizeFilename(username);
  // Expand any /p/{code}/ or /reel/{code}/ permalink items into ALL carousel_media slides at max resolution!
  const resolvedItems: BatchDownloadItem[] = [];
  let failedExpansions = 0;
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
                    subfolder: isMulti
                      ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${code}`)
                      : node.product_type === 'clips'
                        ? buildStructuredPath('Reels', username)
                        : buildStructuredPath('Videos', username),
                    filename: `${safeUser}_${dateTag}_${code}${pad}.${guessExtension(vUrl, 'video')}`,
                  });
                } else if (iUrl) {
                  resolvedItems.push({
                    url: iUrl,
                    kind: 'image',
                    subfolder: isMulti
                      ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${code}`)
                      : buildStructuredPath('Posts', username, 'Single'),
                    filename: `${safeUser}_${dateTag}_${code}${pad}.${guessExtension(iUrl, 'image')}`,
                  });
                }
              });
              continue;
            }
          } catch {
            // count below
          }
        }
      }
      failedExpansions += 1;
      continue;
    }
    resolvedItems.push(it);
  }
  if (!resolvedItems.length) {
    return {
      ok: false,
      count: 0,
      message: failedExpansions > 0
        ? `Could not resolve direct media URLs for ${failedExpansions} selected item(s).`
        : 'Could not resolve direct media URLs for the selected items.',
    };
  }
  if (resolvedItems.length === 1 && !asZip) {
    return downloadSingleProfileItem(resolvedItems[0]!, username, label);
  }
  if (!asZip && resolvedItems.length > 1) {
    let targetDir = dirHandle ?? null;
    if (!targetDir) {
      const acquired = await acquireBulkDownloadDirectory();
      if (acquired.status === 'cancelled') {
        return { ok: false, count: 0, message: 'Download cancelled.' };
      }
      if (acquired.status === 'granted') {
        targetDir = acquired.handle;
      }
    }
    if (targetDir) {
      const res = await saveBatchToDirectoryHandle(targetDir, resolvedItems, {
        rootFolder: undefined,
        reason: label,
        username,
        onProgress: (done, total) =>
          onProgress?.({ stage: `Saving ${done}/${total} to ${targetDir!.name}…`, collected: done }),
      });
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
      return res.ok
        ? {
            ok: true,
            count: res.count,
            message: `Saved ${res.count} file${res.count === 1 ? '' : 's'} to ${res.folderName}/`,
          }
        : { ok: false, count: 0, message: res.error || 'Download failed.' };
    }
  }
  const zipName = `${safeUser}_${sanitizeFilename(label)}_${formatShortDate(Date.now())}.zip`;
  onProgress?.({
    stage: asZip ? `Zipping ${resolvedItems.length} selected items…` : `Downloading ${resolvedItems.length} selected items…`,
    collected: resolvedItems.length,
  });
  const zipCategory = asZip ? buildStructuredPath('Profiles', username) : undefined;
  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_BATCH',
    items: resolvedItems,
    category: zipCategory,
    reason: label,
    username,
    asZip,
    zipName,
  } satisfies BgMessage)) as { ok: boolean; count?: number; error?: string };
  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  const skippedNote = failedExpansions > 0 ? ` (${failedExpansions} skipped)` : '';
  return res?.ok
    ? {
        ok: true,
        count: res.count ?? resolvedItems.length,
        message: asZip
          ? `Saved ${res.count ?? resolvedItems.length} items in Nista/${zipCategory}/${zipName}${skippedNote}`
          : `Saved ${res.count ?? resolvedItems.length} separate files to Nista/${skippedNote}`,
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
    let reelsJson: {
      reels?: Record<string, { id?: string; title?: string; items?: RawMediaNode[] }>;
    };
    try {
      reelsJson = await igGetJson<{
        reels?: Record<string, { id?: string; title?: string; items?: RawMediaNode[] }>;
      }>(`https://www.instagram.com/api/v1/feed/reels_media/?${q}`, signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      // Fallback to POST /reels_media/ when deprecated GET returns HTTP 500
      const params = new URLSearchParams();
      for (const id of slice) params.append('reel_ids', id);
      const postRes = await fetch('https://www.instagram.com/api/v1/feed/reels_media/', {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...igHeaders(),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
        signal,
      });
      if (!postRes.ok) {
        throw new Error(`Instagram returned HTTP ${postRes.status} loading highlights.`);
      }
      const ct = (postRes.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) {
        throw new Error('Instagram returned a non-JSON response loading highlights.');
      }
      reelsJson = (await postRes.json()) as {
        reels?: Record<string, { id?: string; title?: string; items?: RawMediaNode[] }>;
      };
    }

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
            subfolder: buildStructuredPath('Highlights', username, hTitle),
            filename: `${safeUser}_${hTitle}_${dateTag}_${id}.${guessExtension(imgUrl, 'image')}`,
          });
        } else if (vidUrl) {
          out.push({
            url: vidUrl,
            kind: 'video',
            subfolder: buildStructuredPath('Highlights', username, hTitle),
            filename: `${safeUser}_${hTitle}_${dateTag}_${id}.mp4`,
          });
        } else if (imgUrl) {
          out.push({
            url: imgUrl,
            kind: 'image',
            subfolder: buildStructuredPath('Highlights', username, hTitle),
            filename: `${safeUser}_${hTitle}_${dateTag}_${id}.${guessExtension(imgUrl, 'image')}`,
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
      category: item.subfolder || buildStructuredPath('Posts', username, 'Single'),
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
  dirHandle?: FileSystemDirectoryHandle | null,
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
  if (!asZip && items.length > 1) {
    let targetDir = dirHandle ?? null;
    if (!targetDir) {
      const acquired = await acquireBulkDownloadDirectory();
      if (acquired.status === 'cancelled') {
        return { ok: false, count: 0, message: 'Download cancelled.' };
      }
      if (acquired.status === 'granted') targetDir = acquired.handle;
    }
    if (targetDir) {
      const res = await saveBatchToDirectoryHandle(targetDir, items, {
        rootFolder: undefined,
        reason: `Highlight: ${highlight.title}`,
        username,
        signal,
        onProgress: (done, total) =>
          onProgress?.({ stage: `Saving ${done}/${total} to ${targetDir!.name}…`, collected: done }),
      });
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
      return res.ok
        ? {
            ok: true,
            count: res.count,
            message: `Saved ${res.count} items from "${highlight.title}" to ${res.folderName}/Highlights/@${safeUser}/`,
          }
        : { ok: false, count: 0, message: res.error || 'Highlight download failed.' };
    }
  }
  const zipCategory = asZip ? buildStructuredPath('Highlights', username) : undefined;
  const zipName = `${safeUser}_${safeTitle}_${formatShortDate(Date.now())}.zip`;
  const res = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_BATCH',
    items,
    category: zipCategory,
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
          ? `Saved "${highlight.title}" (${res.count ?? items.length} items) to Nista/${zipCategory}/${zipName}`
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
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) {
        throw new Error('Instagram returned a non-JSON response loading Reels.');
      }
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
          subfolder: buildStructuredPath('Reels', username),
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
              subfolder: subItems.length > 1
                ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${id}`)
                : node.product_type === 'clips'
                  ? buildStructuredPath('Reels', username)
                  : buildStructuredPath('Videos', username),
              filename: `${safeUser}_${dateTag}_${id}${suffix}.mp4`,
            });
          } else if (imgUrl && (!vidUrl || filter === 'photos')) {
            out.push({
              url: imgUrl,
              kind: 'image',
              subfolder: subItems.length > 1
                ? buildStructuredPath('Posts', username, `Carousels/${dateTag}_${id}`)
                : buildStructuredPath('Posts', username, 'Single'),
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
  dirHandle?: FileSystemDirectoryHandle | null,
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
        filename: `${safeUser}_avatar_hd.${guessExtension(info.hdProfilePicUrl, 'image')}`,
        category: buildStructuredPath('Profiles', info.username),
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
        subfolder: buildStructuredPath('Profiles', info.username),
        filename: `${safeUser}_avatar_hd.${guessExtension(info.hdProfilePicUrl, 'image')}`,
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

  if (!asZip && items.length > 1) {
    let targetDir = dirHandle ?? null;
    if (!targetDir) {
      const acquired = await acquireBulkDownloadDirectory();
      if (acquired.status === 'cancelled') {
        return { ok: false, count: 0, message: 'Download cancelled.' };
      }
      if (acquired.status === 'granted') targetDir = acquired.handle;
    }
    if (targetDir) {
      const res = await saveBatchToDirectoryHandle(targetDir, items, {
        rootFolder: undefined,
        reason: `Profile ${action}`,
        username: info.username,
        signal,
        onProgress: (done, total) =>
          onProgress?.({ stage: `Saving ${done}/${total} to ${targetDir!.name}…`, collected: done }),
      });
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
      return res.ok
        ? {
            ok: true,
            count: res.count,
            message: `Saved ${res.count} items to ${res.folderName}/`,
          }
        : { ok: false, count: 0, message: res.error || 'Download failed.' };
    }
  }

  onProgress?.({
    stage: asZip ? `Zipping ${items.length} files…` : `Saving ${items.length} files…`,
    collected: items.length,
  });
  const zipCategory = asZip ? buildStructuredPath('Profiles', info.username) : undefined;
  const batchRes = (await safeSendBg({
    type: 'NISTA_DOWNLOAD_BATCH',
    items,
    category: zipCategory,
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
      ? `Saved ${saved} items inside Nista/${zipCategory}/${zipName}`
      : `Saved ${saved} items to Nista/`,
  };
}

export async function maybeAutoSavePassiveStory(
  meta: MediaMeta,
  settings: DownloadSettings,
): Promise<boolean> {
  if (!settings.autoSaveStories || !meta.isStory || !meta.username) return false;
  const user = meta.username.replace(/^@+/, '').trim().toLowerCase();
  const tracked = getTrackedUsersForAccount(settings, getActiveIgUserIdFromCookie());
  if (!tracked.includes(user)) return false;
  const storyId = String(meta.key).split('_')[0] || meta.key;

  const url = meta.videoUrl || meta.imageUrl;
  if (!url) return false;
  const mediaType: 'image' | 'video' = meta.videoUrl ? 'video' : 'image';

  // Route strictly through the single canonical background auto-save engine (zero split-brain DB!)
  const res = (await safeSendBg({
    type: 'NISTA_AUTOSAVE_PASSIVE_STORY',
    storyId,
    username: user,
    url,
    mediaType,
    takenAt: meta.takenAt,
  } satisfies BgMessage)) as { ok: boolean; started?: boolean };
  return Boolean(res?.ok && res.started);
}

export async function checkAutoSaveStoriesForUsers(
  settings: DownloadSettings,
  options?: {
    force?: boolean;
    activeUserId?: string;
    onUpdateLastChecked?: (nextMap: Record<string, number>) => void;
  },
): Promise<{
  saved: number;
  checked: number;
  failed: number;
  needsFolderPermission: boolean;
  pendingPermissionCount: number;
  skipReason?: 'disabled' | 'no_targets' | 'logged_out';
  errors: Record<string, string>;
}> {
  const activeUsers = getTrackedUsersForAccount(
    settings,
    options?.activeUserId ?? getActiveIgUserIdFromCookie(),
  );
  if (!settings.autoSaveStories || !activeUsers.length) {
    return {
      saved: 0,
      checked: 0,
      failed: 0,
      needsFolderPermission: false,
      pendingPermissionCount: 0,
      skipReason: !settings.autoSaveStories ? 'disabled' : 'no_targets',
      errors: {},
    };
  }
  const usernames = activeUsers;
  const res = (await safeSendBg({
    type: 'NISTA_AUTOSAVE_CHECK_NOW',
    usernames,
    force: Boolean(options?.force),
  } satisfies BgMessage)) as {
    ok: boolean;
    saved?: number;
    checked?: number;
    failed?: number;
    needsFolderPermission?: boolean;
    pendingPermissionCount?: number;
    skipReason?: 'disabled' | 'no_targets' | 'logged_out';
    errors?: Record<string, string>;
    error?: string;
  };
  if (res?.saved && res.saved > 0) {
    window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  }
  window.dispatchEvent(new CustomEvent('nista:autosave-updated'));
  const errors: Record<string, string> = { ...(res?.errors || {}) };
  if (!res?.ok && res?.error && !Object.keys(errors).length) {
    errors._general = res.error;
  }
  return {
    saved: res?.saved ?? 0,
    checked: res?.checked ?? 0,
    failed: res?.failed ?? (!res?.ok ? 1 : 0),
    needsFolderPermission: Boolean(res?.needsFolderPermission),
    pendingPermissionCount: res?.pendingPermissionCount ?? 0,
    skipReason: res?.skipReason,
    errors,
  };
}
