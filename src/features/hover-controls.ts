import { getPinnedItems, isItemPinned } from '../storage/db';
import type { NistaSettings } from '../shared/types';
import type { OverlayCallbacks } from './dom-overlays';
import {
  findNativeRepostButton,
  resolveMediaContextFromElement,
  resolveNonBlobMediaUrl,
  togglePinForContext,
} from './media-actions';

const OVERLAY_CLASS = 'nista-hover-overlay';
const STAGE_CLASS = 'nista-hover-stage';
const STORY_EYE_FALLBACK_ID = 'nista-story-eye-fallback';
const BOUND_VIDEOS = new WeakSet<HTMLVideoElement>();
const BOUND_LOOP_VIDEOS = new WeakSet<HTMLVideoElement>();
const BOUND_STAGES = new WeakSet<HTMLElement>();
let hoverPinSyncRegistered = false;

function applyHoverPinState(btn: HTMLButtonElement, pinned: boolean): void {
  btn.dataset.active = pinned ? '1' : '0';
  btn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
  btn.title = pinned ? 'Pinned in Nista (click to unpin)' : 'Pin to Nista';
}

function ensureHoverPinSyncListener(): void {
  if (hoverPinSyncRegistered) return;
  hoverPinSyncRegistered = true;

  window.addEventListener('nista:counts-changed', () => {
    void getPinnedItems(500)
      .then((items) => {
        const pinnedKeys = new Set(items.map((item) => item.key));
        document
          .querySelectorAll('button.nista-hover-circle-btn[data-nista-pin-key]')
          .forEach((el) => {
            if (!(el instanceof HTMLButtonElement)) return;
            const key = el.getAttribute('data-nista-pin-key') || '';
            if (!key) return;
            applyHoverPinState(el, pinnedKeys.has(key));
          });
      })
      .catch(() => {});
  });
}

const SVG_REPOST = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>`;
const SVG_PIN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
const SVG_NEW_TAB = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
const SVG_DOWNLOAD = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>`;
const SVG_IMAGE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5L6 21"/></svg>`;
const SVG_EYE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M9.9 9.9a3 3 0 0 0 4.24 4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
const SVG_LOOP = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>`;

function applyStoryAutoLoop(video: HTMLVideoElement | null, getSettings: () => NistaSettings): void {
  if (!video) return;
  const enabled = getSettings().ux.loopStories;
  if (video.loop !== enabled) {
    video.loop = enabled;
  }

  if (BOUND_LOOP_VIDEOS.has(video)) return;
  BOUND_LOOP_VIDEOS.add(video);

  // Rewind slightly before duration ends so Instagram's auto-advance timer never triggers
  video.addEventListener('timeupdate', () => {
    if (!/^\/stories\//i.test(location.pathname)) return;
    if (!getSettings().ux.loopStories) return;
    if (video.paused || !Number.isFinite(video.duration) || video.duration <= 0.6) return;
    if (video.duration - video.currentTime <= 0.16) {
      video.currentTime = 0;
      void video.play().catch(() => {});
    }
  });

  video.addEventListener(
    'ended',
    (e) => {
      if (!/^\/stories\//i.test(location.pathname)) return;
      if (!getSettings().ux.loopStories) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      video.currentTime = 0;
      void video.play().catch(() => {});
    },
    true,
  );
}

function emitToast(msg: string, isError = false): void {
  window.dispatchEvent(new CustomEvent('nista:toast', { detail: { msg, isError } }));
}

function stopNativePointerEvent(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

function makeCircleBtn(
  html: string,
  title: string,
  role: string,
  onClick: () => Promise<void> | void,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'nista-hover-circle-btn';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.dataset.role = role;
  btn.innerHTML = html;

  btn.addEventListener('pointerdown', stopNativePointerEvent);
  btn.addEventListener('mousedown', stopNativePointerEvent);
  btn.addEventListener('click', (e) => {
    stopNativePointerEvent(e);
    void onClick();
  });

  return btn;
}

function findEnclosingStage(mediaEl: HTMLElement): HTMLElement {
  const mediaRect = mediaEl.getBoundingClientRect();
  let best = (mediaEl.parentElement as HTMLElement | null) || mediaEl;
  let cur = mediaEl.parentElement;
  let steps = 0;

  while (cur && cur !== document.body && cur !== document.documentElement && steps < 6) {
    if (cur.matches('main, nav, header')) break;
    const r = cur.getBoundingClientRect();
    const similarWidth = r.width <= Math.max(mediaRect.width * 1.28, mediaRect.width + 48);
    const similarHeight = r.height <= Math.max(mediaRect.height * 1.28, mediaRect.height + 48);
    if (similarWidth && similarHeight && r.width >= 180 && r.height >= 180) {
      best = cur;
    } else {
      break;
    }
    if (cur.tagName === 'ARTICLE') break;
    cur = cur.parentElement;
    steps += 1;
  }

  return best;
}

function findStoryStage(mediaEl: HTMLElement): HTMLElement {
  const mediaRect = mediaEl.getBoundingClientRect();
  let best = (mediaEl.parentElement as HTMLElement | null) || mediaEl;
  let cur = mediaEl.parentElement;
  let steps = 0;

  while (cur && cur !== document.body && cur !== document.documentElement && steps < 7) {
    if (cur.matches('main')) break;
    const r = cur.getBoundingClientRect();
    if (
      r.width >= 200 &&
      r.height >= 240 &&
      r.width <= Math.max(mediaRect.width * 1.25, mediaRect.width + 64) &&
      r.height <= Math.max(mediaRect.height * 1.25, mediaRect.height + 64)
    ) {
      best = cur;
    } else if (r.width > mediaRect.width * 1.35) {
      break;
    }
    cur = cur.parentElement;
    steps += 1;
  }

  return best;
}

function countDistinctPostLinks(el: HTMLElement): number {
  const links = new Set<string>();
  const anchors = el.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]');
  for (const a of anchors) {
    const path = a.getAttribute('href')?.split('?')[0];
    if (path) links.add(path);
  }
  return links.size;
}

function findContextRoot(stage: HTMLElement, isStory: boolean): HTMLElement {
  if (isStory) {
    const dialog = stage.closest('div[role="dialog"]') as HTMLElement | null;
    if (dialog && dialog.querySelectorAll('video').length <= 1) {
      return dialog;
    }
    let best = stage;
    let cur = stage.parentElement;
    let steps = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && steps < 8) {
      if (cur.matches('main')) break;
      const videoCount = cur.querySelectorAll('video').length;
      const storyPreviewCount = cur.querySelectorAll(
        '[role="button"][aria-label^="Story by"], button[aria-label^="Story by"]',
      ).length;
      if (videoCount > 1 || storyPreviewCount > 1) break;
      best = cur;
      if (cur.matches('section, div[role="dialog"]')) break;
      cur = cur.parentElement;
      steps += 1;
    }
    return best;
  }

  const article = stage.closest('article') as HTMLElement | null;
  if (article) return article;

  const dialog = stage.closest('div[role="dialog"]') as HTMLElement | null;
  if (dialog && dialog.querySelectorAll('video').length <= 1 && countDistinctPostLinks(dialog) <= 1) {
    return dialog;
  }

  // /reels/ or feed video cards: keep tightest/outermost single-reel card with <= 1 video and <= 1 distinct post link
  let best = stage;
  let cur = stage.parentElement;
  let steps = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && steps < 8) {
    if (cur.matches('main')) break;
    const videoCount = cur.querySelectorAll('video').length;
    const linkCount = countDistinctPostLinks(cur);
    if (videoCount > 1 || linkCount > 1) break;
    if (cur.matches('section') && cur.parentElement?.matches('main')) break;
    best = cur;
    cur = cur.parentElement;
    steps += 1;
  }
  return best;
}

function bindHoverStageState(stage: HTMLElement): void {
  if (BOUND_STAGES.has(stage)) return;
  BOUND_STAGES.add(stage);

  stage.addEventListener('pointerenter', () => {
    stage.classList.add('nista-hover-active');
  });
  stage.addEventListener('pointerleave', () => {
    if (!stage.classList.contains('nista-dragging')) {
      stage.classList.remove('nista-hover-active');
    }
  });
}

function createSeekBar(stage: HTMLElement, getVideo: () => HTMLVideoElement | null): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'nista-seek-bar';
  bar.title = 'Drag to seek';

  const track = document.createElement('div');
  track.className = 'nista-seek-track';
  const fill = document.createElement('div');
  fill.className = 'nista-seek-fill';
  const thumb = document.createElement('div');
  thumb.className = 'nista-seek-thumb';

  track.appendChild(fill);
  track.appendChild(thumb);
  bar.appendChild(track);

  let dragging = false;

  const updateVisual = (pct: number) => {
    const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
    fill.style.width = `${clamped}%`;
    thumb.style.left = `${clamped}%`;
  };

  const syncFromVideo = () => {
    if (dragging) return;
    const video = getVideo();
    if (!video) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';
    const dur = video.duration;
    const cur = video.currentTime;
    if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur)) {
      updateVisual(0);
      return;
    }
    updateVisual((cur / dur) * 100);
  };

  const seekToClientX = (clientX: number) => {
    const video = getVideo();
    if (!video) return;
    const rect = track.getBoundingClientRect();
    if (!Number.isFinite(rect.width) || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (!Number.isFinite(ratio)) return;
    updateVisual(ratio * 100);
    const dur = video.duration;
    if (Number.isFinite(dur) && dur > 0) {
      const nextTime = ratio * dur;
      if (Number.isFinite(nextTime)) {
        video.currentTime = nextTime;
      }
    }
  };

  bar.addEventListener('pointerdown', (e) => {
    stopNativePointerEvent(e);
    dragging = true;
    stage.classList.add('nista-dragging');
    try {
      bar.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event
    }
    seekToClientX(e.clientX);
  });

  bar.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    stopNativePointerEvent(e);
    seekToClientX(e.clientX);
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    stopNativePointerEvent(e);
    dragging = false;
    stage.classList.remove('nista-dragging');
    try {
      bar.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);
  bar.addEventListener('click', stopNativePointerEvent);

  const bindVideoEvents = (video: HTMLVideoElement | null) => {
    if (!video || BOUND_VIDEOS.has(video)) return;
    BOUND_VIDEOS.add(video);
    const onUpdate = () => syncFromVideo();
    video.addEventListener('timeupdate', onUpdate);
    video.addEventListener('loadedmetadata', onUpdate);
    video.addEventListener('durationchange', onUpdate);
    video.addEventListener('seeked', onUpdate);
    video.addEventListener('play', onUpdate);
  };

  bindVideoEvents(getVideo());
  syncFromVideo();

  (bar as HTMLElement & { __nistaSync?: () => void }).__nistaSync = () => {
    bindVideoEvents(getVideo());
    syncFromVideo();
  };

  return bar;
}

function buildActionHandlers(
  getContextRoot: () => HTMLElement,
  getPreferredVideo: () => HTMLVideoElement | null,
  getSettings: () => NistaSettings,
  callbacks: OverlayCallbacks,
  mode: 'story' | 'video',
) {
  const handleRepost = async () => {
    const root = getContextRoot();
    const ctx = await resolveMediaContextFromElement(root, getPreferredVideo());
    if (callbacks.onRepost) {
      await callbacks.onRepost(ctx, root);
      return;
    }
    const nativeBtn = findNativeRepostButton(root);
    if (nativeBtn) {
      nativeBtn.click();
      emitToast('Triggered Instagram Repost');
      return;
    }
    callbacks.onQuickDownload(ctx, 'single');
    emitToast('Native repost unavailable here — saved media instead');
  };

  const handlePin = async (pinBtn: HTMLButtonElement) => {
    const root = getContextRoot();
    const ctx = await resolveMediaContextFromElement(root, getPreferredVideo());
    if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
    const pinned = callbacks.onTogglePin
      ? await callbacks.onTogglePin(ctx, root)
      : await togglePinForContext(ctx);
    applyHoverPinState(pinBtn, pinned);
    emitToast(pinned ? 'Pinned to Nista' : 'Removed from Pinned');
  };

  const handleOpenRawTab = async () => {
    const root = getContextRoot();
    const ctx = await resolveMediaContextFromElement(root, getPreferredVideo());
    const rawUrl = resolveNonBlobMediaUrl(ctx);
    if (!rawUrl) {
      emitToast('Raw media URL unavailable (stream is blob-only)', true);
      return;
    }
    if (callbacks.onOpenRawTab) {
      callbacks.onOpenRawTab({
        ...ctx,
        currentVideoUrl:
          ctx.currentVideoUrl && !ctx.currentVideoUrl.startsWith('blob:')
            ? ctx.currentVideoUrl
            : undefined,
        currentImageUrl:
          ctx.currentImageUrl && !ctx.currentImageUrl.startsWith('blob:')
            ? ctx.currentImageUrl
            : undefined,
      });
      return;
    }
    await chrome.runtime.sendMessage({ type: 'NISTA_OPEN_TAB', url: rawUrl }).catch(() => {});
  };

  const handleDownload = async () => {
    const root = getContextRoot();
    const ctx = await resolveMediaContextFromElement(root, getPreferredVideo());
    const dlMode =
      mode === 'story'
        ? 'single'
        : ctx.currentVideoUrl && !ctx.hasMusicOrAudio
          ? 'video'
          : 'single';
    callbacks.onQuickDownload(ctx, dlMode);
  };

  const handleStoryPhoto = async () => {
    const root = getContextRoot();
    const ctx = await resolveMediaContextFromElement(root, getPreferredVideo());
    callbacks.onQuickDownload(ctx, 'photo');
  };

  const handleStoryEye = (eyeBtn: HTMLButtonElement) => {
    callbacks.onManualMarkStorySeen();
    eyeBtn.dataset.active = '1';
    eyeBtn.innerHTML = SVG_EYE;
    window.setTimeout(() => {
      const s = getSettings();
      const hidden = s.ghost.enabled && s.ghost.hideStorySeen;
      eyeBtn.dataset.active = '0';
      eyeBtn.innerHTML = hidden ? SVG_EYE_OFF : SVG_EYE;
    }, 2500);
  };

  return {
    handleRepost,
    handlePin,
    handleOpenRawTab,
    handleDownload,
    handleStoryPhoto,
    handleStoryEye,
  };
}

function mountOrUpdateOverlay(
  stage: HTMLElement,
  mode: 'story' | 'video',
  video: HTMLVideoElement | null,
  getSettings: () => NistaSettings,
  callbacks: OverlayCallbacks,
): void {
  if (window.getComputedStyle(stage).position === 'static') {
    stage.style.position = 'relative';
  }
  stage.classList.add(STAGE_CLASS);
  bindHoverStageState(stage);

  let overlay = stage.querySelector(`:scope > .${OVERLAY_CLASS}`) as
    | (HTMLElement & {
        __nistaVideo?: HTMLVideoElement | null;
        __nistaMode?: 'story' | 'video';
        __nistaSyncSeek?: () => void;
      })
    | null;

  const settings = getSettings();
  const showEye =
    mode === 'story' && settings.ghost.enabled && settings.ghost.hideStorySeen;

  if (overlay && overlay.__nistaMode === mode) {
    overlay.__nistaVideo = video;
    overlay.__nistaSyncSeek?.();
    const existingEye = overlay.querySelector('[data-role="eye"]') as HTMLButtonElement | null;
    if (mode === 'story') {
      if (showEye && !existingEye) {
        // Rebuild Story row if Ghost Story Seen toggled ON
        overlay.remove();
        overlay = null;
      } else if (!showEye && existingEye) {
        existingEye.remove();
      } else if (existingEye && existingEye.dataset.active !== '1') {
        existingEye.innerHTML = SVG_EYE_OFF;
      }
    }
    if (overlay) return;
  }
  overlay?.remove();

  const rootEl = document.createElement('div') as HTMLElement & {
    __nistaVideo?: HTMLVideoElement | null;
    __nistaMode?: 'story' | 'video';
    __nistaSyncSeek?: () => void;
  };
  rootEl.className = OVERLAY_CLASS;
  rootEl.__nistaVideo = video;
  rootEl.__nistaMode = mode;

  const seekBar = createSeekBar(stage, () => rootEl.__nistaVideo ?? null) as HTMLElement & {
    __nistaSync?: () => void;
  };
  rootEl.__nistaSyncSeek = () => seekBar.__nistaSync?.();
  rootEl.appendChild(seekBar);

  ensureHoverPinSyncListener();

  const handlers = buildActionHandlers(
    () => findContextRoot(stage, mode === 'story'),
    () => rootEl.__nistaVideo ?? null,
    getSettings,
    callbacks,
    mode,
  );

  const actions = document.createElement('div');
  actions.className = mode === 'story' ? 'nista-story-hover-row' : 'nista-hover-actions';

  if (mode === 'story' && showEye) {
    const eyeBtn = makeCircleBtn(
      SVG_EYE_OFF,
      'Ghost ON (hidden). Click to mark this story as viewed.',
      'eye',
      () => handlers.handleStoryEye(eyeBtn),
    );
    actions.appendChild(eyeBtn);
  }

  if (mode === 'story') {
    const loopBtn = makeCircleBtn(
      SVG_LOOP,
      settings.ux.loopStories
        ? 'Auto-loop Story ON (click to let stories auto-advance)'
        : 'Auto-loop Story OFF (click to loop this story)',
      'loop',
      () => {
        const nextVal = !getSettings().ux.loopStories;
        loopBtn.dataset.active = nextVal ? '1' : '0';
        loopBtn.title = nextVal
          ? 'Auto-loop Story ON (click to let stories auto-advance)'
          : 'Auto-loop Story OFF (click to loop this story)';
        void chrome.runtime.sendMessage({
          type: 'NISTA_UPDATE_SETTINGS',
          patch: { ux: { loopStories: nextVal } },
        });
        emitToast(nextVal ? 'Story auto-loop ON' : 'Story auto-loop OFF');
      },
    );
    loopBtn.dataset.active = settings.ux.loopStories ? '1' : '0';
    actions.appendChild(loopBtn);

    actions.appendChild(
      makeCircleBtn(
        SVG_IMAGE,
        'Download clean Story image',
        'photo',
        handlers.handleStoryPhoto,
      ),
    );
  }

  actions.appendChild(
    makeCircleBtn(SVG_REPOST, 'Repost', 'repost', handlers.handleRepost),
  );

  const pinBtn = makeCircleBtn(SVG_PIN, 'Pin to Nista', 'pin', () =>
    handlers.handlePin(pinBtn),
  );
  actions.appendChild(pinBtn);

  actions.appendChild(
    makeCircleBtn(
      SVG_NEW_TAB,
      'Open raw media in new tab',
      'newtab',
      handlers.handleOpenRawTab,
    ),
  );

  actions.appendChild(
    makeCircleBtn(SVG_DOWNLOAD, 'Download media', 'download', handlers.handleDownload),
  );

  rootEl.appendChild(actions);
  stage.appendChild(rootEl);

  // Stamp pin key and sync initial pin state asynchronously
  void resolveMediaContextFromElement(
    findContextRoot(stage, mode === 'story'),
    rootEl.__nistaVideo ?? null,
  )
    .then(async (ctx) => {
      if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
      const pinned = await isItemPinned(ctx.key);
      applyHoverPinState(pinBtn, pinned);
    })
    .catch(() => {});
}

function syncStoryEyeFallback(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  const onStories = /^\/stories\//i.test(location.pathname);
  const existing = document.getElementById(STORY_EYE_FALLBACK_ID) as HTMLButtonElement | null;
  const shouldShow =
    onStories &&
    !settings.ux.videoControlsEnabled &&
    settings.ghost.enabled &&
    settings.ghost.hideStorySeen;

  if (!shouldShow) {
    existing?.remove();
    return;
  }

  if (existing) return;

  const btn = document.createElement('button');
  btn.id = STORY_EYE_FALLBACK_ID;
  btn.type = 'button';
  btn.className = 'nista-story-eye-fallback';
  btn.title = 'Ghost ON (hidden). Click to mark this story as viewed.';
  btn.setAttribute('aria-label', 'Mark story viewed');
  btn.innerHTML = SVG_EYE_OFF;
  btn.addEventListener('click', (e) => {
    stopNativePointerEvent(e);
    callbacks.onManualMarkStorySeen();
    btn.classList.add('active-eye');
    btn.innerHTML = SVG_EYE;
    window.setTimeout(() => {
      btn.classList.remove('active-eye');
      btn.innerHTML = SVG_EYE_OFF;
    }, 2500);
  });
  document.body.appendChild(btn);
}

function clearAllHoverOverlays(): void {
  document.querySelectorAll(`.${OVERLAY_CLASS}`).forEach((el) => el.remove());
  document.querySelectorAll(`.${STAGE_CLASS}`).forEach((el) => {
    el.classList.remove(STAGE_CLASS, 'nista-hover-active', 'nista-dragging');
  });
}

export function syncHoverControls(
  getSettingsOrValue: NistaSettings | (() => NistaSettings),
  callbacks: OverlayCallbacks,
): void {
  const getSettings =
    typeof getSettingsOrValue === 'function' ? getSettingsOrValue : () => getSettingsOrValue;
  const settings = getSettings();

  syncStoryEyeFallback(settings, callbacks);

  if (!settings.ux.videoControlsEnabled) {
    clearAllHoverOverlays();
    return;
  }

  const activeStages = new Set<HTMLElement>();
  const isStory = /^\/stories\//i.test(location.pathname);

  if (isStory) {
    // Active Story stage: support BOTH <video> and <img> Stories
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
      if (v.closest('#nista-shadow-root-host')) return false;
      const r = v.getBoundingClientRect();
      return r.width >= 180 && r.height >= 240;
    });

    let activeVideo: HTMLVideoElement | null = null;
    let bestVideoArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestVideoArea) {
        bestVideoArea = area;
        activeVideo = v;
      }
    }

    let targetMedia: HTMLElement | null = activeVideo;
    if (!targetMedia) {
      const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
        if (img.closest('#nista-shadow-root-host')) return false;
        if (img.alt?.toLowerCase().includes('profile picture')) return false;
        const r = img.getBoundingClientRect();
        return r.width >= 200 && r.height >= 240;
      });
      const centerX = window.innerWidth / 2;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const img of imgs) {
        const r = img.getBoundingClientRect();
        const dist = Math.abs(r.left + r.width / 2 - centerX);
        if (dist < bestScore) {
          bestScore = dist;
          targetMedia = img;
        }
      }
    }

    if (targetMedia) {
      applyStoryAutoLoop(activeVideo, getSettings);
      const stage = findStoryStage(targetMedia);
      activeStages.add(stage);
      mountOrUpdateOverlay(stage, 'story', activeVideo, getSettings, callbacks);
    }
  } else {
    // Reels (/reels/, /reel/) & Feed/Profile <video> players
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
      if (v.closest('#nista-shadow-root-host')) return false;
      const r = v.getBoundingClientRect();
      return r.width >= 200 && r.height >= 180;
    });

    for (const video of videos) {
      const stage = findEnclosingStage(video);
      if (activeStages.has(stage)) continue;
      activeStages.add(stage);
      mountOrUpdateOverlay(stage, 'video', video, getSettings, callbacks);
    }
  }

  // Prune stale overlays from stages that no longer host active media
  document.querySelectorAll(`.${OVERLAY_CLASS}`).forEach((overlay) => {
    const parent = overlay.parentElement;
    if (!parent || !activeStages.has(parent)) {
      overlay.remove();
      parent?.classList.remove(STAGE_CLASS, 'nista-hover-active', 'nista-dragging');
    }
  });
}

export function attachHoverControls(
  getSettings: () => NistaSettings,
  callbacks: OverlayCallbacks,
): () => void {
  const run = () => syncHoverControls(getSettings, callbacks);
  const timer = window.setInterval(run, 900);
  run();

  return () => {
    window.clearInterval(timer);
  };
}
