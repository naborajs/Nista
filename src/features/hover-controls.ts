import {
  buildStructuredPath,
  formatTimestampForFile,
  sanitizeFilename,
} from '../shared/format';
import { isExtAlive, safeSendBg } from '../shared/runtime';
import { getPinnedItems, isItemPinned } from '../storage/db';
import type { NistaSettings } from '../shared/types';
import type { OverlayCallbacks } from './dom-overlays';
import {
  resolveDirectMediaResult,
  resolveMediaContextFromElement,
  togglePinForContext,
} from './media-actions';

const PORTAL_ID = 'nista-media-portal';
const STORY_EYE_FALLBACK_ID = 'nista-story-eye-fallback';
const BOUND_LOOP_VIDEOS = new WeakSet<HTMLVideoElement>();
const BOUND_PORTAL_VIDEOS = new WeakSet<HTMLVideoElement>();
const STORY_VIEWED_PATHS = new Set<string>();
let hoverPinSyncRegistered = false;

// Clean crisp bare monochrome icons (drop shadow for legibility over any media)
const SVG_PIN = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
const SVG_PIN_FILLED = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
const SVG_NEW_TAB = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
const SVG_DOWNLOAD = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>`;
const SVG_IMAGE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5L6 21"/></svg>`;
const SVG_EYE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M9.9 9.9a3 3 0 0 0 4.24 4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
const SVG_PLAY = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
const SVG_PAUSE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
const SVG_FULLSCREEN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>`;
const SVG_VOL_ON = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const SVG_VOL_OFF = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

function findNativeIgMuteBtn(video: HTMLVideoElement): HTMLElement | null {
  const root = findContextRoot(video, false);
  const scopes = [video.parentElement, root, root.parentElement].filter(Boolean) as HTMLElement[];
  for (const scope of scopes) {
    const svg = scope.querySelector(
      'svg[aria-label="Audio is muted"], svg[aria-label="Audio is playing"], svg[aria-label="Toggle audio"], svg[aria-label="Mute"], svg[aria-label="Unmute"]',
    );
    if (svg && !svg.closest('#nista-media-portal, #nista-shadow-root-host')) {
      return (svg.closest('button, div[role="button"]') || svg.parentElement) as HTMLElement | null;
    }
  }
  return null;
}

// Precisely hide IG's native mute button AND its dark round/pill wrapper on Home/Profile feed articles ONLY.
// On /reels/, keep Instagram's native sound button untouched per user preference.
function hideNativeMuteWrappers(): void {
  if (/^\/reels?(?:\/|$)/i.test(location.pathname) || /^\/stories\//i.test(location.pathname)) {
    // Un-hide any previously tagged mute wrappers when navigating back into /reels/
    document.querySelectorAll('[data-nista-hidden-mute="1"]').forEach((el) => {
      el.removeAttribute('data-nista-hidden-mute');
    });
    return;
  }
  const svgs = document.querySelectorAll(
    'article svg[aria-label="Audio is muted"], article svg[aria-label="Audio is playing"], article svg[aria-label="Toggle audio"], article svg[aria-label="Mute"], article svg[aria-label="Unmute"]',
  );
  for (const svg of svgs) {
    if (svg.closest('#nista-media-portal, #nista-shadow-root-host')) continue;
    let cur = svg.parentElement;
    let target: HTMLElement | null = null;
    for (let i = 0; cur && cur.tagName !== 'ARTICLE' && cur.tagName !== 'MAIN' && i < 6; i += 1) {
      if (cur.querySelector('video, img')) break;
      const r = cur.getBoundingClientRect();
      // Only compact button/pill wrappers (<= 72px wide, <= 160px tall for IG's hover volume slider pill)
      if (r.width > 0 && r.width <= 72 && r.height > 0 && r.height <= 160) {
        target = cur;
      }
      cur = cur.parentElement;
    }
    if (target) {
      target.setAttribute('data-nista-hidden-mute', '1');
    }
  }
}

function bindVideoLiveSync(video: HTMLVideoElement | null): void {
  if (!video || BOUND_PORTAL_VIDEOS.has(video)) return;
  BOUND_PORTAL_VIDEOS.add(video);
  const onSync = () => {
    if (portalState?.activeVideo === video) syncPortalSlider();
  };
  for (const evt of ['play', 'pause', 'timeupdate', 'volumechange', 'seeked', 'loadedmetadata'] as const) {
    video.addEventListener(evt, onSync);
  }
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function emitToast(msg: string, isError = false): void {
  window.dispatchEvent(new CustomEvent('nista:toast', { detail: { msg, isError } }));
}

function stopHard(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
  if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
}

function guardElement(el: HTMLElement): void {
  for (const evt of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend'] as const) {
    el.addEventListener(evt, (e) => {
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    });
  }
}

function applyPinBtn(btn: HTMLButtonElement, pinned: boolean): void {
  btn.dataset.active = pinned ? '1' : '0';
  btn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
  btn.innerHTML = pinned ? SVG_PIN_FILLED : SVG_PIN;
  btn.title = pinned ? 'Pinned in Nista (click to unpin)' : 'Pin to Nista';
}

function ensurePinSync(): void {
  if (hoverPinSyncRegistered) return;
  hoverPinSyncRegistered = true;
  window.addEventListener('nista:counts-changed', () => {
    void getPinnedItems(500)
      .then((items) => {
        const keys = new Set(items.map((i) => i.key));
        document.querySelectorAll('button[data-nista-pin-key]').forEach((el) => {
          if (!(el instanceof HTMLButtonElement)) return;
          const k = el.getAttribute('data-nista-pin-key') || '';
          if (k) applyPinBtn(el, keys.has(k));
        });
      })
      .catch(() => {});
  });
}

let pausedPhotoStorySig = '';
let storyLoopFastTimer: number | null = null;

function ensureStoryLoopFastTimer(getSettings: () => NistaSettings): void {
  if (storyLoopFastTimer !== null) return;
  storyLoopFastTimer = window.setInterval(() => {
    if (!isExtAlive()) {
      if (storyLoopFastTimer !== null) window.clearInterval(storyLoopFastTimer);
      storyLoopFastTimer = null;
      return;
    }
    if (!/^\/stories\//i.test(location.pathname)) {
      pausedPhotoStorySig = '';
      return;
    }
    if (!getSettings().ux.loopStories) return;
    if (portalState?.dragging || document.documentElement.dataset.nistaScrubbing === '1') return;

    const videos = document.querySelectorAll('video');
    for (const v of videos) {
      if (v.closest('#nista-shadow-root-host')) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) continue;
      if (!v.loop) v.loop = true;
      if (v.paused || !Number.isFinite(v.duration) || v.duration <= 0.6) continue;
      const margin = v.duration > 1.5 ? 0.45 : 0.2;
      if (v.duration - v.currentTime <= margin) {
        v.currentTime = 0;
        void v.play().catch(() => {});
      }
    }
  }, 60);
}

function tryPausePhotoStoryCountdown(mediaSig: string, getSettings: () => NistaSettings): void {
  if (!mediaSig || !getSettings().ux.loopStories) return;
  if (pausedPhotoStorySig === mediaSig) return;
  const pauseSvgs = Array.from(document.querySelectorAll('svg[aria-label="Pause"]'));
  for (const svg of pauseSvgs) {
    if (svg.closest('#nista-shadow-root-host, #nista-media-portal')) continue;
    const btn = svg.closest('button, div[role="button"]') as HTMLElement | null;
    if (!btn) continue;
    const r = btn.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.top >= 0 && r.top < 240) {
      pausedPhotoStorySig = mediaSig;
      btn.click();
      return;
    }
  }
}

function applyStoryAutoLoop(video: HTMLVideoElement | null, getSettings: () => NistaSettings): void {
  ensureStoryLoopFastTimer(getSettings);
  if (!video) return;
  const enabled = getSettings().ux.loopStories;
  if (video.loop !== enabled) video.loop = enabled;
  if (BOUND_LOOP_VIDEOS.has(video)) return;
  BOUND_LOOP_VIDEOS.add(video);

  const enforceLoopProp = () => {
    if (!/^\/stories\//i.test(location.pathname)) return;
    if (!getSettings().ux.loopStories) return;
    if (!video.loop) video.loop = true;
  };
  for (const evt of ['loadedmetadata', 'canplay', 'play', 'playing', 'durationchange'] as const) {
    video.addEventListener(evt, enforceLoopProp);
  }

  video.addEventListener('timeupdate', () => {
    if (!/^\/stories\//i.test(location.pathname)) return;
    if (!getSettings().ux.loopStories) return;
    if (portalState?.dragging || document.documentElement.dataset.nistaScrubbing === '1') return;
    if (video.paused || !Number.isFinite(video.duration) || video.duration <= 0.6) return;
    const margin = video.duration > 1.5 ? 0.45 : 0.2;
    if (video.duration - video.currentTime <= margin) {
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

function isOwnStoryOpen(root: HTMLElement): boolean {
  const text = root.textContent || '';
  if (/\bSeen by\s+\d+/i.test(text) || /\bNo views yet\b/i.test(text)) return true;
  const m = location.pathname.match(/^\/stories\/([A-Za-z0-9._]+)\/?/i);
  const storyUser = m?.[1]?.toLowerCase();
  if (!storyUser) return false;
  const navLinks = Array.from(
    document.querySelectorAll('nav a[href^="/"], [data-nista-ig-sidebar="1"] a[href^="/"]'),
  );
  for (const a of navLinks) {
    if (a.querySelector('img[alt*="profile picture" i]')) {
      const href = (a.getAttribute('href') || '').replace(/^\/|\/$/g, '').toLowerCase();
      if (href && href === storyUser) return true;
    }
  }
  return false;
}

function findContextRoot(mediaEl: HTMLElement, isStory: boolean): HTMLElement {
  if (isStory) {
    const dlg = mediaEl.closest('div[role="dialog"]') as HTMLElement | null;
    if (dlg) return dlg;
    let best = mediaEl.parentElement || mediaEl;
    let cur = mediaEl.parentElement;
    for (let i = 0; cur && cur !== document.body && i < 8; i += 1) {
      if (cur.matches('main')) break;
      if (cur.querySelectorAll('video').length > 1) break;
      best = cur;
      if (cur.matches('section')) break;
      cur = cur.parentElement;
    }
    return best;
  }
  const art = mediaEl.closest('article') as HTMLElement | null;
  if (art) return art;
  let best = mediaEl.parentElement || mediaEl;
  let cur = mediaEl.parentElement;
  for (let i = 0; cur && cur !== document.body && i < 8; i += 1) {
    if (cur.matches('main')) break;
    if (cur.querySelectorAll('video').length > 1) break;
    best = cur;
    cur = cur.parentElement;
  }
  return best;
}

function findReelRightRail(video: HTMLVideoElement, root: HTMLElement): HTMLElement | null {
  const scopes = [root, root.parentElement, video.closest('section'), video.closest('div[role="main"]')].filter(
    Boolean,
  ) as HTMLElement[];
  const vRect = video.getBoundingClientRect();

  for (const scope of scopes) {
    const svgs = Array.from(
      scope.querySelectorAll(
        'svg[aria-label="Save"], svg[aria-label="Remove"], svg[aria-label="Unsave"], svg[aria-label="Like"], svg[aria-label="Unlike"]',
      ),
    );
    let best: HTMLElement | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const svg of svgs) {
      if (svg.closest('#nista-shadow-root-host, #nista-media-portal')) continue;
      let cur: HTMLElement | null = svg.parentElement;
      for (let i = 0; cur && cur !== scope && cur !== document.body && i < 9; i += 1) {
        const r = cur.getBoundingClientRect();
        const st = window.getComputedStyle(cur);
        if (
          st.display === 'flex' &&
          st.flexDirection === 'column' &&
          r.width >= 32 &&
          r.width <= 120 &&
          r.height >= 160 &&
          r.left >= vRect.right - 24 &&
          r.left <= vRect.right + 160
        ) {
          const d = Math.abs(r.left - vRect.right);
          if (d < bestDist) {
            bestDist = d;
            best = cur;
          }
          break;
        }
        cur = cur.parentElement;
      }
    }
    if (best) return best;
  }
  return null;
}

function makeBareIconBtn(
  html: string,
  title: string,
  role: string,
  onClick: () => void | Promise<void>,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.dataset.role = role;
  btn.innerHTML = html;
  Object.assign(btn.style, {
    width: '30px',
    height: '30px',
    border: 'none',
    borderRadius: '0',
    background: 'transparent',
    color: '#ffffff',
    padding: '0',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.88))',
    transition: 'transform 0.12s ease, opacity 0.12s ease',
    opacity: '0.92',
  });
  btn.addEventListener('pointerenter', () => {
    btn.style.opacity = '1';
    btn.style.transform = 'scale(1.12)';
  });
  btn.addEventListener('pointerleave', () => {
    btn.style.opacity = '0.92';
    btn.style.transform = 'scale(1)';
  });
  // Trigger immediately on pointerdown for zero-lag responsiveness on Stories & Reels
  btn.addEventListener('pointerdown', (e) => {
    stopHard(e);
    btn.style.transform = 'scale(0.9)';
    btn.style.opacity = '0.6';
    window.setTimeout(() => {
      if (btn.isConnected) {
        btn.style.transform = 'scale(1)';
        btn.style.opacity = '0.92';
      }
    }, 180);
    void onClick();
  });
  btn.addEventListener('click', stopHard);
  btn.addEventListener('pointerup', stopHard);
  btn.addEventListener('mousedown', stopHard);
  btn.addEventListener('mouseup', stopHard);
  return btn;
}

function toggleNativeFullscreen(media: HTMLElement): void {
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {});
    return;
  }
  // Native HTML5 fullscreen works cleanly on live <video> (even blob MSE streams!) AND <img> Stories!
  const m = media as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  if (typeof m.requestFullscreen === 'function') {
    void m.requestFullscreen().catch(() => {
      if (typeof m.webkitRequestFullscreen === 'function') void m.webkitRequestFullscreen();
    });
  } else if (typeof m.webkitRequestFullscreen === 'function') {
    void m.webkitRequestFullscreen();
  }
}

interface PortalState {
  portal: HTMLElement;
  bar: HTMLElement;
  row: HTMLElement;
  playBtn: HTMLButtonElement;
  slider: HTMLInputElement;
  timeLabel: HTMLSpanElement;
  muteBtn: HTMLButtonElement;
  fsBtn: HTMLButtonElement;
  volPop: HTMLElement;
  volSlider: HTMLInputElement;
  volPct: HTMLSpanElement;
  volOpen: boolean;
  volDragging: boolean;
  volHideTimer: number | null;
  lastNonZeroVol: number;
  storyRow: HTMLElement;
  activeMedia: HTMLElement | null;
  activeVideo: HTMLVideoElement | null;
  mode: 'none' | 'story' | 'video';
  storyKey: string;
  storyMediaSig: string;
  dragging: boolean;
  lastCallbacks: OverlayCallbacks | null;
  lastGetSettings: (() => NistaSettings) | null;
  anchorBottom: number | null;
}

let portalState: PortalState | null = null;
let savedSessionVolume = 0.8;
let lastMouseX = -1;
let lastMouseY = -1;
let eventsBound = false;

function paintVolumeSlider(st: PortalState, vol: number): void {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(vol) ? vol : 0));
  const pct = Math.round(clamped * 100);
  st.volSlider.value = String(pct);
  st.volPct.textContent = `${pct}%`;
  st.volSlider.style.setProperty(
    'background',
    `linear-gradient(to top, #ffffff 0%, #ffffff ${pct}%, rgba(255,255,255,0.28) ${pct}%, rgba(255,255,255,0.28) 100%)`,
  );
}

function positionVolumePopover(st: PortalState): void {
  const btnRect = st.muteBtn.getBoundingClientRect();
  if (btnRect.width === 0 || btnRect.height === 0) return;
  const popW = 30;
  const popH = 114;
  const left = Math.min(
    Math.max(8, btnRect.left + btnRect.width / 2 - popW / 2),
    window.innerWidth - popW - 8,
  );
  const onTop = /^\/reels?(?:\/|$)/i.test(location.pathname) || st.mode === 'story';
  const top = onTop
    ? Math.min(btnRect.bottom + 6, window.innerHeight - popH - 8)
    : Math.max(8, btnRect.top - popH - 6);
  st.volPop.style.left = `${left}px`;
  st.volPop.style.top = `${top}px`;
}

function openVolumePopover(st: PortalState): void {
  if (st.volHideTimer !== null) {
    window.clearTimeout(st.volHideTimer);
    st.volHideTimer = null;
  }
  st.volOpen = true;
  if (st.activeVideo) {
    const cur = st.activeVideo.muted ? 0 : st.activeVideo.volume;
    paintVolumeSlider(st, cur);
  }
  positionVolumePopover(st);
  st.volPop.classList.add('nista-vol-open');
}

function scheduleCloseVolumePopover(st: PortalState, delayMs = 200): void {
  if (st.volDragging) return;
  if (st.volHideTimer !== null) window.clearTimeout(st.volHideTimer);
  st.volHideTimer = window.setTimeout(() => {
    st.volHideTimer = null;
    if (st.volDragging) return;
    st.volOpen = false;
    st.volPop.classList.remove('nista-vol-open');
  }, delayMs);
}

function applyVideoVolume(st: PortalState, vol: number): void {
  const v = st.activeVideo;
  const clamped = Math.min(1, Math.max(0, Number.isFinite(vol) ? vol : 0));
  if (clamped > 0.01) {
    st.lastNonZeroVol = clamped;
    savedSessionVolume = clamped;
  }
  paintVolumeSlider(st, clamped);
  st.muteBtn.innerHTML = clamped <= 0.005 ? SVG_VOL_OFF : SVG_VOL_ON;
  if (!v) return;
  const wasMuted = v.muted;
  v.volume = clamped;
  const shouldMute = clamped <= 0.005;
  if (wasMuted !== shouldMute) {
    const nativeBtn = findNativeIgMuteBtn(v);
    if (nativeBtn) {
      nativeBtn.click();
    }
    v.muted = shouldMute;
  }
  v.volume = clamped;
}

function getOrCreatePortal(): PortalState {
  if (portalState && portalState.portal.isConnected) return portalState;

  document.getElementById(PORTAL_ID)?.remove();
  const portal = document.createElement('div');
  portal.id = PORTAL_ID;
  Object.assign(portal.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '2147483635',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  });

  // Strictly transparent portal bar:
  // - Reels & Stories: single slim row ABOVE the top edge (Pause | full seek line | time)
  // - Home / Profile videos: bottom row (Pause | time ........ Fullscreen) + full seek line along bottom edge
  const bar = document.createElement('div');
  bar.id = 'nista-portal-bar';
  Object.assign(bar.style, {
    position: 'fixed',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: '8px',
    height: '22px',
    padding: '0 4px',
    pointerEvents: 'none',
    boxSizing: 'border-box',
  });
  guardElement(bar);

  const row = document.createElement('div');
  Object.assign(row.style, {
    display: 'none',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    padding: '0 6px 4px 4px',
    boxSizing: 'border-box',
  });

  const leftGrp = document.createElement('div');
  Object.assign(leftGrp.style, {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
  });

  const rightGrp = document.createElement('div');
  Object.assign(rightGrp.style, {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '14px',
  });

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.title = 'Play / Pause';
  Object.assign(playBtn.style, {
    color: '#ffffff',
    cursor: 'pointer',
    padding: '3px',
    minWidth: '24px',
    minHeight: '24px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
    filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.92))',
  });
  playBtn.innerHTML = SVG_PAUSE;
  playBtn.addEventListener('pointerdown', (e) => {
    stopHard(e);
    const v = portalState?.activeVideo;
    if (!v) return;
    if (v.paused) {
      playBtn.innerHTML = SVG_PAUSE;
      void v.play().catch(() => {});
    } else {
      playBtn.innerHTML = SVG_PLAY;
      v.pause();
    }
    syncPortalSlider();
  });
  playBtn.addEventListener('click', stopHard);
  playBtn.addEventListener('pointerup', stopHard);
  playBtn.addEventListener('mousedown', stopHard);
  playBtn.addEventListener('mouseup', stopHard);

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '1000';
  slider.step = '1';
  slider.value = '0';
  slider.className = 'nista-seek-range';
  slider.setAttribute('aria-label', 'Seek video');
  Object.assign(slider.style, {
    flex: '1 1 auto',
    width: '100%',
    minWidth: '80px',
    cursor: 'pointer',
    pointerEvents: 'auto',
  });
  guardElement(slider);

  const timeLabel = document.createElement('span');
  timeLabel.textContent = '0:00 / 0:00';
  Object.assign(timeLabel.style, {
    color: '#ffffff',
    fontSize: '11px',
    fontWeight: '600',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    flexShrink: '0',
    textShadow: '0 1px 5px rgba(0,0,0,0.95)',
  });

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.title = 'Mute / Unmute';
  Object.assign(muteBtn.style, {
    color: '#ffffff',
    cursor: 'pointer',
    padding: '3px',
    minWidth: '24px',
    minHeight: '24px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
    filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.92))',
  });
  muteBtn.innerHTML = SVG_VOL_OFF;
  muteBtn.addEventListener('pointerdown', (e) => {
    stopHard(e);
    const st = portalState;
    const v = st?.activeVideo;
    if (!st || !v) return;
    const isMutedNow = v.muted || v.volume <= 0.005;
    if (isMutedNow) {
      const restore = st.lastNonZeroVol > 0.02 ? st.lastNonZeroVol : savedSessionVolume;
      applyVideoVolume(st, restore);
    } else {
      if (v.volume > 0.02) {
        st.lastNonZeroVol = v.volume;
        savedSessionVolume = v.volume;
      }
      applyVideoVolume(st, 0);
    }
    syncPortalSlider();
  });
  muteBtn.addEventListener('pointerenter', () => {
    if (portalState) openVolumePopover(portalState);
  });
  muteBtn.addEventListener('pointerleave', () => {
    if (portalState) scheduleCloseVolumePopover(portalState, 240);
  });
  muteBtn.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      stopHard(e);
      const st = portalState;
      const v = st?.activeVideo;
      if (!st || !v) return;
      const base = v.muted ? 0 : v.volume;
      const next = base + (e.deltaY < 0 ? 0.05 : -0.05);
      applyVideoVolume(st, next);
      openVolumePopover(st);
    },
    { passive: false },
  );
  muteBtn.addEventListener('click', stopHard);
  muteBtn.addEventListener('pointerup', stopHard);
  muteBtn.addEventListener('mousedown', stopHard);
  muteBtn.addEventListener('mouseup', stopHard);

  // Sleek hover-only vertical volume slider capsule (sibling of #nista-portal-bar)
  const volPop = document.createElement('div');
  volPop.id = 'nista-portal-volume-pop';
  guardElement(volPop);

  const volSlider = document.createElement('input');
  volSlider.type = 'range';
  volSlider.min = '0';
  volSlider.max = '100';
  volSlider.step = '1';
  volSlider.value = String(Math.round(savedSessionVolume * 100));
  volSlider.className = 'nista-vol-range';
  volSlider.setAttribute('aria-label', 'Volume');
  guardElement(volSlider);

  const volPct = document.createElement('span');
  volPct.className = 'nista-vol-pct';
  volPct.textContent = `${Math.round(savedSessionVolume * 100)}%`;

  volPop.appendChild(volSlider);
  volPop.appendChild(volPct);

  volPop.addEventListener('pointerenter', () => {
    if (portalState) openVolumePopover(portalState);
  });
  volPop.addEventListener('pointerleave', () => {
    if (portalState) scheduleCloseVolumePopover(portalState, 180);
  });
  volPop.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      stopHard(e);
      const st = portalState;
      const v = st?.activeVideo;
      if (!st || !v) return;
      const base = v.muted ? 0 : v.volume;
      applyVideoVolume(st, base + (e.deltaY < 0 ? 0.05 : -0.05));
    },
    { passive: false },
  );
  volSlider.addEventListener('pointerdown', () => {
    if (portalState) portalState.volDragging = true;
  });
  volSlider.addEventListener('input', () => {
    if (!portalState) return;
    applyVideoVolume(portalState, Number(volSlider.value) / 100);
  });
  volSlider.addEventListener('change', () => {
    if (!portalState) return;
    applyVideoVolume(portalState, Number(volSlider.value) / 100);
    portalState.volDragging = false;
  });
  window.addEventListener(
    'pointerup',
    () => {
      if (portalState && portalState.volDragging) {
        portalState.volDragging = false;
      }
    },
    { passive: true },
  );

  const fsBtn = document.createElement('button');
  fsBtn.type = 'button';
  fsBtn.title = 'Fullscreen Video';
  Object.assign(fsBtn.style, {
    color: '#ffffff',
    cursor: 'pointer',
    padding: '3px',
    minWidth: '24px',
    minHeight: '24px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
    filter: 'drop-shadow(0 1px 4px rgba(0,0,0,0.92))',
  });
  fsBtn.innerHTML = SVG_FULLSCREEN;
  fsBtn.addEventListener('pointerdown', (e) => {
    stopHard(e);
    const v = portalState?.activeVideo;
    if (v) toggleNativeFullscreen(v);
  });
  fsBtn.addEventListener('click', stopHard);
  fsBtn.addEventListener('pointerup', stopHard);
  fsBtn.addEventListener('mousedown', stopHard);
  fsBtn.addEventListener('mouseup', stopHard);

  const paintSlider = (pct: number) => {
    const c = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
    slider.style.setProperty(
      'background',
      `linear-gradient(to right, #ffffff 0%, #ffffff ${c}%, rgba(255,255,255,0.36) ${c}%, rgba(255,255,255,0.36) 100%)`,
      'important',
    );
  };

  const applySeek = () => {
    const st = portalState;
    const v = st?.activeVideo;
    const ratio = Math.min(1, Math.max(0, Number(slider.value) / 1000));
    paintSlider(ratio * 100);
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    const target = ratio * v.duration;
    try {
      v.currentTime = target;
    } catch {
      // ignore media state errors
    }
    timeLabel.textContent = `${fmtTime(target)} / ${fmtTime(v.duration)}`;
  };

  slider.addEventListener('pointerdown', () => {
    if (portalState) portalState.dragging = true;
    document.documentElement.dataset.nistaScrubbing = '1';
  });
  slider.addEventListener('input', applySeek);
  slider.addEventListener('change', () => {
    applySeek();
    if (portalState) portalState.dragging = false;
    delete document.documentElement.dataset.nistaScrubbing;
  });
  window.addEventListener(
    'pointerup',
    () => {
      if (portalState) portalState.dragging = false;
      delete document.documentElement.dataset.nistaScrubbing;
    },
    { passive: true },
  );

  // Initial layout (top-edge inline)
  leftGrp.appendChild(playBtn);
  leftGrp.appendChild(timeLabel);
  rightGrp.appendChild(fsBtn);
  rightGrp.appendChild(muteBtn);
  row.appendChild(leftGrp);
  row.appendChild(rightGrp);

  bar.appendChild(playBtn);
  bar.appendChild(slider);
  bar.appendChild(timeLabel);

  // Bare monochrome Story icon row (NO backgrounds, NO Loop, NO Repost — hover-only)
  const storyRow = document.createElement('div');
  storyRow.id = 'nista-portal-story-row';
  Object.assign(storyRow.style, {
    position: 'fixed',
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: '10px',
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
  });
  guardElement(storyRow);

  portal.appendChild(bar);
  portal.appendChild(volPop);
  portal.appendChild(storyRow);
  document.documentElement.appendChild(portal);

  portalState = {
    portal,
    bar,
    row,
    playBtn,
    slider,
    timeLabel,
    muteBtn,
    fsBtn,
    volPop,
    volSlider,
    volPct,
    volOpen: false,
    volDragging: false,
    volHideTimer: null,
    lastNonZeroVol: savedSessionVolume,
    storyRow,
    activeMedia: null,
    activeVideo: null,
    mode: 'none',
    storyKey: '',
    storyMediaSig: '',
    dragging: false,
    lastCallbacks: null,
    lastGetSettings: null,
    anchorBottom: null,
  };

  if (!eventsBound) {
    eventsBound = true;
    document.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        positionPortal();
      },
      { passive: true, capture: true },
    );
    window.addEventListener('scroll', () => positionPortal(), { passive: true, capture: true });
    window.addEventListener('resize', () => positionPortal(), { passive: true });
  }

  return portalState;
}

function pickBestHoveredVideo(
  videos: HTMLVideoElement[],
  onReels: boolean,
): { video: HTMLVideoElement | null; anchorBottom: number | null } {
  const candidates: Array<{ video: HTMLVideoElement; rect: DOMRect }> = [];
  for (const v of videos) {
    const cs = window.getComputedStyle(v);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const r = v.getBoundingClientRect();
    if (isMouseInsideRect(r, 34, 16, 16)) {
      candidates.push({ video: v, rect: r });
    }
  }
  if (candidates.length === 0) return { video: null, anchorBottom: null };
  if (candidates.length === 1) {
    return { video: candidates[0]!.video, anchorBottom: candidates[0]!.rect.bottom };
  }

  // Multiple overlapping <video> elements (e.g., carousel clip 0:02 + hidden 0:30 music video!)
  const maxHeight = Math.max(...candidates.map((c) => c.rect.height));
  const hasPlayingCandidate = candidates.some((c) => !c.video.paused && c.video.currentTime > 0);
  const topStack =
    lastMouseX >= 0 && lastMouseY >= 0
      ? document.elementsFromPoint(lastMouseX, lastMouseY)
      : [];

  let best = candidates[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const c of candidates) {
    const { video: v, rect: r } = c;
    let score = (r.width * r.height) / 10000;
    if (!v.paused && v.currentTime > 0) score += 1000;
    else if (v.currentTime > 0) score += 200;
    // Penalize paused background-music / audio-only videos so they never steal the seek bar
    if (v.videoWidth > 0 && v.videoWidth <= 16) score -= 1200;
    if (v.paused && v.currentTime === 0 && hasPlayingCandidate) score -= 1000;
    if (v.paused && v.currentTime === 0 && r.height < maxHeight * 0.92) score -= 450;

    if (!onReels) {
      const art = v.closest('article');
      if (art) {
        const ar = art.getBoundingClientRect();
        const artCenter = ar.left + ar.width / 2;
        const vidCenter = r.left + r.width / 2;
        const dist = Math.abs(vidCenter - artCenter);
        if (dist < ar.width * 0.25) score += 180;
        else score -= 300;
      }
      const stackIdx = topStack.indexOf(v);
      if (stackIdx >= 0) score += Math.max(0, 500 - stackIdx * 40);
      // Prefer the video whose bottom sits closest to the outer post media frame bottom
      score += (r.bottom / Math.max(1, window.innerHeight)) * 40;
    } else {
      // On /reels/, prefer the video closest to viewport vertical center
      const cy = window.innerHeight / 2;
      score -= Math.abs(r.top + r.height / 2 - cy) * 0.5;
    }

    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  // Anchor the Home/Profile bar cleanly to the tallest matching video in the same <article>
  // so it never jumps upward into the middle of the post card.
  let anchorBottom = best.rect.bottom;
  if (!onReels) {
    const art = best.video.closest('article');
    if (art) {
      for (const c of candidates) {
        if (c.video.closest('article') === art && c.rect.bottom > anchorBottom) {
          anchorBottom = c.rect.bottom;
        }
      }
    }
  }
  return { video: best.video, anchorBottom };
}
function isMouseInsideRect(r: DOMRect, padTop = 28, padSide = 12, padBot = 12): boolean {
  if (lastMouseX < 0 || lastMouseY < 0) return false;
  return (
    lastMouseX >= r.left - padSide &&
    lastMouseX <= r.right + padSide &&
    lastMouseY >= r.top - padTop &&
    lastMouseY <= r.bottom + padBot
  );
}

function syncPortalSlider(): void {
  const st = portalState;
  if (!st || !st.activeVideo || st.dragging) return;
  const v = st.activeVideo;
  st.playBtn.innerHTML = v.paused ? SVG_PLAY : SVG_PAUSE;
  const effectiveVol = v.muted ? 0 : v.volume;
  st.muteBtn.innerHTML = effectiveVol <= 0.005 ? SVG_VOL_OFF : SVG_VOL_ON;
  if (!st.volDragging) {
    paintVolumeSlider(st, effectiveVol);
  }
  const dur = v.duration;
  const cur = v.currentTime;
  if (Number.isFinite(dur) && dur > 0 && Number.isFinite(cur)) {
    const pct = (cur / dur) * 100;
    st.slider.value = String(Math.round((cur / dur) * 1000));
    st.slider.style.setProperty(
      'background',
      `linear-gradient(to right, #ffffff 0%, #ffffff ${pct}%, rgba(255,255,255,0.36) ${pct}%, rgba(255,255,255,0.36) 100%)`,
      'important',
    );
    st.timeLabel.textContent = `${fmtTime(cur)} / ${fmtTime(dur)}`;
  } else {
    st.slider.value = '0';
    st.timeLabel.textContent = '0:00 / 0:00';
  }
}

function clearHiddenStoryProgress(): void {
  document.querySelectorAll('[data-nista-story-progress="1"]').forEach((el) => {
    el.removeAttribute('data-nista-story-progress');
  });
}

function syncStoryNativeProgressVisibility(activeMedia: HTMLElement | null, hide: boolean): void {
  if (!hide || !activeMedia || !/^\/stories\//i.test(location.pathname)) {
    clearHiddenStoryProgress();
    return;
  }
  const mr = activeMedia.getBoundingClientRect();
  if (mr.width < 120 || mr.height < 120) {
    clearHiddenStoryProgress();
    return;
  }

  let matched: HTMLElement | null = null;
  let scope: HTMLElement | null = activeMedia.parentElement;
  for (let depth = 0; scope && scope !== document.body && depth < 7; depth += 1) {
    if (scope.matches('main')) break;
    const candidates = Array.from(scope.querySelectorAll('div')) as HTMLElement[];
    for (const el of candidates) {
      if (el === activeMedia || el.contains(activeMedia)) continue;
      if (el.closest('#nista-shadow-root-host, #nista-media-portal')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < mr.width * 0.55 || r.width > mr.width + 24) continue;
      if (r.height < 1 || r.height > 18) continue;
      if (r.top < mr.top - 4 || r.top > mr.top + 36) continue;
      if (r.left < mr.left - 12 || r.right > mr.right + 12) continue;
      if (el.querySelector('button, a, img, svg, video, input')) continue;
      if ((el.textContent || '').trim().length > 0) continue;
      // Pick the outermost clean thin progress row (not an individual segment bar)
      if (!matched || r.width > matched.getBoundingClientRect().width) {
        matched = el;
      }
    }
    if (matched) break;
    scope = scope.parentElement;
  }

  document.querySelectorAll('[data-nista-story-progress="1"]').forEach((el) => {
    if (el !== matched) el.removeAttribute('data-nista-story-progress');
  });
  if (matched) {
    matched.setAttribute('data-nista-story-progress', '1');
  }
}

function positionPortal(): void {
  const st = portalState;
  if (!st || !st.activeMedia || !st.activeMedia.isConnected || st.mode === 'none') {
    clearHiddenStoryProgress();
    if (st) {
      st.bar.classList.remove('nista-visible');
      st.bar.style.pointerEvents = 'none';
      st.storyRow.classList.remove('nista-visible');
      st.storyRow.style.pointerEvents = 'none';
      if (!st.volDragging) {
        st.volOpen = false;
        st.volPop.classList.remove('nista-vol-open');
      }
    }
    return;
  }

  const r = st.activeMedia.getBoundingClientRect();
  if (r.width < 120 || r.height < 120 || r.bottom < 0 || r.top > window.innerHeight) {
    clearHiddenStoryProgress();
    st.bar.classList.remove('nista-visible');
    st.bar.style.pointerEvents = 'none';
    st.storyRow.classList.remove('nista-visible');
    st.storyRow.style.pointerEvents = 'none';
    if (!st.volDragging) {
      st.volOpen = false;
      st.volPop.classList.remove('nista-vol-open');
    }
    return;
  }

  const onReels = /^\/reels?(?:\/|$)/i.test(location.pathname);
  const isTopBar = onReels || st.mode === 'story';
  const hovering = st.dragging || st.volOpen || st.volDragging || isMouseInsideRect(r, 38, 14, 14);

  if (st.activeVideo) {
    const width = Math.min(Math.max(220, r.width - 12), window.innerWidth - 20);
    const left = Math.min(Math.max(10, r.left + (r.width - width) / 2), window.innerWidth - width - 10);

    if (isTopBar) {
      // Reels & Stories: sleek SINGLE row tucked cleanly INSIDE the top edge (zero clipping, IG keeps its native sound button on Reels!)
      if (st.row.parentElement === st.bar || st.muteBtn.parentElement === st.bar) {
        st.bar.innerHTML = '';
        st.bar.appendChild(st.playBtn);
        st.bar.appendChild(st.slider);
        st.bar.appendChild(st.timeLabel);
        st.row.style.display = 'none';
      }
      if (!st.volDragging) {
        st.volOpen = false;
        st.volPop.classList.remove('nista-vol-open');
      }
      const insetWidth = Math.min(Math.max(200, r.width - 20), window.innerWidth - 24);
      const insetLeft = Math.min(Math.max(12, r.left + (r.width - insetWidth) / 2), window.innerWidth - insetWidth - 12);
      st.bar.style.flexDirection = 'row';
      st.bar.style.height = '22px';
      st.bar.style.gap = '10px';
      st.bar.style.left = `${insetLeft}px`;
      st.bar.style.top = `${Math.max(6, r.top + (st.mode === 'story' ? 10 : 8))}px`;
      st.bar.style.width = `${insetWidth}px`;
    } else {
      // Home feed & Profile videos: BOTTOM edge (row: Play/Time ... Fullscreen/Mute | slider underneath)
      if (st.row.parentElement !== st.bar) {
        const leftGrp = st.row.firstElementChild as HTMLElement | null;
        const rightGrp = st.row.lastElementChild as HTMLElement | null;
        if (leftGrp) {
          leftGrp.appendChild(st.playBtn);
          leftGrp.appendChild(st.timeLabel);
        }
        if (rightGrp) {
          rightGrp.appendChild(st.fsBtn);
          rightGrp.appendChild(st.muteBtn);
        }
        st.row.style.display = 'flex';
        st.bar.innerHTML = '';
        st.bar.appendChild(st.row);
        st.bar.appendChild(st.slider);
      }
      st.bar.style.flexDirection = 'column';
      st.bar.style.height = 'auto';
      st.bar.style.gap = '4px';
      st.bar.style.left = `${left}px`;
      const effectiveBottom = st.anchorBottom !== null ? Math.max(r.bottom, st.anchorBottom) : r.bottom;
      st.bar.style.top = `${Math.min(effectiveBottom - 38, window.innerHeight - 44)}px`;
      st.bar.style.width = `${width}px`;
    }

    if (hovering) {
      st.bar.classList.add('nista-visible');
      st.bar.style.pointerEvents = 'auto';
      syncPortalSlider();
      if (st.volOpen || st.volDragging) positionVolumePopover(st);
    } else {
      st.bar.classList.remove('nista-visible');
      st.bar.style.pointerEvents = 'none';
      if (!st.volDragging) {
        st.volOpen = false;
        st.volPop.classList.remove('nista-vol-open');
      }
    }
  } else {
    st.bar.classList.remove('nista-visible');
    st.bar.style.pointerEvents = 'none';
    if (!st.volDragging) {
      st.volOpen = false;
      st.volPop.classList.remove('nista-vol-open');
    }
  }

  // Bare Story icons row: hover-only along the upper right space below Story header
  if (st.mode === 'story') {
    syncStoryNativeProgressVisibility(st.activeMedia, Boolean(st.activeVideo && hovering));
    const right = Math.max(14, window.innerWidth - r.right + 14);
    const top = Math.max(52, r.top + 66);
    st.storyRow.style.right = `${right}px`;
    st.storyRow.style.top = `${top}px`;
    st.storyRow.style.left = 'auto';
    st.storyRow.style.bottom = 'auto';
    if (hovering) {
      st.storyRow.classList.add('nista-visible');
      st.storyRow.style.pointerEvents = 'auto';
    } else {
      st.storyRow.classList.remove('nista-visible');
      st.storyRow.style.pointerEvents = 'none';
    }
  } else {
    clearHiddenStoryProgress();
    st.storyRow.classList.remove('nista-visible');
    st.storyRow.style.pointerEvents = 'none';
  }
}

function buildStoryButtons(
  st: PortalState,
  getSettings: () => NistaSettings,
  callbacks: OverlayCallbacks,
): void {
  const settings = getSettings();
  const root = st.activeMedia ? findContextRoot(st.activeMedia, true) : document.body;
  const ownStory = isOwnStoryOpen(root);
  const showEye = !ownStory && settings.ghost.enabled && settings.ghost.hideStorySeen;
  const curKey = location.pathname;
  const viewed = STORY_VIEWED_PATHS.has(curKey);

  st.storyRow.innerHTML = '';

  const getStoryCtx = () => {
    const media = st.activeMedia || document.body;
    return resolveMediaContextFromElement(findContextRoot(media, true), st.activeVideo);
  };

  if (showEye) {
    const eyeBtn = makeBareIconBtn(
      viewed ? SVG_EYE : SVG_EYE_OFF,
      viewed
        ? 'View allowed for THIS story only (next story resets to Ghost).'
        : 'Ghost ON (hidden). Click to mark ONLY this story viewed.',
      'eye',
      () => {
        if (STORY_VIEWED_PATHS.has(location.pathname)) {
          emitToast('Already allowed view for this specific story.');
          return;
        }
        STORY_VIEWED_PATHS.add(location.pathname);
        callbacks.onManualMarkStorySeen();
        eyeBtn.innerHTML = SVG_EYE;
        const allowedTitle = 'View allowed for THIS story only (next story resets to Ghost).';
        eyeBtn.title = allowedTitle;
        eyeBtn.setAttribute('aria-label', allowedTitle);
        emitToast('View allowed for THIS story only — next story stays hidden.');
      },
    );
    st.storyRow.appendChild(eyeBtn);
  }

  st.storyRow.appendChild(
    makeBareIconBtn(SVG_IMAGE, 'Save clean Story image / frame', 'photo', async () => {
      const v = st.activeVideo;
      if (v && v.videoWidth > 0 && v.videoHeight > 0) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          const c = canvas.getContext('2d');
          if (c) {
            c.drawImage(v, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/png');
            const m = location.pathname.match(/^\/stories\/([A-Za-z0-9._]+)\/?/i);
            const user = m?.[1] || 'instagram';
            const cleanUser = sanitizeFilename(user);
            const ts = formatTimestampForFile(Date.now());
            await safeSendBg({
              type: 'NISTA_DOWNLOAD_SINGLE',
              payload: {
                url: dataUrl,
                filename: `${cleanUser}_${ts}_story_frame.png`,
                category: buildStructuredPath('Stories', user),
                reason: 'Story frame image (lossless PNG)',
                mediaType: 'image',
                username: user,
                isDataUrl: true,
              },
            });
            window.dispatchEvent(new CustomEvent('nista:counts-changed'));
            emitToast('Saved Story frame as photo');
            return;
          }
        } catch {
          // fall through to metadata image URL
        }
      }
      const ctx = await getStoryCtx();
      callbacks.onQuickDownload(ctx, 'photo');
    }),
  );

  const pinBtn = makeBareIconBtn(SVG_PIN, 'Pin Story to Nista', 'pin', async () => {
    const ctx = await getStoryCtx();
    if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
    const pinned = callbacks.onTogglePin
      ? await callbacks.onTogglePin(ctx, st.activeMedia || undefined)
      : await togglePinForContext(ctx);
    applyPinBtn(pinBtn, pinned);
    emitToast(pinned ? 'Pinned to Nista' : 'Removed from Pinned');
  });
  st.storyRow.appendChild(pinBtn);

  let prefetchedUrl: string | undefined;
  let prefetchPromise: Promise<{ url?: string; reason?: string }> | null = null;
  const warmPrefetch = () => {
    if (prefetchPromise) return prefetchPromise;
    prefetchPromise = (async () => {
      try {
        const ctx = await getStoryCtx();
        const res = await resolveDirectMediaResult(ctx, st.activeVideo);
        if (res.url) prefetchedUrl = res.url;
        return res;
      } catch {
        return {};
      }
    })();
    return prefetchPromise;
  };
  // Warm cache immediately so clicking "Open in new tab" feels instant (0ms!)
  void warmPrefetch();

  st.storyRow.appendChild(
    makeBareIconBtn(SVG_FULLSCREEN, 'Fullscreen / Zoom Story', 'fullscreen', () => {
      if (st.activeVideo) {
        toggleNativeFullscreen(st.activeVideo);
      } else if (st.activeMedia) {
        toggleNativeFullscreen(st.activeMedia);
      }
    }),
  );

  st.storyRow.appendChild(
    makeBareIconBtn(SVG_NEW_TAB, 'Open media in new tab', 'newtab', async () => {
      if (prefetchedUrl) {
        await safeSendBg({ type: 'NISTA_OPEN_TAB', url: prefetchedUrl });
        return;
      }
      const res = await warmPrefetch();
      if (res.url) {
        prefetchedUrl = res.url;
        await safeSendBg({ type: 'NISTA_OPEN_TAB', url: res.url });
        return;
      }
      emitToast(res.reason || 'Direct CDN link unavailable for this story.', true);
    }),
  );

  st.storyRow.appendChild(
    makeBareIconBtn(SVG_DOWNLOAD, 'Download Story media', 'download', async () => {
      const ctx = await getStoryCtx();
      callbacks.onQuickDownload(ctx, ctx.currentVideoUrl ? 'video' : 'single');
    }),
  );

  void getStoryCtx()
    .then(async (ctx) => {
      if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
      applyPinBtn(pinBtn, await isItemPinned(ctx.key));
    })
    .catch(() => {});
}

function mountReelSideButtons(
  video: HTMLVideoElement,
  callbacks: OverlayCallbacks,
): void {
  const root = findContextRoot(video, false);
  const rail = findReelRightRail(video, root);
  if (!rail || rail.querySelector('.nista-reel-side-actions')) return;

  const box = document.createElement('div');
  box.className = 'nista-reel-side-actions';

  const mkSide = (html: string, title: string, onClick: () => void | Promise<void>) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nista-reel-side-btn';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = html;
    guardElement(b);
    b.addEventListener('click', (e) => {
      stopHard(e);
      void onClick();
    });
    return b;
  };

  box.appendChild(
    mkSide(SVG_DOWNLOAD, 'Download Reel (Nista)', async () => {
      const ctx = await resolveMediaContextFromElement(root, video);
      callbacks.onQuickDownload(ctx, ctx.currentVideoUrl ? 'video' : 'single');
    }),
  );
  box.appendChild(
    mkSide(SVG_FULLSCREEN, 'Fullscreen Video (native)', () => {
      toggleNativeFullscreen(video);
    }),
  );
  const pinSideBtn = mkSide(SVG_PIN, 'Pin Reel to Nista', async () => {
    const ctx = await resolveMediaContextFromElement(root, video);
    if (ctx.key) pinSideBtn.setAttribute('data-nista-pin-key', ctx.key);
    const pinned = callbacks.onTogglePin
      ? await callbacks.onTogglePin(ctx, root)
      : await togglePinForContext(ctx);
    applyPinBtn(pinSideBtn, pinned);
    emitToast(pinned ? 'Pinned to Nista' : 'Removed from Pinned');
  });
  box.appendChild(pinSideBtn);
  box.appendChild(
    mkSide(SVG_NEW_TAB, 'Open raw Reel in new tab', async () => {
      const ctx = await resolveMediaContextFromElement(root, video);
      const res = await resolveDirectMediaResult(ctx, video);
      if (res.url) {
        await safeSendBg({ type: 'NISTA_OPEN_TAB', url: res.url });
        return;
      }
      emitToast(res.reason || 'Direct CDN link unavailable for this Reel.', true);
    }),
  );

  rail.appendChild(box);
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
  const viewed = STORY_VIEWED_PATHS.has(location.pathname);
  btn.innerHTML = viewed ? SVG_EYE : SVG_EYE_OFF;
  btn.classList.toggle('active-eye', viewed);
  btn.title = viewed
    ? 'View allowed for THIS story only (next story resets to Ghost).'
    : 'Ghost ON (hidden). Click to mark ONLY this story viewed.';
  btn.setAttribute('aria-label', btn.title);
  guardElement(btn);
  btn.addEventListener('click', (e) => {
    stopHard(e);
    STORY_VIEWED_PATHS.add(location.pathname);
    callbacks.onManualMarkStorySeen();
    btn.classList.add('active-eye');
    btn.innerHTML = SVG_EYE;
    btn.title = 'View allowed for THIS story only (next story resets to Ghost).';
    btn.setAttribute('aria-label', btn.title);
  });
  document.body.appendChild(btn);
}

export function syncHoverControls(
  getSettingsOrValue: NistaSettings | (() => NistaSettings),
  callbacks: OverlayCallbacks,
): void {
  const getSettings =
    typeof getSettingsOrValue === 'function' ? getSettingsOrValue : () => getSettingsOrValue;
  const settings = getSettings();

  ensurePinSync();
  hideNativeMuteWrappers();
  syncStoryEyeFallback(settings, callbacks);
  document.querySelectorAll('.nista-hover-overlay').forEach((n) => n.remove());

  if (!settings.ux.videoControlsEnabled) {
    clearHiddenStoryProgress();
    if (portalState) {
      portalState.bar.classList.remove('nista-visible');
      portalState.bar.style.pointerEvents = 'none';
      portalState.storyRow.classList.remove('nista-visible');
      portalState.storyRow.style.pointerEvents = 'none';
      portalState.volOpen = false;
      portalState.volPop.classList.remove('nista-vol-open');
    }
    document.querySelectorAll('.nista-reel-side-actions').forEach((n) => n.remove());
    return;
  }

  const st = getOrCreatePortal();
  st.bar.style.display = 'flex';
  st.storyRow.style.display = 'flex';
  st.lastCallbacks = callbacks;
  st.lastGetSettings = getSettings;

  const isStory = /^\/stories\//i.test(location.pathname);
  const onReels = /^\/reels?(?:\/|$)/i.test(location.pathname);

  if (isStory) {
    const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
      if (v.closest('#nista-shadow-root-host')) return false;
      const r = v.getBoundingClientRect();
      return r.width >= 180 && r.height >= 240;
    });
    let activeVideo: HTMLVideoElement | null = null;
    let bestArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      if (r.width * r.height > bestArea) {
        bestArea = r.width * r.height;
        activeVideo = v;
      }
    }
    let target: HTMLElement | null = activeVideo;
    if (!target) {
      const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
        if (img.closest('#nista-shadow-root-host')) return false;
        if (img.alt?.toLowerCase().includes('profile picture')) return false;
        const r = img.getBoundingClientRect();
        return r.width >= 200 && r.height >= 240;
      });
      const cx = window.innerWidth / 2;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const img of imgs) {
        const r = img.getBoundingClientRect();
        const dist = Math.abs(r.left + r.width / 2 - cx);
        if (dist < bestDist) {
          bestDist = dist;
          target = img;
        }
      }
    }

    // Always apply loop guard to EVERY story video (prevents next-slide & post-like drift)
    for (const v of videos) {
      applyStoryAutoLoop(v, getSettings);
    }

    if (target) {
      ensureStoryLoopFastTimer(getSettings);
      bindVideoLiveSync(activeVideo);
      const mediaSig =
        activeVideo?.currentSrc ||
        activeVideo?.src ||
        (target instanceof HTMLImageElement ? target.currentSrc || target.src : '');
      // Pure photo story (no <video> element): pause IG's 5s auto-advance countdown once per slide
      if (!activeVideo && mediaSig) {
        tryPausePhotoStoryCountdown(`${location.pathname}|${mediaSig}`, getSettings);
      }
      const changed =
        st.mode !== 'story' ||
        st.activeMedia !== target ||
        st.storyKey !== location.pathname ||
        st.storyMediaSig !== mediaSig;
      st.mode = 'story';
      st.activeMedia = target;
      st.activeVideo = activeVideo;
      st.storyKey = location.pathname;
      st.storyMediaSig = mediaSig;
      if (changed || st.storyRow.children.length === 0) {
        buildStoryButtons(st, getSettings, callbacks);
      }
      positionPortal();
      return;
    }
    st.mode = 'none';
    st.activeMedia = null;
    st.activeVideo = null;
    positionPortal();
    return;
  }

  // Reels or Home/Profile video cards
  const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
    if (v.closest('#nista-shadow-root-host')) return false;
    const r = v.getBoundingClientRect();
    return r.width >= 200 && r.height >= 160 && r.bottom > 0 && r.top < window.innerHeight;
  });

  if (onReels) {
    for (const v of videos) {
      mountReelSideButtons(v, callbacks);
    }
  }

  const { video: picked, anchorBottom } = pickBestHoveredVideo(videos, onReels);

  if (picked) {
    bindVideoLiveSync(picked);
    st.mode = 'video';
    st.activeMedia = picked;
    st.activeVideo = picked;
    st.anchorBottom = anchorBottom;
    positionPortal();
  } else if (!st.dragging) {
    st.mode = 'none';
    st.activeMedia = null;
    st.activeVideo = null;
    st.anchorBottom = null;
    positionPortal();
  }
}

export function attachHoverControls(
  getSettings: () => NistaSettings,
  callbacks: OverlayCallbacks,
): () => void {
  const run = () => {
    if (!isExtAlive()) {
      window.clearInterval(timer);
      document.getElementById(PORTAL_ID)?.remove();
      return;
    }
    syncHoverControls(getSettings, callbacks);
  };
  const timer = window.setInterval(run, 250);
  run();

  return () => {
    window.clearInterval(timer);
    if (storyLoopFastTimer !== null) {
      window.clearInterval(storyLoopFastTimer);
      storyLoopFastTimer = null;
    }
    delete document.documentElement.dataset.nistaScrubbing;
    clearHiddenStoryProgress();
    document.getElementById(PORTAL_ID)?.remove();
    portalState = null;
  };
}
