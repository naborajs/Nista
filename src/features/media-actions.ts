import {
  extractShortcodeFromPath,
  formatShortDate,
  guessExtension,
  sanitizeFilename,
} from '../shared/format';
import {
  getMediaMeta,
  isItemPinned,
  removePinnedItem,
  upsertPinnedItem,
} from '../storage/db';
import type { BatchDownloadItem, BgMessage, MediaMeta, PinnedItem } from '../shared/types';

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
  return chrome.runtime.sendMessage(msg) as Promise<T>;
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
  const rawImgSrc = visibleImg?.currentSrc || visibleImg?.src || undefined;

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
      const u = img.currentSrc || img.src;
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

  const currentVideoUrl = isNonBlobHttpUrl(meta?.videoUrl)
    ? meta!.videoUrl
    : isNonBlobHttpUrl(rawVideoSrc)
      ? rawVideoSrc
      : undefined;

  const currentImageUrl = isNonBlobHttpUrl(meta?.imageUrl)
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
    hasMusicOrAudio: Boolean(meta?.hasAudio || meta?.audioUrl),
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
  category: string,
  asZip: boolean,
  reason?: string,
): Promise<{ ok: boolean; error?: string; count?: number }> {
  const dateTag = ctx.takenAt ? formatShortDate(ctx.takenAt) : formatShortDate(Date.now());
  const prefix = `${sanitizeFilename(ctx.username)}_${dateTag}_${ctx.key}`;

  const notifyDownloaded = (res: { ok: boolean; error?: string; count?: number }) => {
    if (res.ok) {
      window.dispatchEvent(new CustomEvent('nista:counts-changed'));
    }
    return res;
  };

  if (mode === 'all') {
    if (!ctx.allSlides.length) {
      return { ok: false, error: 'No carousel slides found yet. Scroll once or try again.' };
    }
    return notifyDownloaded(
      await sendBg({
        type: 'NISTA_DOWNLOAD_BATCH',
        items: ctx.allSlides,
        category,
        reason,
        username: ctx.username,
        asZip,
        zipName: `${prefix}_all.zip`,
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
          category,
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
            filename: `${prefix}_photo.${guessExtension(ctx.currentImageUrl, 'image')}`,
            category,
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
            filename: `${prefix}_photo.png`,
            category,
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
                filename: `${prefix}_photo.png`,
                category,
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
      return { ok: false, error: 'No downloadable MP4 video URL found (blob/MSE stream).' };
    }
    return notifyDownloaded(
      await sendBg({
        type: 'NISTA_DOWNLOAD_SINGLE',
        payload: {
          url: ctx.currentVideoUrl,
          filename: `${prefix}.mp4`,
          category,
          reason,
          mediaType: 'video',
          username: ctx.username,
        },
      }),
    );
  }

  // 'single' default mode: download active photo or video
  if (ctx.isStory && ctx.hasMusicOrAudio && ctx.currentImageUrl) {
    return downloadContextMedia(ctx, 'photo', category, false, reason);
  }
  if (ctx.currentVideoUrl) {
    return downloadContextMedia(ctx, 'video', category, false, reason);
  }
  if (ctx.currentImageUrl) {
    return downloadContextMedia(ctx, 'photo', category, false, reason);
  }
  return { ok: false, error: 'No downloadable media found in this view.' };
}
