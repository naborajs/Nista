import {
  buildStructuredPath,
  formatTimestampForFile,
  guessExtension,
  sanitizeFilename,
} from './format.ts';
import type {
  AutoSaveAccountStatus,
  AutoSavedStoryRecord,
  DownloadSettings,
  StoryGqlTemplate,
} from './types.ts';

export const AUTOSAVE_COOLDOWN_MS = 10 * 60 * 1000;

export interface RawStoryNode {
  id?: string | number;
  pk?: string | number;
  pk_id?: string | number;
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
}

export interface AutoSaveCandidate {
  storyId: string;
  url: string;
  filename: string;
  kind: 'image' | 'video';
  takenAt?: number;
}

export function normalizeUsername(raw?: string | null): string {
  return (raw || '').trim().replace(/^@+/, '').trim().toLowerCase();
}

export function normalizeTrackedUsers(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const clean = normalizeUsername(raw);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function getAutoSaveStatusKey(username: string, ownerUserId?: string): string {
  const clean = normalizeUsername(username);
  return ownerUserId ? `${ownerUserId}:${clean}` : clean;
}

/**
 * Look up an account-scoped auto-save status without leaking legacy unscoped
 * status entries across different logged-in Instagram accounts.
 */
export function getAutoSaveStatus(
  statuses: Record<string, AutoSaveAccountStatus> | undefined,
  username: string,
  ownerUserId?: string,
): AutoSaveAccountStatus | undefined {
  if (!statuses) return undefined;
  const clean = normalizeUsername(username);
  if (ownerUserId) {
    return statuses[getAutoSaveStatusKey(clean, ownerUserId)];
  }
  return statuses[clean];
}

export function getTrackedUsersForAccount(
  downloads: Pick<DownloadSettings, 'autoSaveStoryUsers' | 'autoSaveStoryUsersByAccount'>,
  activeUserId?: string,
): string[] {
  const map = downloads.autoSaveStoryUsersByAccount;
  if (activeUserId && map) {
    if (Object.prototype.hasOwnProperty.call(map, activeUserId)) {
      return normalizeTrackedUsers(map[activeUserId]);
    }
    // Once per-account tracking exists for ANY account, never leak legacy global
    // `autoSaveStoryUsers` into another account that has not opted in.
    if (Object.keys(map).length > 0) {
      return [];
    }
  }
  return normalizeTrackedUsers(downloads.autoSaveStoryUsers);
}

export function setTrackedUsersForAccount(
  downloads: Pick<DownloadSettings, 'autoSaveStoryUsers' | 'autoSaveStoryUsersByAccount'>,
  activeUserId: string | undefined,
  users: string[],
): { autoSaveStoryUsers: string[]; autoSaveStoryUsersByAccount: Record<string, string[]> } {
  const cleanList = normalizeTrackedUsers(users);
  const nextMap: Record<string, string[]> = { ...(downloads.autoSaveStoryUsersByAccount ?? {}) };
  if (activeUserId) {
    nextMap[activeUserId] = cleanList;
    // Retire legacy global list once scoped per-account storage is written
    return {
      autoSaveStoryUsers: [],
      autoSaveStoryUsersByAccount: nextMap,
    };
  }
  return {
    autoSaveStoryUsers: cleanList,
    autoSaveStoryUsersByAccount: nextMap,
  };
}

export function countOtherTrackedAccounts(
  downloads: Pick<DownloadSettings, 'autoSaveStoryUsersByAccount'>,
  activeUserId?: string,
): { accountCount: number; totalUsers: number } {
  const map = downloads.autoSaveStoryUsersByAccount ?? {};
  let accountCount = 0;
  let totalUsers = 0;
  for (const [uid, list] of Object.entries(map)) {
    if (activeUserId && uid === activeUserId) continue;
    const clean = normalizeTrackedUsers(list);
    if (clean.length > 0) {
      accountCount += 1;
      totalUsers += clean.length;
    }
  }
  return { accountCount, totalUsers };
}

export function shouldCheckAccount(
  lastCheckedAt: number | undefined,
  now: number,
  force = false,
  cooldownMs = AUTOSAVE_COOLDOWN_MS,
): boolean {
  if (force) return true;
  if (!lastCheckedAt || !Number.isFinite(lastCheckedAt)) return true;
  return now - lastCheckedAt >= cooldownMs;
}

function pickBestCandidate(
  list?: Array<{ url?: string; width?: number; height?: number }>,
): string | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  let bestUrl: string | undefined;
  let bestScore = -1;
  for (const item of list) {
    if (!item?.url) continue;
    const score = (item.width || 0) * (item.height || 0);
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = item.url;
    }
  }
  return bestUrl;
}

export function isMusicPhotoStory(node: RawStoryNode): boolean {
  // Real videos (media_type === 2) must NEVER be downgraded to JPG thumbnails
  if (node.media_type === 2) return false;
  return Boolean(
    node.media_type === 1 &&
      ((Array.isArray(node.story_music_stickers) && node.story_music_stickers.length > 0) ||
        node.music_metadata ||
        node.has_audio),
  );
}

export function buildAutoSaveFilename(
  username: string,
  storyId: string,
  mediaUrl: string,
  mediaType: 'image' | 'video',
  takenAtMs?: number,
): string {
  const safeUser = sanitizeFilename(normalizeUsername(username) || 'instagram');
  const tsTag = formatTimestampForFile(takenAtMs || Date.now());
  const ext = guessExtension(mediaUrl, mediaType);
  return `${safeUser}_${tsTag}_auto_story_${storyId}.${ext}`;
}

export function buildAutoSaveCategory(username: string): string {
  return buildStructuredPath('Stories', normalizeUsername(username), 'AutoSaved');
}

function pickBestVideoUrl(node: RawStoryNode): string | undefined {
  const fromVersions = pickBestCandidate(node.video_versions);
  if (fromVersions) return fromVersions;
  if (Array.isArray(node.video_resources) && node.video_resources.length > 0) {
    const mapped = node.video_resources.map((r) => ({
      url: r?.url || r?.src,
      width: r?.width ?? r?.config_width,
      height: r?.height ?? r?.config_height,
    }));
    const fromRes = pickBestCandidate(mapped);
    if (fromRes) return fromRes;
  }
  if (typeof node.video_url === 'string' && /^https?:\/\//i.test(node.video_url)) {
    return node.video_url;
  }
  if (typeof node.playable_url === 'string' && /^https?:\/\//i.test(node.playable_url)) {
    return node.playable_url;
  }
  return undefined;
}

export function selectBestStoryMedia(
  node: RawStoryNode,
  username: string,
  preferPhotoForMusicStories: boolean,
): AutoSaveCandidate | null {
  const rawId = String(node.pk || node.pk_id || node.id || node.code || '');
  const storyId = rawId.split('_')[0] || rawId;
  if (!storyId) return null;

  const imgUrl = pickBestCandidate(node.image_versions2?.candidates);
  const vidUrl = pickBestVideoUrl(node);
  const takenAt = node.taken_at ? node.taken_at * 1000 : undefined;
  const musicPhoto = isMusicPhotoStory(node);

  if (preferPhotoForMusicStories && node.media_type === 1 && musicPhoto && imgUrl) {
    return {
      storyId,
      url: imgUrl,
      kind: 'image',
      takenAt,
      filename: buildAutoSaveFilename(username, storyId, imgUrl, 'image', takenAt),
    };
  }
  if (vidUrl) {
    return {
      storyId,
      url: vidUrl,
      kind: 'video',
      takenAt,
      filename: buildAutoSaveFilename(username, storyId, vidUrl, 'video', takenAt),
    };
  }
  if (imgUrl) {
    return {
      storyId,
      url: imgUrl,
      kind: 'image',
      takenAt,
      filename: buildAutoSaveFilename(username, storyId, imgUrl, 'image', takenAt),
    };
  }
  return null;
}

export function nextStatusAfterCheck(
  prev: AutoSaveAccountStatus | undefined,
  update: Partial<AutoSaveAccountStatus> & { username: string },
  succeeded: boolean,
): AutoSaveAccountStatus {
  const cleanUser = normalizeUsername(update.username);
  return {
    ...(prev || { username: cleanUser }),
    ...update,
    username: cleanUser,
    // Crucial: do NOT advance lastCheckedAt when a fetch errored so the next poll retries automatically!
    lastCheckedAt: succeeded ? (update.lastCheckedAt ?? Date.now()) : prev?.lastCheckedAt,
  };
}

export function hasSavedStoryToday(
  savedRecords: AutoSavedStoryRecord[],
  username: string,
  nowMs = Date.now(),
  timeZone?: string,
): boolean {
  return countSavedStoriesToday(savedRecords, username, nowMs, timeZone) > 0;
}

function getLocalDayKey(ms: number, timeZone?: string): string {
  try {
    const tz = timeZone && timeZone !== 'auto' ? timeZone : undefined;
    const fmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(tz ? { timeZone: tz } : {}),
    });
    return fmt.format(new Date(ms));
  } catch {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

export function countSavedStoriesToday(
  savedRecords: AutoSavedStoryRecord[],
  username: string,
  nowMs = Date.now(),
  timeZone?: string,
): number {
  const clean = normalizeUsername(username);
  const todayKey = getLocalDayKey(nowMs, timeZone);
  let count = 0;
  for (const rec of savedRecords) {
    if (normalizeUsername(rec.username) !== clean) continue;
    if (getLocalDayKey(rec.savedAt, timeZone) === todayKey) count += 1;
  }
  return count;
}

export function formatAutoSaveStatusLine(
  status: AutoSaveAccountStatus | undefined,
  savedRecords: AutoSavedStoryRecord[],
  username: string,
  timeZone?: string,
  nowMs = Date.now(),
): string {
  const clean = normalizeUsername(username);
  const totalCount = savedRecords.filter((r) => normalizeUsername(r.username) === clean).length;
  const todayCount = countSavedStoriesToday(savedRecords, clean, nowMs, timeZone);
  const savedLabel = todayCount > 0 ? `${todayCount} today (${totalCount} total)` : `${totalCount} saved`;
  if (!status) return `${savedLabel} · pending first check`;
  if (status.lastResult === 'needs_permission') {
    return `${savedLabel} · allow download folder to save silently`;
  }
  if (status.lastResult === 'downloading') {
    return `${savedLabel} · downloading…`;
  }
  if (status.lastResult === 'private_not_followed') {
    return `${savedLabel} · private (follow account first)`;
  }
  if (status.lastResult === 'error') {
    return `${savedLabel} · error: ${status.lastError || 'check failed'} (will retry)`;
  }
  if (status.lastResult === 'no_stories') {
    return `${savedLabel} · no active stories`;
  }
  if (status.lastResult === 'up_to_date') {
    return todayCount > 0 ? `${savedLabel} · today's stories saved` : `${savedLabel} · up to date`;
  }
  if (status.lastResult === 'saved') {
    return `${savedLabel} · downloaded new story`;
  }
  return savedLabel;
}

/**
 * Extract `is_private` scoped specifically to the target username/object in profile HTML,
 * avoiding false positives from suggested users or unrelated embedded JSON blobs.
 */
export function extractIsPrivateForUser(
  html: string,
  username: string,
): boolean | undefined {
  if (!html) return undefined;
  const clean = normalizeUsername(username);
  if (!clean) return undefined;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const nearAfter = new RegExp(
    `"username"\\s*:\\s*"${escaped}"[\\s\\S]{0,280}?"is_private"\\s*:\\s*(true|false)`,
    'i',
  );
  const m1 = html.match(nearAfter);
  if (m1?.[1]) return m1[1].toLowerCase() === 'true';
  const nearBefore = new RegExp(
    `"is_private"\\s*:\\s*(true|false)[\\s\\S]{0,280}?"username"\\s*:\\s*"${escaped}"`,
    'i',
  );
  const m2 = html.match(nearBefore);
  if (m2?.[1]) return m2[1].toLowerCase() === 'true';
  return undefined;
}

export function computeJazoest(token: string): string {
  let sum = 0;
  for (let i = 0; i < token.length; i += 1) {
    sum += token.charCodeAt(i);
  }
  return `2${sum}`;
}

function hasStoryNodeMedia(obj: Record<string, unknown>): boolean {
  return Boolean(
    (obj.image_versions2 && typeof obj.image_versions2 === 'object') ||
      (Array.isArray(obj.video_versions) && obj.video_versions.length > 0) ||
      (Array.isArray(obj.video_resources) && obj.video_resources.length > 0) ||
      typeof obj.video_url === 'string' ||
      typeof obj.playable_url === 'string',
  );
}

function getReelContainerEntries(container: unknown): Record<string, unknown>[] {
  if (!container || typeof container !== 'object') return [];
  if (Array.isArray(container)) {
    return container.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  const c = container as Record<string, unknown>;
  const out: Record<string, unknown>[] = [];
  if (Array.isArray(c.reels_media)) {
    for (const r of c.reels_media) {
      if (r && typeof r === 'object') out.push(r as Record<string, unknown>);
    }
  }
  if (Array.isArray(c.edges)) {
    for (const e of c.edges) {
      const n = (e as Record<string, unknown> | null)?.node;
      if (n && typeof n === 'object') out.push(n as Record<string, unknown>);
    }
  }
  if (Array.isArray(c.items)) {
    out.push(c);
  }
  if (c.reel && typeof c.reel === 'object') {
    out.push(c.reel as Record<string, unknown>);
  }
  if (c.reels && typeof c.reels === 'object' && !Array.isArray(c.reels)) {
    for (const r of Object.values(c.reels as Record<string, unknown>)) {
      if (r && typeof r === 'object') out.push(r as Record<string, unknown>);
    }
  }
  if (c.tray && Array.isArray(c.tray)) {
    for (const r of c.tray) {
      if (r && typeof r === 'object') out.push(r as Record<string, unknown>);
    }
  }
  return out;
}

function matchesStoryOwner(
  reelObj: Record<string, unknown>,
  cleanUser: string,
  targetUserId?: string,
): boolean {
  if (/^highlight:/i.test(String(reelObj.id || ''))) return false;
  const owner = reelObj.user as Record<string, unknown> | undefined;
  const rawOwnerId = String(owner?.pk || owner?.pk_id || owner?.id || reelObj.id || '')
    .replace(/^reel:/i, '')
    .split('_')[0];
  const ownerUser = normalizeUsername(typeof owner?.username === 'string' ? owner.username : undefined);
  if (targetUserId && rawOwnerId && /^\d+$/.test(rawOwnerId) && rawOwnerId !== targetUserId) {
    return false;
  }
  if (cleanUser && ownerUser && ownerUser !== cleanUser) {
    return false;
  }
  return true;
}

function pushStoryItemsFromList(
  items: unknown[],
  out: RawStoryNode[],
  seen: Set<string>,
): void {
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const raw = it as Record<string, unknown>;
    const rec =
      raw.node && typeof raw.node === 'object'
        ? (raw.node as Record<string, unknown>)
        : raw;
    if (!hasStoryNodeMedia(rec)) continue;
    const rawId = String(rec.pk || rec.pk_id || rec.id || '').split('_')[0];
    if (!rawId || seen.has(rawId)) continue;
    seen.add(rawId);
    out.push(rec as RawStoryNode);
  }
}

const REEL_CONTAINER_KEYS = new Set([
  'xdt_api__v1__feed__reels_media',
  'xdt_api__v1__feed__reels_media__connection',
  'xdt_api__v1__feed__reels_media_stream',
  'xdt_api__v1__feed__user__story',
  'reel_media',
  'reels_media',
  'story_feed_items',
  'reel',
]);

function collectStoryNodesDeep(
  value: unknown,
  out: RawStoryNode[],
  seen: Set<string>,
  depth = 0,
  cleanUser = '',
  targetUserId?: string,
): void {
  if (!value || depth > 14 || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectStoryNodesDeep(item, out, seen, depth + 1, cleanUser, targetUserId);
    return;
  }
  const obj = value as Record<string, unknown>;
  const hasMedia = hasStoryNodeMedia(obj);
  const isStoryLike = Boolean(obj.expiring_at || obj.product_type === 'story' || obj.story_music_stickers);
  if (hasMedia && isStoryLike) {
    if ((!cleanUser && !targetUserId) || matchesStoryOwner(obj, cleanUser, targetUserId)) {
      const rawId = String(obj.pk || obj.pk_id || obj.id || '').split('_')[0];
      if (rawId && !seen.has(rawId)) {
        seen.add(rawId);
        out.push(obj as RawStoryNode);
      }
    }
  }
  // If this object itself looks like a reel owned by another user or a highlight, never descend into its items!
  if (
    Array.isArray(obj.items) &&
    (obj.user || /^highlight:/i.test(String(obj.id || ''))) &&
    !matchesStoryOwner(obj, cleanUser, targetUserId)
  ) {
    return;
  }
  // Descend into known reel container items directly even when expiring_at is omitted,
  // and skip generic recursion into those handled container keys so rejected owners never leak!
  for (const [key, val] of Object.entries(obj)) {
    if (!val || typeof val !== 'object') continue;
    if (REEL_CONTAINER_KEYS.has(key)) {
      const entries = getReelContainerEntries(val);
      for (const entry of entries) {
        if (!matchesStoryOwner(entry, cleanUser, targetUserId)) continue;
        if (Array.isArray(entry.items)) {
          pushStoryItemsFromList(entry.items, out, seen);
        }
      }
      continue;
    }
    collectStoryNodesDeep(val, out, seen, depth + 1, cleanUser, targetUserId);
  }
}

export function extractStoriesFromHtml(
  html: string,
  username: string,
  preferPhotoForMusicStories: boolean,
  targetUserId?: string,
): AutoSaveCandidate[] {
  const cleanUser = normalizeUsername(username);
  const nodes: RawStoryNode[] = [];
  const seen = new Set<string>();
  const scriptRe = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    const raw = match[1];
    if (
      !raw ||
      (!raw.includes('image_versions2') &&
        !raw.includes('video_versions') &&
        !raw.includes('video_resources') &&
        !raw.includes('playable_url') &&
        !raw.includes('video_url'))
    ) {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      collectStoryNodesDeep(parsed, nodes, seen, 0, cleanUser, targetUserId);
    } catch {
      // skip non-JSON script chunk
    }
  }
  const out: AutoSaveCandidate[] = [];
  for (const node of nodes) {
    const c = selectBestStoryMedia(node, cleanUser || username, preferPhotoForMusicStories);
    if (c) out.push(c);
  }
  return out;
}

const GQL_SAFE_FORM_KEYS = [
  'fb_api_caller_class',
  'fb_api_req_friendly_name',
  'server_timestamps',
  'av',
  '__aaid',
  '__user',
  '__a',
  '__req',
  '__hs',
  '__ccg',
  '__rev',
  '__s',
  '__hsi',
  '__dyn',
  '__csr',
  '__comet_req',
  'dpr',
  'jazoest',
  '__spin_r',
  '__spin_b',
  '__spin_t',
  'fb_dtsg',
  'lsd',
] as const;

export function buildStoryGqlTemplateFromRequest(
  url: string,
  bodyText: string,
  responseText: string,
): StoryGqlTemplate | null {
  if (!url || !responseText) return null;
  if (!/\/graphql/i.test(url)) return null;
  if (
    !responseText.includes('reels_media') &&
    !responseText.includes('xdt_api__v1__feed__user__story') &&
    !responseText.includes('reel_media') &&
    !responseText.includes('story_feed_items')
  ) {
    return null;
  }
  if (
    !responseText.includes('image_versions2') &&
    !responseText.includes('video_versions') &&
    !responseText.includes('video_resources') &&
    !responseText.includes('playable_url') &&
    !responseText.includes('video_url')
  ) {
    return null;
  }

  let params: URLSearchParams;
  try {
    const trimmedBody = (bodyText || '').trim();
    if (trimmedBody && (trimmedBody.startsWith('{') || trimmedBody.startsWith('[')) && trimmedBody.includes('"doc_id"')) {
      const parsedBody = JSON.parse(trimmedBody) as unknown;
      const candidateObj = Array.isArray(parsedBody)
        ? (parsedBody.find(
            (entry) =>
              entry &&
              typeof entry === 'object' &&
              typeof (entry as Record<string, unknown>).doc_id !== 'undefined',
          ) as Record<string, unknown> | undefined)
        : (parsedBody as Record<string, unknown>);
      if (!candidateObj || typeof candidateObj !== 'object') return null;
      params = new URLSearchParams();
      if (candidateObj.doc_id !== undefined && candidateObj.doc_id !== null) {
        params.set('doc_id', String(candidateObj.doc_id));
      }
      if (candidateObj.variables !== undefined && candidateObj.variables !== null) {
        params.set(
          'variables',
          typeof candidateObj.variables === 'string'
            ? candidateObj.variables
            : JSON.stringify(candidateObj.variables),
        );
      }
      for (const key of GQL_SAFE_FORM_KEYS) {
        const val = candidateObj[key];
        if (typeof val === 'string' && val) params.set(key, val);
      }
    } else if (bodyText && bodyText.includes('doc_id=')) {
      params = new URLSearchParams(bodyText);
    } else {
      const parsedUrl = new URL(url, 'https://www.instagram.com');
      params = new URLSearchParams(parsedUrl.search);
    }
  } catch {
    return null;
  }

  const docId = (params.get('doc_id') || '').trim();
  if (!/^\d{6,}$/.test(docId)) return null;

  const friendlyName = (params.get('fb_api_req_friendly_name') || '').trim() || undefined;
  if (friendlyName && /(?:Mutation|Seen|Like|Reply|Send|Mark)/i.test(friendlyName)) {
    return null;
  }

  const rawVars = params.get('variables');
  if (!rawVars) return null;
  let vars: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawVars) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    vars = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  let targetKey: StoryGqlTemplate['targetKey'] | null = null;
  const candidateKeys: StoryGqlTemplate['targetKey'][] = [
    'reel_ids_arr',
    'reel_ids',
    'initial_reel_id',
    'reel_id',
  ];
  for (const k of candidateKeys) {
    if (k in vars) {
      targetKey = k;
      break;
    }
  }
  if (!targetKey) return null;

  // Reject highlight-only queries when we need user story queries (unless it's reel_ids_arr with numeric IDs)
  const val = vars[targetKey];
  if (typeof val === 'string' && val.startsWith('highlight:')) return null;
  if (Array.isArray(val) && val.length > 0 && val.every((x) => typeof x === 'string' && x.startsWith('highlight:'))) {
    return null;
  }

  const extraFields: Record<string, string> = {};
  for (const key of GQL_SAFE_FORM_KEYS) {
    const v = params.get(key);
    if (v !== null && v !== '') {
      extraFields[key] = v;
    }
  }

  let endpoint = 'https://www.instagram.com/api/graphql';
  try {
    const parsedUrl = new URL(url, 'https://www.instagram.com');
    endpoint = `${parsedUrl.origin}${parsedUrl.pathname}`;
  } catch {
    // keep default
  }

  return {
    endpoint,
    docId,
    friendlyName,
    variablesTemplate: vars,
    targetKey,
    extraFields,
    capturedAt: Date.now(),
  };
}

const STALE_GQL_KEYS = new Set([
  'fb_dtsg',
  'lsd',
  'jazoest',
  '__rev',
  '__spin_r',
  '__spin_t',
  '__hsi',
  '__s',
  '__dyn',
  '__csr',
  '__req',
]);

export function buildStoryGqlRequestBody(
  template: StoryGqlTemplate,
  userId: string,
  overrides?: { fbDtsg?: string; lsd?: string; stripStaleTokens?: boolean },
): string {
  const vars: Record<string, unknown> = { ...template.variablesTemplate };
  const isArrayKey = template.targetKey === 'reel_ids_arr' || template.targetKey === 'reel_ids';
  vars[template.targetKey] = isArrayKey ? [userId] : userId;

  // Keep secondary reel ID keys aligned so Instagram doesn't return another user's story
  if ('initial_reel_id' in vars) vars.initial_reel_id = userId;
  if ('reel_id' in vars) vars.reel_id = userId;
  if ('reel_ids' in vars && (Array.isArray(vars.reel_ids) || vars.reel_ids === null)) {
    vars.reel_ids = [userId];
  }
  if ('reel_ids_arr' in vars && (Array.isArray(vars.reel_ids_arr) || vars.reel_ids_arr === null)) {
    vars.reel_ids_arr = [userId];
  }
  if ('first' in vars && typeof vars.first === 'number') vars.first = 1;
  if ('after' in vars) vars.after = null;
  if ('before' in vars) vars.before = null;

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(template.extraFields)) {
    if (overrides?.stripStaleTokens && STALE_GQL_KEYS.has(k)) {
      continue;
    }
    params.set(k, v);
  }
  if (overrides?.fbDtsg) {
    params.set('fb_dtsg', overrides.fbDtsg);
    params.set('jazoest', computeJazoest(overrides.fbDtsg));
  }
  if (overrides?.lsd) params.set('lsd', overrides.lsd);
  params.set('doc_id', template.docId);
  params.set('variables', JSON.stringify(vars));
  return params.toString();
}

export function extractStoriesFromGraphql(
  json: unknown,
  username: string,
  preferPhotoForMusicStories: boolean,
  targetUserId?: string,
): AutoSaveCandidate[] {
  if (!json || typeof json !== 'object') return [];
  const cleanUser = normalizeUsername(username);
  const nodes: RawStoryNode[] = [];
  const seen = new Set<string>();

  const pushItems = (reelObj: Record<string, unknown>) => {
    if (!matchesStoryOwner(reelObj, cleanUser, targetUserId)) return;
    if (Array.isArray(reelObj.items)) {
      pushStoryItemsFromList(reelObj.items, nodes, seen);
    }
  };

  const walk = (val: unknown, depth = 0) => {
    if (!val || depth > 12 || typeof val !== 'object') return;
    if (Array.isArray(val)) {
      for (const item of val) walk(item, depth + 1);
      return;
    }
    const obj = val as Record<string, unknown>;
    const containers = [
      obj.xdt_api__v1__feed__reels_media,
      obj.xdt_api__v1__feed__reels_media__connection,
      obj.xdt_api__v1__feed__reels_media_stream,
      obj.xdt_api__v1__feed__user__story,
      obj.reel_media,
      obj.reels_media,
      obj.story_feed_items,
    ];
    for (const container of containers) {
      if (!container || typeof container !== 'object') continue;
      for (const entry of getReelContainerEntries(container)) {
        pushItems(entry);
      }
    }
    if (obj.reels && typeof obj.reels === 'object' && !Array.isArray(obj.reels)) {
      for (const entry of Object.values(obj.reels as Record<string, unknown>)) {
        if (entry && typeof entry === 'object') pushItems(entry as Record<string, unknown>);
      }
    }
    if (obj.reel && typeof obj.reel === 'object') {
      pushItems(obj.reel as Record<string, unknown>);
    }
    for (const next of Object.values(obj)) {
      if (next && typeof next === 'object') walk(next, depth + 1);
    }
  };

  walk(json);
  const out: AutoSaveCandidate[] = [];
  for (const node of nodes) {
    const c = selectBestStoryMedia(node, cleanUser || username, preferPhotoForMusicStories);
    if (c) out.push(c);
  }
  return out;
}
