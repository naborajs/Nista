import {
  extractShortcodeFromPath,
  formatShortDate,
  guessExtension,
  sanitizeFilename,
} from '../shared/format';
import { getMediaMeta } from '../storage/db';
import type { BatchDownloadItem, BgMessage, MediaMeta } from '../shared/types';

export interface ActiveMediaContext {
  key: string;
  username: string;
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

export async function resolveMediaContextFromElement(root: HTMLElement): Promise<ActiveMediaContext> {
  const isStory = /^\/stories\//i.test(location.pathname);
  const storyMatch = location.pathname.match(/^\/stories\/([^/]+)(?:\/([0-9]+))?/i);
  const postLink = root.querySelector('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]') as HTMLAnchorElement | null;
  const shortcode =
    (postLink && extractShortcodeFromPath(new URL(postLink.href).pathname)) ||
    extractShortcodeFromPath(location.pathname) ||
    storyMatch?.[2] ||
    `media_${Date.now()}`;

  const meta: MediaMeta | undefined = await getMediaMeta(shortcode);

  // DOM fallback extraction for visible slide(s)
  const imgs = Array.from(root.querySelectorAll('img')).filter((img) => {
    const rect = img.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 180 && !img.alt?.toLowerCase().includes('profile picture');
  });
  const videos = Array.from(root.querySelectorAll('video')).filter((v) => {
    const rect = v.getBoundingClientRect();
    return rect.width >= 180 && rect.height >= 180 && Boolean(v.currentSrc || v.src);
  });

  // Determine most centered slide in carousel DOM
  const rootRect = root.getBoundingClientRect();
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
  const visibleVideo = videos[0];

  const username =
    meta?.username ||
    storyMatch?.[1] ||
    (root.querySelector('header a[href^="/"]')?.textContent?.trim() || 'instagram');

  const dateTag = meta?.takenAt ? formatShortDate(meta.takenAt) : formatShortDate(Date.now());
  const allSlides: BatchDownloadItem[] = [];

  if (meta?.carouselItems && meta.carouselItems.length > 0) {
    meta.carouselItems.forEach((item, idx) => {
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
      const u = v.currentSrc || v.src;
      if (u && !u.startsWith('blob:') && !seen.has(u)) {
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
      if (u && !seen.has(u)) {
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

  const currentVideoUrl =
    meta?.videoUrl ||
    (visibleVideo?.currentSrc && !visibleVideo.currentSrc.startsWith('blob:')
      ? visibleVideo.currentSrc
      : visibleVideo?.src && !visibleVideo.src.startsWith('blob:')
        ? visibleVideo.src
        : undefined);
  const currentImageUrl = meta?.imageUrl || visibleImg?.currentSrc || visibleImg?.src;

  return {
    key: shortcode,
    username,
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

  if (mode === 'all') {
    if (!ctx.allSlides.length) {
      return { ok: false, error: 'No carousel slides found yet. Scroll once or try again.' };
    }
    return sendBg({
      type: 'NISTA_DOWNLOAD_BATCH',
      items: ctx.allSlides,
      category,
      reason,
      username: ctx.username,
      asZip,
      zipName: `${prefix}_all.zip`,
    });
  }

  if (mode === 'audio') {
    if (!ctx.audioUrl) return { ok: false, error: 'No standalone audio URL exposed for this item.' };
    return sendBg({
      type: 'NISTA_DOWNLOAD_SINGLE',
      payload: {
        url: ctx.audioUrl,
        filename: `${prefix}_audio.${guessExtension(ctx.audioUrl, 'audio')}`,
        category,
        reason,
        mediaType: 'audio',
        username: ctx.username,
      },
    });
  }

  if (mode === 'photo') {
    if (ctx.currentImageUrl) {
      return sendBg({
        type: 'NISTA_DOWNLOAD_SINGLE',
        payload: {
          url: ctx.currentImageUrl,
          filename: `${prefix}_photo.${guessExtension(ctx.currentImageUrl, 'image')}`,
          category,
          reason,
          mediaType: 'image',
          username: ctx.username,
        },
      });
    }
    if (ctx.currentVideoUrl) {
      // Music-over-photo story fallback: capture crisp PNG frame 0 client-side
      const pngDataUrl = await extractVideoFrameAsPngDataUrl(ctx.currentVideoUrl);
      return sendBg({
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
      });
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
          return sendBg({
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
          });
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
    return sendBg({
      type: 'NISTA_DOWNLOAD_SINGLE',
      payload: {
        url: ctx.currentVideoUrl,
        filename: `${prefix}.mp4`,
        category,
        reason,
        mediaType: 'video',
        username: ctx.username,
      },
    });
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
