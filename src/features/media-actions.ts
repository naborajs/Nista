import {
  buildStructuredPath,
  extractShortcodeFromPath,
  formatShortDate,
  formatTimestampForFile,
  getActiveIgUserIdFromCookie,
  guessExtension,
  pickBestSrcset,
  sanitizeFilename,
} from '../shared/format';
import {
  getLatestMediaMetaForUser,
  getMediaMeta,
  isItemPinned,
  removePinnedItem,
  upsertPinnedItem,
} from '../storage/db';
import { emitIsoToMain, onMainToIso } from '../shared/bridge';
import { safeSendBg } from '../shared/runtime';
import type { BatchDownloadItem, BgMessage, MediaMeta, PinnedItem } from '../shared/types';
import { acquireBulkDownloadDirectory, saveBatchToDirectoryHandle } from './folder-writer';
import { resolveProfileInfo } from './profile-downloader';

function queryMainWorldActiveMedia(
  isStory: boolean,
  targetMediaId?: string,
  timeoutMs = 120,
): Promise<{ videoUrl?: string; imageUrl?: string; userId?: string; mediaId?: string }> {
  return new Promise((resolve) => {
    const reqId = `rm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;
    const done = (val: { videoUrl?: string; imageUrl?: string; userId?: string; mediaId?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      off();
      resolve(val);
    };
    const off = onMainToIso((ev) => {
      if (ev.kind === 'resolved_active_media' && ev.reqId === reqId) {
        done({
          videoUrl: ev.videoUrl,
          imageUrl: ev.imageUrl,
          userId: ev.userId,
          mediaId: ev.mediaId,
        });
      }
    });
    const timer = window.setTimeout(() => done({}), timeoutMs);
    emitIsoToMain({ kind: 'resolve_active_media', reqId, isStory, targetMediaId });
  });
}

const IG_SHORTCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const STORY_USER_ID_CACHE = new Map<string, string>();
const DIRECT_MEDIA_CACHE = new Map<string, { videoUrl?: string; imageUrl?: string; at: number }>();

function getIgCsrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return m?.[1] ? decodeURIComponent(m[1]) : '';
}

function igFetchHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    accept: '*/*',
    'x-ig-app-id': '936619743392459',
    'x-asbd-id': '129477',
    'x-requested-with': 'XMLHttpRequest',
  };
  try {
    const claim = sessionStorage.getItem('www-claim-v2');
    if (claim) h['x-ig-www-claim'] = claim;
  } catch {
    // ignore storage errors
  }
  const csrf = getIgCsrfToken();
  if (csrf) h['x-csrftoken'] = csrf;
  return h;
}

export function shortcodeToMediaId(shortcode?: string): string | null {
  if (!shortcode || !/^[A-Za-z0-9_-]{6,20}$/.test(shortcode)) return null;
  let id = 0n;
  for (const ch of shortcode) {
    const idx = IG_SHORTCODE_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    id = id * 64n + BigInt(idx);
  }
  return id > 0n ? id.toString() : null;
}

interface RawBestMediaNode {
  id?: string | number;
  pk?: string | number;
  video_duration?: number;
  image_versions2?: { candidates?: Array<{ url?: string; width?: number; height?: number }> };
  video_versions?: Array<{ url?: string; width?: number; height?: number }>;
  carousel_media?: RawBestMediaNode[];
}

function pickMaxCandidateUrl(
  list?: Array<{ url?: string; width?: number; height?: number }>,
): string | undefined {
  if (!Array.isArray(list) || !list.length) return undefined;
  let bestUrl: string | undefined;
  let bestScore = -1;
  let bestWidth = -1;
  for (const item of list) {
    if (!item?.url || !isNonBlobHttpUrl(item.url)) continue;
    const w = item.width || 0;
    const h = item.height || 0;
    const score = w * h || 1;
    if (score > bestScore || (score === bestScore && w > bestWidth)) {
      bestScore = score;
      bestWidth = w;
      bestUrl = item.url;
    }
  }
  return bestUrl;
}

function detectActiveStoryIndex(totalCount: number): number {
  if (totalCount <= 1) return 0;
  // Find Instagram's row of thin horizontal progress bars matching totalCount
  const candidates = Array.from(document.querySelectorAll('div, section'));
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.children.length !== totalCount) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 180 || r.height > 20 || r.top < 0 || r.top > 180) continue;
    const kids = Array.from(el.children) as HTMLElement[];
    const allThin = kids.every((k) => {
      const kr = k.getBoundingClientRect();
      return kr.height > 0 && kr.height <= 8 && kr.width >= 4;
    });
    if (!allThin) continue;

    // Active segment is the first bar whose inner fill width is strictly between 0% and 100%,
    // or the first bar not yet at ~100%.
    let firstIncomplete = -1;
    for (let i = 0; i < kids.length; i += 1) {
      const bar = kids[i]!;
      const barW = bar.getBoundingClientRect().width;
      const fill = bar.firstElementChild as HTMLElement | null;
      const fillW = fill ? fill.getBoundingClientRect().width : 0;
      const pct = barW > 0 ? fillW / barW : 0;
      if (pct > 0.01 && pct < 0.995) return i;
      if (pct < 0.995 && firstIncomplete < 0) firstIncomplete = i;
    }
    return firstIncomplete >= 0 ? firstIncomplete : 0;
  }
  return 0;
}

// Fetch progressive fbcdn.net .mp4 and max-res image URLs via 3 tiers:
// 1. Live MAIN-world React Fiber (1ms, zero network, works on blob: & /stories/{username}/ with no ID!)
// 2. Harvested IndexedDB media_meta for that username
// 3. On-demand IG API fetch (/feed/reels_media/ incl. highlights, or /media/{id}/info/) — NEVER sends seen receipt!
export async function fetchDirectMediaUrlOnDemand(
  ctx: ActiveMediaContext,
  preferredVideo?: HTMLVideoElement | null,
): Promise<{ videoUrl?: string; imageUrl?: string; reason?: string }> {
  const highlightMatch = location.pathname.match(/^\/stories\/highlights\/([0-9]+)\/?/i);
  const storyMatch = highlightMatch
    ? null
    : location.pathname.match(/^\/stories\/([A-Za-z0-9._]+)(?:\/([0-9]+))?/i);
  const isStory = ctx.isStory || Boolean(storyMatch) || Boolean(highlightMatch);
  const targetStoryId =
    storyMatch?.[2] || (/^\d{10,}$/.test(ctx.key) ? ctx.key : undefined);

  // Tier 0: Exact primary-key lookup in harvested media_meta (0.5ms, impossible to return wrong media!)
  if (isStory && targetStoryId) {
    const exactMeta = await getMediaMeta(targetStoryId).catch(() => undefined);
    if (exactMeta?.videoUrl) {
      return { videoUrl: exactMeta.videoUrl, imageUrl: exactMeta.imageUrl };
    }
    if (exactMeta?.imageUrl && !preferredVideo) {
      return { imageUrl: exactMeta.imageUrl };
    }
  }

  // Tier 1: live React Fiber in MAIN world (strictly matched by targetStoryId or Story context!)
  const fiberHit = await queryMainWorldActiveMedia(isStory, targetStoryId);
  if (fiberHit.videoUrl) {
    DIRECT_MEDIA_CACHE.set(
      isStory
        ? `story_live:${location.pathname}:${preferredVideo?.duration ? Math.round(preferredVideo.duration) : 0}`
        : `media:${ctx.key}:${ctx.currentSlideIndex}`,
      { videoUrl: fiberHit.videoUrl, imageUrl: fiberHit.imageUrl, at: Date.now() },
    );
    return { videoUrl: fiberHit.videoUrl, imageUrl: fiberHit.imageUrl };
  }
  if (fiberHit.imageUrl && !preferredVideo) {
    return { imageUrl: fiberHit.imageUrl };
  }

  // Tier 2: harvested IndexedDB media_meta by username (userId always usable; media URL ONLY if exact story ID matches!)
  const username = (storyMatch?.[1] || ctx.username || '').replace(/^@/, '').trim();
  const dbHint =
    isStory && username && username.toLowerCase() !== 'highlights'
      ? await getLatestMediaMetaForUser(username, { storyOnly: true }).catch(() => undefined)
      : undefined;
  const dbHintMatches = Boolean(dbHint && (!targetStoryId || dbHint.key === targetStoryId));
  const safeDbVideo = dbHintMatches ? dbHint?.videoUrl : undefined;
  const safeDbImage = dbHintMatches ? dbHint?.imageUrl : undefined;

  const cacheKey = isStory
    ? highlightMatch
      ? `hl:${highlightMatch[1]}:${targetStoryId || 'active'}`
      : `story:${username.toLowerCase()}:${targetStoryId || 'active'}:${preferredVideo?.duration ? Math.round(preferredVideo.duration) : 0}`
    : `media:${ctx.key}:${ctx.currentSlideIndex}`;
  const cached = DIRECT_MEDIA_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000 && (cached.videoUrl || cached.imageUrl)) {
    return { videoUrl: cached.videoUrl, imageUrl: cached.imageUrl };
  }

  try {
    if (isStory) {
      // Tier 3A (BEST & fastest): Direct /api/v1/media/{storyId}/info/ — works even when reels_media returns HTTP 500!
      if (targetStoryId) {
        const mediaInfoRes = await fetch(
          `https://www.instagram.com/api/v1/media/${encodeURIComponent(targetStoryId)}/info/`,
          { credentials: 'include', headers: igFetchHeaders() },
        ).catch(() => null);
        if (mediaInfoRes?.ok) {
          const mediaJson = (await mediaInfoRes.json().catch(() => null)) as {
            items?: RawBestMediaNode[];
          } | null;
          const node = mediaJson?.items?.[0];
          const out = {
            videoUrl: pickMaxCandidateUrl(node?.video_versions),
            imageUrl: pickMaxCandidateUrl(node?.image_versions2?.candidates),
          };
          if (out.videoUrl || out.imageUrl) {
            DIRECT_MEDIA_CACHE.set(cacheKey, { ...out, at: Date.now() });
            return out;
          }
        }
      }

      let reelId: string | undefined;
      if (highlightMatch?.[1]) {
        reelId = `highlight:${highlightMatch[1]}`;
      } else {
        if (!username) {
          return {
            imageUrl: fiberHit.imageUrl || safeDbImage,
            reason: 'Could not determine Story username from URL.',
          };
        }
        reelId =
          fiberHit.userId ||
          dbHint?.userId ||
          STORY_USER_ID_CACHE.get(username.toLowerCase());
        if (!reelId) {
          const info = await resolveProfileInfo(username).catch(() => null);
          if (info?.userId) {
            reelId = info.userId;
            STORY_USER_ID_CACHE.set(username.toLowerCase(), reelId);
          }
        }
      }

      if (!reelId) {
        if (safeDbVideo || fiberHit.imageUrl || safeDbImage) {
          return {
            videoUrl: safeDbVideo,
            imageUrl: fiberHit.imageUrl || safeDbImage,
          };
        }
        return { reason: `Could not resolve Instagram user ID for @${username}.` };
      }

      // Tier 3B: Try /api/v1/feed/user/{userId}/story/ (often succeeds when reels_media 500s!) then /reels_media/
      let items: RawBestMediaNode[] = [];
      let lastStatus = 0;

      if (!highlightMatch?.[1]) {
        const userStoryRes = await fetch(
          `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(reelId)}/story/`,
          { credentials: 'include', headers: igFetchHeaders() },
        ).catch(() => null);
        if (userStoryRes?.ok) {
          const j = (await userStoryRes.json().catch(() => null)) as {
            reel?: { items?: RawBestMediaNode[] };
          } | null;
          items = j?.reel?.items || [];
        } else if (userStoryRes) {
          lastStatus = userStoryRes.status;
        }
      }

      if (!items.length) {
        const res = await fetch(
          `https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(reelId)}`,
          { credentials: 'include', headers: igFetchHeaders() },
        ).catch(() => null);
        if (res?.ok) {
          const json = (await res.json().catch(() => null)) as {
            reels?: Record<string, { items?: RawBestMediaNode[] }>;
            reels_media?: Array<{ items?: RawBestMediaNode[] }>;
            reel?: { items?: RawBestMediaNode[] };
          } | null;
          items =
            json?.reels?.[reelId]?.items ||
            json?.reels_media?.[0]?.items ||
            json?.reel?.items ||
            [];
        } else if (res) {
          lastStatus = res.status;
        }
      }

      if (!items.length) {
        // Fallback: try POST /api/v1/feed/reels_media/ (matches newer IG Web mobile/web endpoint)
        const postRes = await fetch('https://www.instagram.com/api/v1/feed/reels_media/', {
          method: 'POST',
          credentials: 'include',
          headers: {
            ...igFetchHeaders(),
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ reel_ids: reelId }).toString(),
        }).catch(() => null);
        if (postRes?.ok) {
          const json = (await postRes.json().catch(() => null)) as {
            reels?: Record<string, { items?: RawBestMediaNode[] }>;
            reels_media?: Array<{ items?: RawBestMediaNode[] }>;
            reel?: { items?: RawBestMediaNode[] };
          } | null;
          items =
            json?.reels?.[reelId]?.items ||
            json?.reels_media?.[0]?.items ||
            json?.reel?.items ||
            [];
        } else if (postRes) {
          lastStatus = postRes.status;
        }
      }

      if (!items.length) {
        if (safeDbVideo || fiberHit.imageUrl || safeDbImage) {
          return {
            videoUrl: safeDbVideo,
            imageUrl: fiberHit.imageUrl || safeDbImage,
          };
        }
        return {
          reason: lastStatus
            ? `Instagram story API returned HTTP ${lastStatus}.`
            : 'Instagram returned 0 story items for this reel.',
        };
      }

      let chosen: RawBestMediaNode | undefined;
      if (targetStoryId) {
        chosen = items.find(
          (it) => String(it.pk || it.id || '').split('_')[0] === targetStoryId,
        );
        if (!chosen) {
          return { reason: `Story #${targetStoryId.slice(-6)} not found in active reel.` };
        }
      } else {
        if (fiberHit.mediaId) {
          chosen = items.find(
            (it) => String(it.pk || it.id || '').split('_')[0] === fiberHit.mediaId,
          );
        }
        if (!chosen) {
          const activeIdx = detectActiveStoryIndex(items.length);
          chosen = items[activeIdx];
        }
        // If a <video> is playing and our index landed on an image, try matching by duration
        if (preferredVideo && Number.isFinite(preferredVideo.duration) && preferredVideo.duration > 0.5) {
          if (!chosen?.video_versions?.length) {
            let bestDurDiff = Number.POSITIVE_INFINITY;
            for (const it of items) {
              if (!it.video_versions?.length || !it.video_duration) continue;
              const d = Math.abs(it.video_duration - preferredVideo.duration);
              if (d < bestDurDiff && d < 1.5) {
                bestDurDiff = d;
                chosen = it;
              }
            }
          }
        }
      }
      const out = {
        videoUrl: pickMaxCandidateUrl(chosen?.video_versions) || safeDbVideo,
        imageUrl: pickMaxCandidateUrl(chosen?.image_versions2?.candidates) || fiberHit.imageUrl || safeDbImage,
      };
      if (out.videoUrl || out.imageUrl) {
        DIRECT_MEDIA_CACHE.set(cacheKey, { ...out, at: Date.now() });
        return out;
      }
      return { reason: 'Story item had no progressive video or image URL.' };
    }

    // Post / Reel on-demand lookup via shortcode -> BigInt media_id
    const code =
      extractShortcodeFromPath(ctx.postUrl ? new URL(ctx.postUrl).pathname : '') ||
      extractShortcodeFromPath(location.pathname) ||
      ctx.key;
    const mediaId = /^\d{10,}$/.test(code) ? code : shortcodeToMediaId(code);
    if (!mediaId) {
      return {
        imageUrl: fiberHit.imageUrl,
        reason: 'Could not derive numeric media ID for this post/reel.',
      };
    }

    const res = await fetch(
      `https://www.instagram.com/api/v1/media/${encodeURIComponent(mediaId)}/info/`,
      { credentials: 'include', headers: igFetchHeaders() },
    );
    if (!res.ok) {
      return {
        imageUrl: fiberHit.imageUrl,
        reason: `Instagram media info returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as { items?: RawBestMediaNode[] };
    const root = json.items?.[0];
    if (!root) {
      return {
        imageUrl: fiberHit.imageUrl,
        reason: 'Instagram returned empty media info.',
      };
    }

    const target =
      Array.isArray(root.carousel_media) && root.carousel_media.length > 0
        ? root.carousel_media[Math.min(ctx.currentSlideIndex, root.carousel_media.length - 1)] ||
          root.carousel_media[0]
        : root;

    const out = {
      videoUrl: pickMaxCandidateUrl(target?.video_versions),
      imageUrl: pickMaxCandidateUrl(target?.image_versions2?.candidates) || fiberHit.imageUrl,
    };
    if (out.videoUrl || out.imageUrl) {
      DIRECT_MEDIA_CACHE.set(cacheKey, { ...out, at: Date.now() });
      return out;
    }
    return { reason: 'Media info had no progressive video or image URL.' };
  } catch (err) {
    return {
      videoUrl: dbHint?.videoUrl,
      imageUrl: fiberHit.imageUrl || dbHint?.imageUrl,
      reason: err instanceof Error ? err.message : 'Network error resolving CDN URL.',
    };
  }
}

export async function resolveDirectMediaResult(
  ctx: ActiveMediaContext,
  preferredVideo?: HTMLVideoElement | null,
): Promise<{ url?: string; reason?: string }> {
  if (isNonBlobHttpUrl(ctx.currentVideoUrl)) return { url: ctx.currentVideoUrl };
  const needsLiveFetch =
    !isNonBlobHttpUrl(ctx.currentImageUrl) ||
    Boolean(preferredVideo) ||
    ctx.isStory ||
    ctx.kind === 'reel';
  if (needsLiveFetch) {
    const live = await fetchDirectMediaUrlOnDemand(ctx, preferredVideo);
    if (live.videoUrl) {
      ctx.currentVideoUrl = live.videoUrl;
      return { url: live.videoUrl };
    }
    if (live.imageUrl && !isNonBlobHttpUrl(ctx.currentImageUrl)) {
      ctx.currentImageUrl = live.imageUrl;
    }
    if (live.imageUrl && !preferredVideo) {
      return { url: live.imageUrl };
    }
    const fallback = resolveNonBlobMediaUrl(ctx);
    if (fallback) return { url: fallback };
    return { reason: live.reason };
  }
  const fallback = resolveNonBlobMediaUrl(ctx);
  return fallback ? { url: fallback } : { reason: 'No non-blob media URL found.' };
}

export async function resolveDirectMediaUrl(
  ctx: ActiveMediaContext,
  preferredVideo?: HTMLVideoElement | null,
): Promise<string | undefined> {
  return (await resolveDirectMediaResult(ctx, preferredVideo)).url;
}

export interface ActiveMediaContext {
  key: string;
  username: string;
  kind?: 'post' | 'reel' | 'story';
  postUrl?: string;
  caption?: string;
  thumbnailUrl?: string;
  isStory: boolean;
  isCarousel: boolean;
  hasMusicOrAudio: boolean;
  currentSlideIndex: number;
  currentImageUrl?: string;
  currentVideoUrl?: string;
  audioUrl?: string;
  allSlides: BatchDownloadItem[];
  takenAt?: number;
}

function sendBg<T = { ok: boolean; error?: string; dataUrl?: string }>(msg: BgMessage): Promise<T> {
  return safeSendBg<T>(msg);
}

export function isNonBlobHttpUrl(url?: string | null): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

export function resolveNonBlobMediaUrl(ctx: ActiveMediaContext): string | undefined {
  if (isNonBlobHttpUrl(ctx.currentVideoUrl)) return ctx.currentVideoUrl;
  if (isNonBlobHttpUrl(ctx.currentImageUrl)) return ctx.currentImageUrl;
  const slide = ctx.allSlides.find((s) => isNonBlobHttpUrl(s.url));
  return slide?.url;
}

export function buildPinnedItemFromContext(ctx: ActiveMediaContext): PinnedItem {
  const kind: PinnedItem['kind'] =
    ctx.kind || (ctx.isStory ? 'story' : ctx.currentVideoUrl ? 'reel' : 'post');
  const mediaUrl = resolveNonBlobMediaUrl(ctx);
  const thumbnailUrl = isNonBlobHttpUrl(ctx.thumbnailUrl)
    ? ctx.thumbnailUrl
    : isNonBlobHttpUrl(ctx.currentImageUrl)
      ? ctx.currentImageUrl
      : undefined;

  return {
    key: ctx.key,
    kind,
    username: ctx.username || 'instagram',
    postUrl: ctx.postUrl || window.location.href,
    mediaUrl,
    thumbnailUrl,
    caption: ctx.caption,
    pinnedAt: Date.now(),
    ownerUserId: getActiveIgUserIdFromCookie(),
  };
}

export async function togglePinForContext(ctx: ActiveMediaContext): Promise<boolean> {
  const currentlyPinned = await isItemPinned(ctx.key);
  if (currentlyPinned) {
    await removePinnedItem(ctx.key);
    window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    return false;
  }
  await upsertPinnedItem(buildPinnedItemFromContext(ctx));
  window.dispatchEvent(new CustomEvent('nista:counts-changed'));
  return true;
}

export function findNativeRepostButton(rootEl?: HTMLElement): HTMLElement | null {
  const scope: HTMLElement =
    (rootEl?.closest('article') as HTMLElement | null) ||
    rootEl ||
    document.body;

  const candidates = scope.querySelectorAll(
    'svg[aria-label="Repost"], svg[aria-label*="Repost" i], button[aria-label*="Repost" i], div[role="button"][aria-label*="Repost" i]',
  );
  for (const el of candidates) {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue;
    if (el.closest('.nista-hover-overlay, .nista-inline-actions, #nista-shadow-root-host')) continue;
    const btn = (el.closest('button, div[role="button"]') || el.parentElement) as HTMLElement | null;
    if (btn && !btn.closest('.nista-hover-overlay, .nista-inline-actions, #nista-shadow-root-host')) {
      return btn;
    }
  }
  return null;
}

export async function extractVideoFrameAsPngDataUrl(videoUrl: string): Promise<string> {
  // Fetch through background worker to avoid canvas tainting (CORS)
  const fetched = await sendBg<{ ok: boolean; dataUrl?: string; error?: string }>({
    type: 'NISTA_FETCH_DATA_URL',
    url: videoUrl,
  });
  if (!fetched.ok || !fetched.dataUrl) {
    throw new Error(fetched.error || 'Could not fetch video for frame extraction');
  }

  return new Promise<string>((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.src = fetched.dataUrl!;

    const cleanup = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    const fail = (err: Error) => {
      cleanup();
      reject(err);
    };

    const timeout = window.setTimeout(() => fail(new Error('Frame extraction timed out')), 15000);

    video.addEventListener(
      'loadeddata',
      () => {
        try {
          video.currentTime = Math.min(0.1, (video.duration || 1) * 0.05);
        } catch {
          // seek fallback
        }
      },
      { once: true },
    );

    video.addEventListener(
      'seeked',
      () => {
        window.clearTimeout(timeout);
        try {
          const w = video.videoWidth || 1080;
          const h = video.videoHeight || 1920;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return fail(new Error('Canvas context unavailable'));
          ctx.drawImage(video, 0, 0, w, h);
          const png = canvas.toDataURL('image/png');
          cleanup();
          resolve(png);
        } catch (err) {
          fail(err instanceof Error ? err : new Error(String(err)));
        }
      },
      { once: true },
    );

    video.addEventListener('error', () => {
      window.clearTimeout(timeout);
      fail(new Error('Video decoding failed'));
    });
  });
}

function deriveFallbackKey(
  root: HTMLElement,
  storyUser?: string,
  videoSrc?: string,
  imgSrc?: string,
): string {
  const src = videoSrc || imgSrc || '';
  if (src && !src.startsWith('blob:')) {
    try {
      const pathPart = new URL(src).pathname.split('/').filter(Boolean).pop();
      if (pathPart) return `m_${pathPart.slice(0, 32)}`;
    } catch {
      // ignore URL parse failure
    }
  }
  if (storyUser) return `story_${storyUser}`;
  const existingKey = root.getAttribute('data-nista-media-key');
  if (existingKey) return existingKey;
  const generated = `media_${Date.now().toString(36)}`;
  root.setAttribute('data-nista-media-key', generated);
  return generated;
}

function extractUsernameFromRoot(root: HTMLElement): string | undefined {
  const headerLinks = root.querySelectorAll('header a[href^="/"], a[href^="/"][role="link"]');
  for (const a of headerLinks) {
    const href = a.getAttribute('href') || '';
    const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
    if (
      m?.[1] &&
      !/^(explore|reels|reel|direct|stories|accounts|p|tv|saved|live)$/i.test(m[1])
    ) {
      return m[1];
    }
  }
  return undefined;
}

export async function resolveMediaContextFromElement(
  root: HTMLElement,
  preferredVideo?: HTMLVideoElement | null,
): Promise<ActiveMediaContext> {
  const isStory = /^\/stories\//i.test(location.pathname);
  const storyMatch = location.pathname.match(/^\/stories\/([^/]+)(?:\/([0-9]+))?/i);
  const searchScope = (root.closest('article') as HTMLElement | null) || root;

  const candidateLinks = Array.from(
    searchScope.matches('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]')
      ? [searchScope]
      : searchScope.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]'),
  ) as HTMLAnchorElement[];

  let postLink: HTMLAnchorElement | null = candidateLinks[0] ?? null;
  if (preferredVideo && candidateLinks.length > 1) {
    const vRect = preferredVideo.getBoundingClientRect();
    const vCenterY = vRect.top + vRect.height / 2;
    let bestLinkDist = Number.POSITIVE_INFINITY;
    for (const link of candidateLinks) {
      const lr = link.getBoundingClientRect();
      const dist = Math.abs(lr.top + lr.height / 2 - vCenterY);
      if (dist < bestLinkDist) {
        bestLinkDist = dist;
        postLink = link;
      }
    }
  }

  let linkShortcode: string | undefined;
  let linkHref: string | undefined;
  if (postLink?.href) {
    try {
      const u = new URL(postLink.href);
      linkShortcode = extractShortcodeFromPath(u.pathname);
      linkHref = u.toString();
    } catch {
      // ignore invalid href
    }
  }

  const pathShortcode = extractShortcodeFromPath(location.pathname);
  const initialCode = linkShortcode || pathShortcode || storyMatch?.[2];

  // DOM extraction for visible slide(s)
  const imgs = Array.from(searchScope.querySelectorAll('img')).filter((img) => {
    if (img.closest('#nista-shadow-root-host, .nista-hover-overlay')) return false;
    const rect = img.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 180 && !img.alt?.toLowerCase().includes('profile picture');
  });
  const videos = Array.from(searchScope.querySelectorAll('video')).filter((v) => {
    if (v.closest('#nista-shadow-root-host, .nista-hover-overlay')) return false;
    const rect = v.getBoundingClientRect();
    const hasSrc = Boolean(v.currentSrc || v.src || v.querySelector('source')?.src);
    return rect.width >= 180 && rect.height >= 180 && (hasSrc || v.readyState >= 1);
  });

  // Determine most centered slide in carousel DOM
  const rootRect = searchScope.getBoundingClientRect();
  const rootCenterX = rootRect.left + rootRect.width / 2;
  let visibleImg: HTMLImageElement | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const img of imgs) {
    const r = img.getBoundingClientRect();
    const dist = Math.abs(r.left + r.width / 2 - rootCenterX);
    if (dist < bestDist) {
      bestDist = dist;
      visibleImg = img;
    }
  }
  const visibleVideo =
    preferredVideo && preferredVideo.isConnected
      ? preferredVideo
      : videos[0];
  if (visibleVideo && !videos.includes(visibleVideo)) {
    videos.unshift(visibleVideo);
  }
  const rawVideoSrc =
    visibleVideo?.currentSrc ||
    visibleVideo?.src ||
    visibleVideo?.querySelector('source')?.src ||
    undefined;
  const rawImgSrc = pickBestSrcset(
    visibleImg?.getAttribute('srcset'),
    visibleImg?.currentSrc || visibleImg?.src,
  );

  const shortcode = initialCode || deriveFallbackKey(searchScope, storyMatch?.[1], rawVideoSrc, rawImgSrc);
  const meta: MediaMeta | undefined = await getMediaMeta(shortcode);

  const isReel =
    Boolean(meta?.isReel) ||
    /^\/reels?(?:\/|$)/i.test(location.pathname) ||
    Boolean(linkHref && /\/reels?\//i.test(linkHref));

  const username =
    meta?.username ||
    storyMatch?.[1] ||
    extractUsernameFromRoot(searchScope) ||
    'instagram';

  const dateTag = meta?.takenAt ? formatShortDate(meta.takenAt) : formatShortDate(Date.now());
  const allSlides: BatchDownloadItem[] = [];

  if (meta?.carouselItems && meta.carouselItems.length > 0) {
    meta.carouselItems.forEach((item, idx) => {
      if (!isNonBlobHttpUrl(item.url)) return;
      const ext = guessExtension(item.url, item.kind);
      allSlides.push({
        url: item.url,
        kind: item.kind,
        filename: `${sanitizeFilename(username)}_${dateTag}_${shortcode}_${idx + 1}.${ext}`,
      });
    });
  } else {
    const seen = new Set<string>();
    videos.forEach((v, idx) => {
      const u = v.currentSrc || v.src || v.querySelector('source')?.src;
      if (isNonBlobHttpUrl(u) && !seen.has(u)) {
        seen.add(u);
        allSlides.push({
          url: u,
          kind: 'video',
          filename: `${sanitizeFilename(username)}_${dateTag}_${shortcode}_v${idx + 1}.mp4`,
        });
      }
    });
    imgs.forEach((img, idx) => {
      const u = pickBestSrcset(img.getAttribute('srcset'), img.currentSrc || img.src);
      if (isNonBlobHttpUrl(u) && !seen.has(u)) {
        seen.add(u);
        const ext = guessExtension(u, 'image');
        allSlides.push({
          url: u,
          kind: 'image',
          filename: `${sanitizeFilename(username)}_${dateTag}_${shortcode}_${idx + 1}.${ext}`,
        });
      }
    });
  }

  // On carousels, match the currently visible slide against harvested max-res carouselItems
  let matchedSlideImg: string | undefined;
  let matchedSlideVid: string | undefined;
  if (meta?.carouselItems && meta.carouselItems.length > 0 && visibleImg) {
    const visibleStem = (u?: string) => {
      if (!u) return '';
      try {
        return new URL(u).pathname.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '') || '';
      } catch {
        return '';
      }
    };
    const candStems = new Set<string>();
    const visStem = visibleStem(rawImgSrc);
    if (visStem) candStems.add(visStem);
    const curStem = visibleStem(visibleImg.currentSrc || visibleImg.src);
    if (curStem) candStems.add(curStem);
    const hit = meta.carouselItems.find((ci) => candStems.has(visibleStem(ci.url)));
    if (hit?.kind === 'image' && isNonBlobHttpUrl(hit.url)) matchedSlideImg = hit.url;
    if (hit?.kind === 'video' && isNonBlobHttpUrl(hit.url)) matchedSlideVid = hit.url;
  }

  const currentVideoUrl = matchedSlideVid
    ? matchedSlideVid
    : isNonBlobHttpUrl(meta?.videoUrl)
      ? meta!.videoUrl
      : isNonBlobHttpUrl(rawVideoSrc)
        ? rawVideoSrc
        : undefined;

  const currentImageUrl = matchedSlideImg
    ? matchedSlideImg
    : isNonBlobHttpUrl(meta?.imageUrl)
      ? meta!.imageUrl
      : isNonBlobHttpUrl(rawImgSrc)
        ? rawImgSrc
        : undefined;

  const posterUrl = isNonBlobHttpUrl(visibleVideo?.poster) ? visibleVideo!.poster : undefined;
  const thumbnailUrl = currentImageUrl || posterUrl;

  const kind: PinnedItem['kind'] = isStory ? 'story' : isReel || currentVideoUrl ? 'reel' : 'post';
  const postUrl = isStory
    ? `https://www.instagram.com/stories/${encodeURIComponent(username)}/${storyMatch?.[2] ? `${storyMatch[2]}/` : ''}`
    : linkHref ||
      (initialCode
        ? `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${initialCode}/`
        : window.location.href);

  return {
    key: shortcode,
    username,
    kind,
    postUrl,
    caption: meta?.caption,
    thumbnailUrl,
    isStory,
    isCarousel: Boolean(meta?.isCarousel) || allSlides.length > 1,
    hasMusicOrAudio: Boolean(
      meta?.hasAudio ||
        meta?.audioUrl ||
        meta?.carouselItems.some((item) => item.isMusicPhotoVideo),
    ),
    currentSlideIndex: 0,
    currentImageUrl,
    currentVideoUrl,
    audioUrl: meta?.audioUrl,
    allSlides,
    takenAt: meta?.takenAt,
  };
}

export async function downloadContextMedia(
  ctx: ActiveMediaContext,
  mode: 'single' | 'photo' | 'video' | 'audio' | 'all',
  category?: string,
  asZip = true,
  reason?: string,
  preferPhotoForMusicStories = true,
): Promise<{ ok: boolean; error?: string; count?: number; folder?: string }> {
  const dateTag = ctx.takenAt ? formatShortDate(ctx.takenAt) : formatShortDate(Date.now());
  const tsTag = ctx.takenAt ? formatTimestampForFile(ctx.takenAt) : formatTimestampForFile(Date.now());
  const cleanUser = sanitizeFilename(ctx.username);
  const isReelItem = Boolean(ctx.postUrl && /\/reels?\//i.test(ctx.postUrl));
  const kindTag = ctx.isStory ? 'story' : isReelItem ? 'reel' : 'post';
  const prefix = `${cleanUser}_${tsTag}_${kindTag}_${ctx.key}`;

  // Canonical structured folder unless user picked an explicit custom category
  const autoCategory =
    mode === 'audio'
      ? buildStructuredPath('Audio', ctx.username)
      : ctx.isStory
        ? buildStructuredPath('Stories', ctx.username)
        : isReelItem
          ? buildStructuredPath('Reels', ctx.username)
          : mode === 'all' && ctx.allSlides.length > 1
            ? buildStructuredPath('Posts', ctx.username, `Carousels/${dateTag}_${ctx.key}`)
            : ctx.currentVideoUrl && mode !== 'photo'
              ? buildStructuredPath('Videos', ctx.username)
              : buildStructuredPath('Posts', ctx.username, 'Single');
  const resolvedCategory = category || autoCategory;

  const notifyDownloaded = (res: { ok: boolean; error?: string; count?: number }) => {
    if (res.ok) {
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    }
    return { ...res, folder: resolvedCategory };
  };

  if (mode === 'all') {
    if (!ctx.allSlides.length) {
      return { ok: false, error: 'No carousel slides found yet. Scroll once or try again.' };
    }
    const structuredSlides = ctx.allSlides.map((s, idx) => ({
      ...s,
      filename: `${cleanUser}_${dateTag}_${ctx.key}_${String(idx + 1).padStart(2, '0')}.${guessExtension(s.url, s.kind)}`,
    }));
    if (!asZip && structuredSlides.length > 1) {
      const dir = await acquireBulkDownloadDirectory();
      if (dir.status === 'cancelled') {
        return { ok: false, error: 'Download cancelled.' };
      }
      if (dir.status === 'granted') {
        const res = await saveBatchToDirectoryHandle(dir.handle, structuredSlides, {
          rootFolder: resolvedCategory,
          reason,
          username: ctx.username,
        });
        return notifyDownloaded({ ok: res.ok, count: res.count, error: res.error });
      }
    }
    return notifyDownloaded(
      await sendBg({
        type: 'NISTA_DOWNLOAD_BATCH',
        items: structuredSlides,
        category: resolvedCategory,
        reason,
        username: ctx.username,
        asZip,
        zipName: `${cleanUser}_${dateTag}_${ctx.key}_carousel.zip`,
      }),
    );
  }

  if (mode === 'audio') {
    if (!ctx.audioUrl) return { ok: false, error: 'No standalone audio URL exposed for this item.' };
    return notifyDownloaded(
      await sendBg({
        type: 'NISTA_DOWNLOAD_SINGLE',
        payload: {
          url: ctx.audioUrl,
          filename: `${prefix}_audio.${guessExtension(ctx.audioUrl, 'audio')}`,
          category: resolvedCategory,
          reason,
          mediaType: 'audio',
          username: ctx.username,
        },
      }),
    );
  }

  if (mode === 'photo') {
    if (ctx.currentImageUrl) {
      return notifyDownloaded(
        await sendBg({
          type: 'NISTA_DOWNLOAD_SINGLE',
          payload: {
            url: ctx.currentImageUrl,
            filename: `${prefix}.${guessExtension(ctx.currentImageUrl, 'image')}`,
            category: resolvedCategory,
            reason,
            mediaType: 'image',
            username: ctx.username,
          },
        }),
      );
    }
    if (ctx.currentVideoUrl) {
      // Music-over-photo story fallback: capture crisp PNG frame 0 client-side
      const pngDataUrl = await extractVideoFrameAsPngDataUrl(ctx.currentVideoUrl);
      return notifyDownloaded(
        await sendBg({
          type: 'NISTA_DOWNLOAD_SINGLE',
          payload: {
            url: pngDataUrl,
            filename: `${prefix}_frame.png`,
            category: resolvedCategory,
            reason,
            mediaType: 'image',
            username: ctx.username,
            isDataUrl: true,
          },
        }),
      );
    }
    // Live <video> canvas capture fallback (works even for blob:/MSE streams when CORS permits)
    const liveVideos = Array.from(document.querySelectorAll('video')).filter((v) => {
      const r = v.getBoundingClientRect();
      return r.width > 180 && r.height > 180 && v.readyState >= 2;
    });
    const activeVid = liveVideos[0];
    if (activeVid) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = activeVid.videoWidth || 1080;
        canvas.height = activeVid.videoHeight || 1920;
        const c2d = canvas.getContext('2d');
        if (c2d) {
          c2d.drawImage(activeVid, 0, 0, canvas.width, canvas.height);
          const png = canvas.toDataURL('image/png');
          return notifyDownloaded(
            await sendBg({
              type: 'NISTA_DOWNLOAD_SINGLE',
              payload: {
                url: png,
                filename: `${prefix}_frame.png`,
                category: resolvedCategory,
                reason,
                mediaType: 'image',
                username: ctx.username,
                isDataUrl: true,
              },
            }),
          );
        }
      } catch {
        // tainted canvas; fall through with clean error
      }
    }
    return { ok: false, error: 'No photo source found on screen.' };
  }

  if (mode === 'video') {
    if (!ctx.currentVideoUrl) {
      const live = await fetchDirectMediaUrlOnDemand(ctx);
      if (live.videoUrl) ctx.currentVideoUrl = live.videoUrl;
    }
    if (!ctx.currentVideoUrl) {
      return { ok: false, error: 'No downloadable MP4 video URL found (blob/MSE stream).' };
    }
    return notifyDownloaded(
      await sendBg({
        type: 'NISTA_DOWNLOAD_SINGLE',
        payload: {
          url: ctx.currentVideoUrl,
          filename: `${prefix}.mp4`,
          category: resolvedCategory,
          reason,
          mediaType: 'video',
          username: ctx.username,
        },
      }),
    );
  }

  // 'single' default mode: ALWAYS save real video (.mp4) when available; only downgrade if user
  // explicitly prefers clean photo AND no real video stream is preferred.
  if (ctx.currentVideoUrl && !(ctx.isStory && ctx.hasMusicOrAudio && preferPhotoForMusicStories && !/\.mp4/i.test(ctx.currentVideoUrl))) {
    return downloadContextMedia(ctx, 'video', category, false, reason, preferPhotoForMusicStories);
  }
  if (ctx.isStory && ctx.hasMusicOrAudio && preferPhotoForMusicStories && ctx.currentImageUrl) {
    return downloadContextMedia(ctx, 'photo', category, false, reason, preferPhotoForMusicStories);
  }
  if (ctx.currentVideoUrl) {
    return downloadContextMedia(ctx, 'video', category, false, reason, preferPhotoForMusicStories);
  }
  if (ctx.currentImageUrl) {
    return downloadContextMedia(ctx, 'photo', category, false, reason, preferPhotoForMusicStories);
  }
  return { ok: false, error: 'No downloadable media found in this view.' };
}
