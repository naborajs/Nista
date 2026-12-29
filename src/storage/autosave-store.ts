import {
  AUTOSAVE_COOLDOWN_MS,
  buildAutoSaveCategory,
  buildAutoSaveFilename,
  buildStoryGqlRequestBody,
  extractIsPrivateForUser,
  extractStoriesFromGraphql,
  extractStoriesFromHtml,
  getAutoSaveStatus,
  getAutoSaveStatusKey,
  getTrackedUsersForAccount,
  hasSavedStoryToday,
  nextStatusAfterCheck,
  normalizeTrackedUsers,
  normalizeUsername,
  selectBestStoryMedia,
  shouldCheckAccount,
  type AutoSaveCandidate,
  type RawStoryNode,
} from '../shared/autosave';
import { formatShortDate, sanitizeFilename } from '../shared/format';
import type {
  AutoSaveAccountStatus,
  AutoSaveMetaItem,
  AutoSavedStoryRecord,
  BatchDownloadItem,
  DownloadRequest,
  StoryGqlTemplate,
} from '../shared/types';
import {
  clearAutoSavedStories,
  getAutoSavedStories,
  isStoryAutoSaved,
} from './db';
import { listProfiles } from './cookie-vault';
import { loadSettings } from './settings';

const IG_APP_ID = '936619743392459';
const IG_ASBD_ID = '129477';
const STATUS_KEY = 'nista_autosave_status_v1';
const USER_CACHE_KEY = 'nista_autosave_user_cache_v1';
const WWW_CLAIM_KEY = 'nista_www_claim_v1';
const STORY_GQL_TEMPLATE_KEY = 'nista_story_gql_template_v1';
const USER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedUserEntry {
  userId: string;
  isPrivate: boolean;
  followedByViewer: boolean;
  privacyVerified?: boolean;
  cachedAt: number;
}

export interface AutoSaveRunResult {
  checked: number;
  saved: number;
  failed: number;
  needsFolderPermission: boolean;
  pendingPermissionCount: number;
  skipReason?: 'disabled' | 'no_targets' | 'logged_out';
  errors: Record<string, string>;
  statuses: Record<string, AutoSaveAccountStatus>;
}

let inFlightRun: Promise<AutoSaveRunResult> | null = null;

async function readStorage<T>(key: string, fallback: T): Promise<T> {
  try {
    const res = await chrome.storage.local.get(key);
    return (res?.[key] as T | undefined) ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeStorage(key: string, value: unknown): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch {
    // ignore storage errors
  }
}

export async function saveWwwClaim(claim: string): Promise<void> {
  const clean = claim.trim();
  if (!clean) return;
  await writeStorage(WWW_CLAIM_KEY, clean);
}

export async function saveStoryGqlTemplate(template: StoryGqlTemplate): Promise<void> {
  if (!template?.docId || !/^\d{6,}$/.test(template.docId)) return;
  await writeStorage(STORY_GQL_TEMPLATE_KEY, template);
}

export async function getStoryGqlTemplate(): Promise<StoryGqlTemplate | null> {
  const tpl = await readStorage<StoryGqlTemplate | null>(STORY_GQL_TEMPLATE_KEY, null);
  return tpl?.docId ? tpl : null;
}

export async function getAutoSaveStatusMap(): Promise<Record<string, AutoSaveAccountStatus>> {
  return readStorage<Record<string, AutoSaveAccountStatus>>(STATUS_KEY, {});
}

export async function getAutoSaveOverview(): Promise<{
  statuses: Record<string, AutoSaveAccountStatus>;
  saved: AutoSavedStoryRecord[];
}> {
  const [statuses, saved] = await Promise.all([
    getAutoSaveStatusMap(),
    getAutoSavedStories(500).catch(() => [] as AutoSavedStoryRecord[]),
  ]);
  return { statuses, saved };
}

async function getActiveOwnerUserId(): Promise<string | undefined> {
  const c = await chrome.cookies
    .get({ url: 'https://www.instagram.com/', name: 'ds_user_id' })
    .catch(() => null);
  return c?.value ? String(c.value) : undefined;
}

export async function updateAutoSaveAccountStatus(
  username: string,
  patch: Partial<AutoSaveAccountStatus>,
  succeeded: boolean,
  ownerUserId?: string,
): Promise<AutoSaveAccountStatus> {
  const clean = normalizeUsername(username);
  const owner = ownerUserId ?? (await getActiveOwnerUserId());
  const map = await getAutoSaveStatusMap();
  const key = getAutoSaveStatusKey(clean, owner);
  const prev = owner ? map[key] : map[clean];
  const next = nextStatusAfterCheck(
    prev,
    { ...patch, username: clean, ownerUserId: owner },
    succeeded,
  );
  map[key] = next;
  // Prune stale legacy unscoped status entry once scoped key is recorded
  if (owner && Object.prototype.hasOwnProperty.call(map, clean)) {
    delete map[clean];
  }
  await writeStorage(STATUS_KEY, map);
  return next;
}

export async function clearAutoSaveHistory(): Promise<void> {
  await clearAutoSavedStories();
  await writeStorage(STATUS_KEY, {});
}

async function buildBgIgHeaders(): Promise<Record<string, string>> {
  const [csrfCookie, claim] = await Promise.all([
    chrome.cookies.get({ url: 'https://www.instagram.com/', name: 'csrftoken' }).catch(() => null),
    readStorage<string>(WWW_CLAIM_KEY, ''),
  ]);
  const headers: Record<string, string> = {
    accept: '*/*',
    'x-ig-app-id': IG_APP_ID,
    'x-asbd-id': IG_ASBD_ID,
    'x-requested-with': 'XMLHttpRequest',
  };
  if (csrfCookie?.value) headers['x-csrftoken'] = csrfCookie.value;
  if (claim) headers['x-ig-www-claim'] = claim;
  return headers;
}

async function igBgJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await buildBgIgHeaders();
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  if (res.redirected && /\/accounts\/login|\/challenge/i.test(res.url || '')) {
    throw new Error('Login/challenge required');
  }
  if (res.status === 429) {
    throw new Error('HTTP 429 rate-limited');
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('json')) {
    throw new Error('Non-JSON response (login/challenge required)');
  }
  const json = (await res.json()) as T & { status?: string; message?: string; require_login?: boolean };
  if (json && typeof json === 'object') {
    if (json.require_login) {
      throw new Error('Login required');
    }
    if (json.status === 'fail') {
      throw new Error(json.message ? `IG fail: ${json.message}` : 'IG returned status=fail');
    }
  }
  return json;
}

function extractUserIdFromHtml(html: string, username: string): string | undefined {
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
    const m = html.match(re);
    if (m?.[1]) return m[1];
  }
  return undefined;
}

async function resolveUserCached(
  username: string,
  ownerUserId?: string,
  forceRefresh = false,
): Promise<{
  userId: string;
  isPrivate: boolean;
  followedByViewer: boolean;
  privacyVerified: boolean;
}> {
  const clean = normalizeUsername(username);
  // Isolate cache per logged-in viewer account so followedByViewer never leaks across account switches!
  const cacheKey = getAutoSaveStatusKey(clean, ownerUserId);
  const cache = await readStorage<Record<string, CachedUserEntry>>(USER_CACHE_KEY, {});
  const cached = cache[cacheKey];
  const shouldBypassPrivateCache = Boolean(
    forceRefresh && cached?.isPrivate && !cached?.followedByViewer,
  );
  if (
    !shouldBypassPrivateCache &&
    cached?.userId &&
    Date.now() - cached.cachedAt < USER_CACHE_TTL_MS &&
    // Never reuse an unverified HTML-scraped isPrivate flag from older builds
    !(cached.isPrivate && !cached.followedByViewer && cached.privacyVerified !== true)
  ) {
    return {
      userId: cached.userId,
      isPrivate: cached.isPrivate,
      followedByViewer: cached.followedByViewer,
      privacyVerified: cached.privacyVerified === true,
    };
  }

  let userId = '';
  let isPrivate = false;
  let followedByViewer = false;
  let privacyVerified = false;

  // 0. Zero-request lookup against user's own saved Nista accounts
  try {
    const savedProfiles = await listProfiles();
    const match = savedProfiles.find((p) => normalizeUsername(p.meta.username) === clean);
    if (match?.meta.id && /^\d{5,}$/.test(match.meta.id)) {
      userId = match.meta.id;
      followedByViewer = true;
      privacyVerified = true;
    }
  } catch {
    // ignore
  }

  const errors: string[] = [];

  // 1. Primary: web_profile_info
  if (!userId) {
    try {
      const info = await igBgJson<{
        data?: {
          user?: {
            id?: string;
            is_private?: boolean;
            followed_by_viewer?: boolean;
          };
        };
      }>(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(clean)}`);
      const u = info.data?.user;
      if (u?.id) {
        userId = String(u.id);
        isPrivate = Boolean(u.is_private);
        followedByViewer = Boolean(u.followed_by_viewer);
        privacyVerified = true;
      }
    } catch (err) {
      errors.push(`profile:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Fallback: topsearch exact match
  if (!userId) {
    try {
      const search = await igBgJson<{
        users?: Array<{
          user?: {
            pk?: string | number;
            id?: string | number;
            username?: string;
            is_private?: boolean;
            friendship_status?: { following?: boolean };
          };
        }>;
      }>(`https://www.instagram.com/api/v1/web/search/topsearch/?context=blended&query=${encodeURIComponent(clean)}`);
      const hit = (search.users || []).find(
        (entry) => normalizeUsername(entry.user?.username) === clean,
      )?.user;
      if (hit?.pk || hit?.id) {
        userId = String(hit.pk || hit.id);
        isPrivate = Boolean(hit.is_private);
        followedByViewer = Boolean(hit.friendship_status?.following);
        privacyVerified = true;
      }
    } catch (err) {
      errors.push(`search:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Fallback: profile HTML scrape (works even when REST API endpoints return HTTP 404!)
  if (!userId) {
    try {
      const htmlRes = await fetch(`https://www.instagram.com/${encodeURIComponent(clean)}/`, {
        credentials: 'include',
      });
      if (htmlRes.redirected && /\/accounts\/login|\/challenge/i.test(htmlRes.url || '')) {
        errors.push('html:login-redirect');
      } else if (htmlRes.ok) {
        const html = await htmlRes.text();
        const extracted = extractUserIdFromHtml(html, clean);
        if (extracted) {
          userId = extracted;
          // Scope `is_private` strictly to this username — never match suggested accounts in page HTML!
          const scopedPrivate = extractIsPrivateForUser(html, clean);
          if (typeof scopedPrivate === 'boolean') {
            isPrivate = scopedPrivate;
          }
          // HTML never reliably exposes followed_by_viewer, so keep privacyVerified=false
          privacyVerified = false;
        } else {
          errors.push('html:no-user-id');
        }
      } else {
        errors.push(`html:HTTP ${htmlRes.status}`);
      }
    } catch (err) {
      errors.push(`html:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!userId) {
    throw new Error(errors.length ? errors.join(' | ') : `No user ID for @${clean}`);
  }

  cache[cacheKey] = { userId, isPrivate, followedByViewer, privacyVerified, cachedAt: Date.now() };
  await writeStorage(USER_CACHE_KEY, cache);
  return { userId, isPrivate, followedByViewer, privacyVerified };
}

async function trySameOriginTabFetch(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  gqlTemplate?: StoryGqlTemplate | null,
): Promise<{ handled: boolean; stories?: AutoSaveCandidate[]; error?: string }> {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://www.instagram.com/*' });
    // Prefer active tab first so sleeping/discarded background tabs never stall the lookup
    const sorted = [...tabs].sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));
    let lastError: string | undefined;
    for (const tab of sorted) {
      if (typeof tab.id !== 'number') continue;
      try {
        const res = (await chrome.tabs.sendMessage(tab.id, {
          type: 'NISTA_PAGE_FETCH_STORIES',
          userId,
          username,
          preferPhotoForMusicStories,
          gqlTemplate: gqlTemplate || undefined,
        })) as { ok?: boolean; stories?: AutoSaveCandidate[]; error?: string } | undefined;
        if (!res) continue;
        if (res.ok && Array.isArray(res.stories)) {
          return { handled: true, stories: res.stories };
        }
        lastError = res.error || 'Page fetch failed';
      } catch {
        // Tab may be asleep/reloading; try the next Instagram tab
      }
    }
    return lastError ? { handled: false, error: lastError } : { handled: false };
  } catch {
    return { handled: false };
  }
}

async function fetchStoriesForUser(
  userId: string,
  username: string,
  preferPhotoForMusicStories: boolean,
): Promise<AutoSaveCandidate[]> {
  const cleanUser = normalizeUsername(username);
  const gqlTemplate = await getStoryGqlTemplate();

  // 0. Prefer same-origin fetch inside any active Instagram tab (real Sec-Fetch-Site/Origin/Referer!)
  const viaTab = await trySameOriginTabFetch(userId, cleanUser, preferPhotoForMusicStories, gqlTemplate);
  if (viaTab.handled && viaTab.stories) {
    return viaTab.stories;
  }

  let nodes: RawStoryNode[] = [];
  const errors: string[] = [];
  if (viaTab.error) errors.push(`tab:${viaTab.error}`);

  // 0b. Learned self-healing GraphQL story query (uses live captured doc_id!)
  if (gqlTemplate) {
    const attemptGql = async (
      stripStaleTokens: boolean,
    ): Promise<{ ok: boolean; items: AutoSaveCandidate[]; shouldRetry?: boolean; err?: string }> => {
      try {
        const headers = await buildBgIgHeaders();
        if (gqlTemplate.friendlyName) headers['x-fb-friendly-name'] = gqlTemplate.friendlyName;
        if (!stripStaleTokens && gqlTemplate.extraFields.lsd) {
          headers['x-fb-lsd'] = gqlTemplate.extraFields.lsd;
        }
        const res = await fetch(gqlTemplate.endpoint || 'https://www.instagram.com/api/graphql', {
          method: 'POST',
          credentials: 'include',
          headers: {
            ...headers,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: buildStoryGqlRequestBody(gqlTemplate, userId, { stripStaleTokens }),
        });
        if (res.redirected && /\/accounts\/login|\/challenge/i.test(res.url || '')) {
          return { ok: false, items: [], shouldRetry: false, err: 'gql:login-redirect' };
        }
        if (!res.ok) {
          return {
            ok: false,
            items: [],
            shouldRetry: res.status === 400 || res.status === 401 || res.status === 403,
            err: `gql:HTTP ${res.status}`,
          };
        }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('json')) {
          return { ok: false, items: [], shouldRetry: true, err: 'gql:non-JSON' };
        }
        const json = (await res.json()) as {
          data?: unknown;
          errors?: Array<{ message?: string }>;
        };
        const extracted = extractStoriesFromGraphql(json, cleanUser, preferPhotoForMusicStories, userId);
        if (extracted.length > 0) {
          return { ok: true, items: extracted };
        }
        if (Array.isArray(json.errors) && json.errors.length > 0) {
          const msg = json.errors[0]?.message || 'GraphQL error';
          return { ok: false, items: [], shouldRetry: true, err: `gql:${msg}` };
        }
        if (json.data === null || json.data === undefined) {
          return { ok: false, items: [], shouldRetry: true, err: 'gql:empty-data' };
        }
        // Clean empty response (no error, valid JSON) — do NOT push a fake error string!
        return { ok: true, items: [] };
      } catch (err) {
        return { ok: false, items: [], err: `gql:${err instanceof Error ? err.message : String(err)}` };
      }
    };

    const first = await attemptGql(false);
    if (first.items.length > 0) return first.items;
    if (!first.ok && first.shouldRetry) {
      // Retry once without yesterday's stale fb_dtsg/lsd/jazoest/__rev/__spin_t tokens
      const retry = await attemptGql(true);
      if (retry.items.length > 0) return retry.items;
      if (retry.err) errors.push(retry.err);
    } else if (first.err) {
      errors.push(first.err);
    }
  }

  // 1. Primary: /feed/user/{userId}/story/ (try both www & i.instagram.com)
  let anyConfirmedEmpty = false;
  for (const host of ['https://www.instagram.com', 'https://i.instagram.com']) {
    if (nodes.length) break;
    try {
      const json = await igBgJson<{ reel?: { items?: RawStoryNode[] } | null; status?: string }>(
        `${host}/api/v1/feed/user/${encodeURIComponent(userId)}/story/`,
      );
      if (Array.isArray(json.reel?.items) && json.reel!.items!.length > 0) {
        nodes = json.reel!.items!;
      } else if (json.status === 'ok' || json.reel === null) {
        anyConfirmedEmpty = true;
      }
    } catch (err) {
      errors.push(`${host.includes('i.') ? 'i_story' : 'story'}:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Fallback: /api/v1/feed/reels_tray/ (live home tray; contains full items when followed)
  if (!nodes.length) {
    try {
      const tray = await igBgJson<{
        status?: string;
        tray?: Array<{
          id?: string | number;
          user?: { pk?: string | number; id?: string | number; username?: string };
          items?: RawStoryNode[];
        }>;
      }>('https://www.instagram.com/api/v1/feed/reels_tray/');
      const match = (tray.tray || []).find(
        (r) =>
          String(r.id || '') === userId ||
          String(r.user?.pk || r.user?.id || '') === userId ||
          normalizeUsername(r.user?.username) === cleanUser,
      );
      if (match?.items?.length) {
        nodes = match.items;
      } else if (match && Array.isArray(match.items)) {
        anyConfirmedEmpty = true;
      }
    } catch (err) {
      errors.push(`tray:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Fallback: POST /api/v1/feed/reels_media/ (avoids deprecated GET HTTP 500)
  if (!nodes.length) {
    try {
      const json = await igBgJson<{
        status?: string;
        reels?: Record<string, { items?: RawStoryNode[] }>;
        reels_media?: Array<{ items?: RawStoryNode[] }>;
        reel?: { items?: RawStoryNode[] };
      }>('https://www.instagram.com/api/v1/feed/reels_media/', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ reel_ids: userId }).toString(),
      });
      nodes = json.reels?.[userId]?.items || json.reels_media?.[0]?.items || json.reel?.items || [];
      if (!nodes.length) {
        const deep = extractStoriesFromGraphql(json, cleanUser, preferPhotoForMusicStories, userId);
        if (deep.length > 0) return deep;
        if (json.status === 'ok') anyConfirmedEmpty = true;
      }
    } catch (err) {
      errors.push(`post_reels:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 4. Fallback: parse inline JSON from GET https://www.instagram.com/stories/{username}/ HTML
  //    (zero seen receipt sent — pure document GET!)
  if (!nodes.length) {
    try {
      const htmlRes = await fetch(`https://www.instagram.com/stories/${encodeURIComponent(cleanUser)}/`, {
        credentials: 'include',
      });
      if (htmlRes.redirected && /\/accounts\/login|\/challenge/i.test(htmlRes.url || '')) {
        errors.push('story_html:login-redirect');
      } else if (htmlRes.ok) {
        const html = await htmlRes.text();
        const extracted = extractStoriesFromHtml(html, cleanUser, preferPhotoForMusicStories, userId);
        if (extracted.length > 0) return extracted;
      } else {
        errors.push(`story_html:HTTP ${htmlRes.status}`);
      }
    } catch (err) {
      errors.push(`story_html:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!nodes.length && errors.length && (!anyConfirmedEmpty || errors.some((e) => !e.startsWith('story_html:')))) {
    throw new Error(errors.join(' | '));
  }

  const out: AutoSaveCandidate[] = [];
  for (const node of nodes) {
    const candidate = selectBestStoryMedia(node, cleanUser, preferPhotoForMusicStories);
    if (candidate) out.push(candidate);
  }
  return out;
}

export interface AutoSaveDeps {
  downloadSingle: (req: DownloadRequest) => Promise<{
    ok: boolean;
    confirmed?: boolean;
    needsFolderPermission?: boolean;
    error?: string;
  }>;
  downloadBatch: (
    items: BatchDownloadItem[],
    category: string,
    reason: string,
    username: string,
    asZip: boolean,
    zipName: string,
    autoSaveItems: AutoSaveMetaItem[],
  ) => Promise<{
    ok: boolean;
    count?: number;
    confirmed?: boolean;
    needsFolderPermission?: boolean;
    error?: string;
  }>;
}

export async function needsImmediateAutoSaveRecheck(): Promise<boolean> {
  try {
    const settings = await loadSettings();
    if (!settings.downloads.autoSaveStories) return false;
    const ownerUserId = await getActiveOwnerUserId();
    const tracked = getTrackedUsersForAccount(settings.downloads, ownerUserId);
    if (tracked.length === 0) return false;
    const [statusMap, savedRows] = await Promise.all([
      getAutoSaveStatusMap(),
      getAutoSavedStories(500).catch(() => [] as AutoSavedStoryRecord[]),
    ]);
    const tz = settings.ux?.timeZone;
    const now = Date.now();
    for (const user of tracked) {
      const st = getAutoSaveStatus(statusMap, user, ownerUserId);
      if (
        !st ||
        st.lastResult === 'error' ||
        st.lastResult === 'needs_permission' ||
        st.lastResult === 'downloading'
      ) {
        return true;
      }
      if (!hasSavedStoryToday(savedRows, user, now, tz) && shouldCheckAccount(st.lastCheckedAt, now, false, AUTOSAVE_COOLDOWN_MS)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function runAutoSaveCheck(
  deps: AutoSaveDeps,
  options?: { usernames?: string[]; force?: boolean },
): Promise<AutoSaveRunResult> {
  if (inFlightRun) {
    return inFlightRun;
  }

  inFlightRun = (async () => {
    const settings = await loadSettings();
    const dl = settings.downloads;
    const ownerUserId = await getActiveOwnerUserId();
    const trackedAll = getTrackedUsersForAccount(dl, ownerUserId);
    const targets = options?.usernames?.length
      ? normalizeTrackedUsers(options.usernames)
      : trackedAll;

    if (!dl.autoSaveStories || targets.length === 0) {
      return {
        checked: 0,
        saved: 0,
        failed: 0,
        needsFolderPermission: false,
        pendingPermissionCount: 0,
        skipReason: !dl.autoSaveStories ? 'disabled' : 'no_targets',
        errors: {},
        statuses: await getAutoSaveStatusMap(),
      };
    }

    const sessionCookie = await chrome.cookies
      .get({ url: 'https://www.instagram.com/', name: 'sessionid' })
      .catch(() => null);
    if (!sessionCookie?.value) {
      return {
        checked: 0,
        saved: 0,
        failed: 0,
        needsFolderPermission: false,
        pendingPermissionCount: 0,
        skipReason: 'logged_out',
        errors: {},
        statuses: await getAutoSaveStatusMap(),
      };
    }

    const now = Date.now();
    let checked = 0;
    let saved = 0;
    let failed = 0;
    let needsFolderPermission = false;
    let pendingPermissionCount = 0;
    const errors: Record<string, string> = {};

    for (const user of targets) {
      const statusMap = await getAutoSaveStatusMap();
      const statusKey = getAutoSaveStatusKey(user, ownerUserId);
      const prevCheckedAt = ownerUserId
        ? statusMap[statusKey]?.lastCheckedAt
        : statusMap[statusKey]?.lastCheckedAt ?? statusMap[user]?.lastCheckedAt;
      if (
        !shouldCheckAccount(
          prevCheckedAt,
          now,
          Boolean(options?.force),
          AUTOSAVE_COOLDOWN_MS,
        )
      ) {
        continue;
      }

      checked += 1;
      try {
        const info = await resolveUserCached(user, ownerUserId, Boolean(options?.force));
        const isOwnAccount = Boolean(ownerUserId && info.userId === ownerUserId);
        if (info.isPrivate && !info.followedByViewer && info.privacyVerified && !isOwnAccount) {
          await updateAutoSaveAccountStatus(
            user,
            {
              userId: info.userId,
              lastResult: 'private_not_followed',
              lastError: undefined,
            },
            true,
            ownerUserId,
          );
          continue;
        }

        const stories = await fetchStoriesForUser(
          info.userId,
          user,
          // Always save real .mp4 videos in background auto-save (never downgrade to JPG thumbnail)
          false,
        );
        if (stories.length === 0) {
          await updateAutoSaveAccountStatus(
            user,
            {
              userId: info.userId,
              lastResult: 'no_stories',
              lastError: undefined,
            },
            true,
            ownerUserId,
          );
          continue;
        }

        const pending: AutoSaveCandidate[] = [];
        for (const s of stories) {
          if (!(await isStoryAutoSaved(s.storyId))) {
            pending.push(s);
          }
        }

        if (pending.length === 0) {
          await updateAutoSaveAccountStatus(
            user,
            {
              userId: info.userId,
              lastResult: 'up_to_date',
              lastError: undefined,
            },
            true,
            ownerUserId,
          );
          continue;
        }

        const category = buildAutoSaveCategory(user);
        if (pending.length === 1) {
          const s = pending[0]!;
          const res = await deps.downloadSingle({
            url: s.url,
            filename: s.filename,
            category,
            reason: 'Auto-saved story',
            mediaType: s.kind,
            username: user,
            autoSave: { storyId: s.storyId, username: user, mediaType: s.kind },
          });
          if (res.needsFolderPermission) {
            needsFolderPermission = true;
            pendingPermissionCount += 1;
            await updateAutoSaveAccountStatus(
              user,
              {
                userId: info.userId,
                lastResult: 'needs_permission',
                lastError: 'Click Allow to re-enable your download folder after browser restart.',
              },
              false,
              ownerUserId,
            );
            continue;
          }
          if (!res.ok) throw new Error(res.error || 'Download could not start');
          if (res.confirmed) {
            saved += 1;
            await updateAutoSaveAccountStatus(
              user,
              { userId: info.userId, lastResult: 'saved', lastSavedAt: Date.now(), lastError: undefined },
              true,
              ownerUserId,
            );
          } else {
            await updateAutoSaveAccountStatus(
              user,
              { userId: info.userId, lastResult: 'downloading', lastError: undefined },
              false,
              ownerUserId,
            );
          }
        } else {
          const batchRes = await deps.downloadBatch(
            pending.map((s) => ({
              url: s.url,
              filename: s.filename,
              kind: s.kind,
            })),
            category,
            'Auto-saved stories',
            user,
            dl.bundleCarouselAsZip,
            `${sanitizeFilename(user)}_stories_${formatShortDate(Date.now())}.zip`,
            pending.map((s) => ({ storyId: s.storyId, username: user, mediaType: s.kind })),
          );
          if (batchRes.needsFolderPermission) {
            needsFolderPermission = true;
            pendingPermissionCount += pending.length;
            await updateAutoSaveAccountStatus(
              user,
              {
                userId: info.userId,
                lastResult: 'needs_permission',
                lastError: 'Click Allow to re-enable your download folder after browser restart.',
              },
              false,
              ownerUserId,
            );
            continue;
          }
          if (!batchRes.ok) throw new Error(batchRes.error || 'Batch download could not start');
          if (batchRes.confirmed) {
            saved += batchRes.count ?? pending.length;
            await updateAutoSaveAccountStatus(
              user,
              { userId: info.userId, lastResult: 'saved', lastSavedAt: Date.now(), lastError: undefined },
              true,
              ownerUserId,
            );
          } else {
            await updateAutoSaveAccountStatus(
              user,
              { userId: info.userId, lastResult: 'downloading', lastError: undefined },
              false,
              ownerUserId,
            );
          }
        }
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        errors[user] = msg;
        await updateAutoSaveAccountStatus(
          user,
          {
            lastResult: 'error',
            lastError: msg,
          },
          false,
          ownerUserId,
        );
      }

      // Brief polite pause between accounts
      if (targets.length > 1) {
        await new Promise((r) => setTimeout(r, 900));
      }
    }

    const statuses = await getAutoSaveStatusMap();
    return { checked, saved, failed, needsFolderPermission, pendingPermissionCount, errors, statuses };
  })();

  try {
    return await inFlightRun;
  } finally {
    inFlightRun = null;
  }
}

export async function handlePassiveAutoSaveStory(
  deps: AutoSaveDeps,
  payload: {
    storyId: string;
    username: string;
    url: string;
    mediaType: 'image' | 'video';
    takenAt?: number;
  },
): Promise<{ ok: boolean; started?: boolean; needsFolderPermission?: boolean; error?: string }> {
  const settings = await loadSettings();
  const dl = settings.downloads;
  if (!dl.autoSaveStories) return { ok: true, started: false };
  const cleanUser = normalizeUsername(payload.username);
  const ownerUserId = await getActiveOwnerUserId();
  const tracked = getTrackedUsersForAccount(dl, ownerUserId);
  if (!cleanUser || !tracked.includes(cleanUser)) return { ok: true, started: false };

  const storyId = String(payload.storyId).split('_')[0] || payload.storyId;
  if (await isStoryAutoSaved(storyId)) return { ok: true, started: false };

  const res = await deps.downloadSingle({
    url: payload.url,
    filename: buildAutoSaveFilename(cleanUser, storyId, payload.url, payload.mediaType, payload.takenAt),
    category: buildAutoSaveCategory(cleanUser),
    reason: 'Auto-saved story',
    mediaType: payload.mediaType,
    username: cleanUser,
    autoSave: { storyId, username: cleanUser, mediaType: payload.mediaType },
  });
  if (res.needsFolderPermission) {
    await updateAutoSaveAccountStatus(
      cleanUser,
      {
        lastResult: 'needs_permission',
        lastError: 'Click Allow to re-enable your download folder after browser restart.',
      },
      false,
      ownerUserId,
    );
    return { ok: false, started: false, needsFolderPermission: true, error: res.error };
  }
  if (!res.ok) {
    await updateAutoSaveAccountStatus(
      cleanUser,
      {
        lastResult: 'error',
        lastError: res.error || 'Passive auto-save failed',
      },
      false,
      ownerUserId,
    );
    return { ok: false, started: false, error: res.error };
  }
  if (res.confirmed) {
    await updateAutoSaveAccountStatus(
      cleanUser,
      {
        lastResult: 'saved',
        lastSavedAt: Date.now(),
        lastError: undefined,
      },
      true,
      ownerUserId,
    );
  }
  return { ok: true, started: true };
}
