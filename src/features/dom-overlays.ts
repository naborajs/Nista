import { extractThreadIdFromPath, extractUsernameFromPath, formatCompactDate } from '../shared/format';
import { getProfilePicByUsername, getThreadMessages } from '../storage/db';
import type { NistaSettings, VaultMessage } from '../shared/types';
import { resolveMediaContextFromElement, type ActiveMediaContext } from './media-actions';

export interface OverlayCallbacks {
  onQuickDownload: (ctx: ActiveMediaContext, mode: 'single' | 'all' | 'photo' | 'video') => void;
  onOpenDownloadMenu: (ctx: ActiveMediaContext, anchorRect: DOMRect) => void;
  onOpenLightbox: (payload: {
    title: string;
    subtitle?: string;
    imageUrl?: string;
    videoUrl?: string;
    audioUrl?: string;
    isMusicPhoto?: boolean;
    ctx?: ActiveMediaContext;
  }) => void;
  onManualMarkSeen: (threadId?: string) => void;
  onManualMarkStorySeen: () => void;
  onToggleThreadAllow: (threadId: string) => void;
}

const TOOLBAR_ATTR = 'data-nista-toolbar';
const PFP_ATTR = 'data-nista-pfp-bound';
const DM_BAR_ID = 'nista-dm-header-controls';
const STORY_DOCK_ID = 'nista-story-dock';
const DELETED_CONTAINER_ID = 'nista-deleted-thread-banner';

// Crisp monochrome icons matching native Instagram stroke weight (2px)
const SVG_DOWNLOAD_ONE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>`;
const SVG_DOWNLOAD_ALL = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h11a2 2 0 0 0 2-2V8"/><path d="m6.8 9.2 2.7 2.8 2.7-2.8"/><path d="M9.5 6.4v5.3"/></svg>`;
const SVG_IMAGE = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5L6 21"/></svg>`;
const SVG_EYE = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M9.9 9.9a3 3 0 0 0 4.24 4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
const SVG_MORE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
const SVG_EXPAND = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;

function makeBtn(
  className: string,
  html: string,
  title: string,
  onClick: (e: MouseEvent) => void,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.title = title;
  btn.innerHTML = html;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(e);
  });
  return btn;
}

function findBookmarkControl(root: HTMLElement): HTMLElement | null {
  const svg = root.querySelector(
    'svg[aria-label="Save"], svg[aria-label="Remove"], svg[aria-label="Unsave"]',
  );
  if (!svg) return null;
  return (svg.closest('div[role="button"], button') || svg.parentElement) as HTMLElement | null;
}

function hasCarouselIndicator(root: HTMLElement): boolean {
  return Boolean(
    root.querySelector('button[aria-label="Next"], button[aria-label="Go back"], ul li + li') ||
      root.querySelectorAll('img[sizes]').length > 1,
  );
}

function findStoryViewportRoot(): HTMLElement {
  const videos = Array.from(document.querySelectorAll('video')).filter((v) => {
    const r = v.getBoundingClientRect();
    return r.width > 180 && r.height > 240;
  });
  if (videos[0]) {
    return (videos[0].closest('section, main, div[role="dialog"]') || document.body) as HTMLElement;
  }
  const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
    const r = img.getBoundingClientRect();
    return r.width > 200 && r.height > 240 && !img.alt?.toLowerCase().includes('profile picture');
  });
  if (imgs[0]) {
    return (imgs[0].closest('section, main, div[role="dialog"]') || document.body) as HTMLElement;
  }
  return document.body;
}

function injectStoryControls(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  const onStories = /^\/stories\//i.test(location.pathname);
  const existingDock = document.getElementById(STORY_DOCK_ID);

  if (!onStories) {
    existingDock?.remove();
    return;
  }

  // Always mount a sleek guaranteed Story bar at bottom-right matching Screenshot 2
  // (works even on own stories, highlights, or when IG changes Story reply markup).
  const storyKey = location.pathname;
  if (existingDock && existingDock.getAttribute('data-story-key') === storyKey) {
    const eyeBtn = existingDock.querySelector('[data-role="eye"]') as HTMLButtonElement | null;
    if (eyeBtn) {
      eyeBtn.innerHTML = settings.ghost.enabled && settings.ghost.hideStorySeen ? SVG_EYE_OFF : SVG_EYE;
      eyeBtn.title =
        settings.ghost.enabled && settings.ghost.hideStorySeen
          ? 'Ghost ON (hidden). Click to mark this story as viewed.'
          : 'Story views are visible (Ghost OFF)';
    }
    return;
  }
  existingDock?.remove();

  const dock = document.createElement('div');
  dock.id = STORY_DOCK_ID;
  dock.setAttribute('data-story-key', storyKey);
  dock.className = 'nista-story-dock';

  // 1. Download Story (smart photo/video)
  dock.appendChild(
    makeBtn('nista-story-btn', `${SVG_DOWNLOAD_ONE}<span>Save</span>`, 'Download story (Nista)', async () => {
      const ctx = await resolveMediaContextFromElement(findStoryViewportRoot());
      callbacks.onQuickDownload(ctx, 'single');
    }),
  );

  // 2. Download as Image (solves 30s music-over-photo stories!)
  dock.appendChild(
    makeBtn('nista-story-btn', `${SVG_IMAGE}<span>Image</span>`, 'Download as clean Image (no 30s music loop)', async () => {
      const ctx = await resolveMediaContextFromElement(findStoryViewportRoot());
      callbacks.onQuickDownload(ctx, 'photo');
    }),
  );

  // 3. Eye button — show/send view receipt when YOU want to
  const isHidden = settings.ghost.enabled && settings.ghost.hideStorySeen;
  const eyeBtn = makeBtn(
    `nista-story-btn`,
    isHidden ? SVG_EYE_OFF : SVG_EYE,
    isHidden
      ? 'Hidden (Ghost ON). Click to send view for this story.'
      : 'Visible (Ghost Story OFF)',
    () => {
      callbacks.onManualMarkStorySeen();
      eyeBtn.classList.add('active-eye');
      eyeBtn.innerHTML = SVG_EYE;
      window.setTimeout(() => {
        eyeBtn.classList.remove('active-eye');
      }, 2500);
    },
  );
  eyeBtn.setAttribute('data-role', 'eye');
  dock.appendChild(eyeBtn);

  // 4. Open big viewer / external tab
  dock.appendChild(
    makeBtn('nista-story-btn', SVG_EXPAND, 'Open big viewer / new tab', async () => {
      const ctx = await resolveMediaContextFromElement(findStoryViewportRoot());
      callbacks.onOpenLightbox({
        title: `@${ctx.username}`,
        subtitle: ctx.takenAt ? formatCompactDate(ctx.takenAt, settings.ux.exactDate24h) : 'Story',
        imageUrl: ctx.currentImageUrl,
        videoUrl: ctx.currentVideoUrl,
        audioUrl: ctx.audioUrl,
        isMusicPhoto: ctx.hasMusicOrAudio,
        ctx,
      });
    }),
  );

  // 5. Options menu (Video / Photo / Audio / Folder)
  dock.appendChild(
    makeBtn('nista-story-btn', SVG_MORE, 'More: Photo / Video / Audio / Folder', async (ev) => {
      const ctx = await resolveMediaContextFromElement(findStoryViewportRoot());
      callbacks.onOpenDownloadMenu(ctx, (ev.currentTarget as HTMLElement).getBoundingClientRect());
    }),
  );

  document.body.appendChild(dock);
}

function injectReelsControls(callbacks: OverlayCallbacks): void {
  if (!/^\/reels?(?:\/|$)/i.test(location.pathname)) return;

  // Target every Reel save/bookmark control inside the vertical action rail
  const saves = document.querySelectorAll('svg[aria-label="Save"], svg[aria-label="Remove"]');
  for (const svg of saves) {
    const btnWrap = (svg.closest('div[role="button"], button') || svg.parentElement) as HTMLElement | null;
    if (!btnWrap || btnWrap.closest('article')) continue;
    const rail = btnWrap.parentElement;
    if (!rail || rail.getAttribute(TOOLBAR_ATTR) === 'reel') continue;

    rail.setAttribute(TOOLBAR_ATTR, 'reel');

    const group = document.createElement('div');
    group.className = 'nista-reel-actions';

    const getReelRoot = (): HTMLElement =>
      (rail.closest('section, main, div[style*="height"]') || document.body) as HTMLElement;

    group.appendChild(
      makeBtn('nista-inline-btn', SVG_DOWNLOAD_ONE, 'Download Reel (Nista)', async () => {
        const ctx = await resolveMediaContextFromElement(getReelRoot());
        callbacks.onQuickDownload(ctx, 'video');
      }),
    );

    group.appendChild(
      makeBtn('nista-inline-btn', SVG_MORE, 'More options: Photo / Video / Audio / Folder', async (ev) => {
        const ctx = await resolveMediaContextFromElement(getReelRoot());
        callbacks.onOpenDownloadMenu(ctx, (ev.currentTarget as HTMLElement).getBoundingClientRect());
      }),
    );

    rail.insertBefore(group, btnWrap);
  }
}

export function scanAndInjectMediaToolbars(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  // 1. Stories (guaranteed dock with Save + Image + Eye + Expand + More)
  injectStoryControls(settings, callbacks);
  if (/^\/stories\//i.test(location.pathname)) return;

  // 2. Reels vertical rail (next to Bookmark/Save)
  injectReelsControls(callbacks);

  // 3. Feed & Post articles — inline RIGHT beside the Bookmark/Save button (like Screenshot 1!)
  const articles = document.querySelectorAll('article');
  for (const art of articles) {
    if (!(art instanceof HTMLElement)) continue;
    if (art.getAttribute(TOOLBAR_ATTR) === '1') continue;
    const rect = art.getBoundingClientRect();
    if (rect.width < 220 || rect.height < 200) continue;

    const bookmarkBtn = findBookmarkControl(art);
    if (bookmarkBtn?.parentElement) {
      art.setAttribute(TOOLBAR_ATTR, '1');

      const wrap = document.createElement('div');
      wrap.className = 'nista-inline-actions';

      // Download THIS item (single slide / photo / video)
      wrap.appendChild(
        makeBtn('nista-inline-btn', SVG_DOWNLOAD_ONE, 'Download this item (Nista)', async () => {
          const ctx = await resolveMediaContextFromElement(art);
          callbacks.onQuickDownload(ctx, 'single');
        }),
      );

      // Download ALL items icon (shown for carousels / multi-card posts)
      if (hasCarouselIndicator(art)) {
        wrap.appendChild(
          makeBtn('nista-inline-btn', SVG_DOWNLOAD_ALL, 'Download ALL slides in this post (Nista)', async () => {
            const ctx = await resolveMediaContextFromElement(art);
            callbacks.onQuickDownload(ctx, 'all');
          }),
        );
      }

      // Subtle chevron for Photo/Video/Audio/Folder picker
      wrap.appendChild(
        makeBtn('nista-inline-btn', SVG_MORE, 'Download options (Photo / Video / Folder)', async (ev) => {
          const ctx = await resolveMediaContextFromElement(art);
          callbacks.onOpenDownloadMenu(ctx, (ev.currentTarget as HTMLElement).getBoundingClientRect());
        }),
      );

      // Place cleanly directly to the left of Instagram's Bookmark/Save button
      bookmarkBtn.parentElement.style.display = 'inline-flex';
      bookmarkBtn.parentElement.style.alignItems = 'center';
      bookmarkBtn.insertAdjacentElement('beforebegin', wrap);
      continue;
    }

    // Fallback: subtle corner bar only if Bookmark button isn't rendered in this layout
    const mediaEl = art.querySelector('img[sizes], video') as HTMLElement | null;
    if (!mediaEl) continue;
    const host = (mediaEl.closest('div[role="button"], div > div') || art) as HTMLElement;
    if (window.getComputedStyle(host).position === 'static') host.style.position = 'relative';
    art.setAttribute(TOOLBAR_ATTR, '1');

    const bar = document.createElement('div');
    bar.className = 'nista-media-toolbar';
    bar.appendChild(
      makeBtn('nista-icon-btn', SVG_DOWNLOAD_ONE, 'Download this item (Nista)', async () => {
        const ctx = await resolveMediaContextFromElement(art);
        callbacks.onQuickDownload(ctx, 'single');
      }),
    );
    if (hasCarouselIndicator(art)) {
      bar.appendChild(
        makeBtn('nista-icon-btn', SVG_DOWNLOAD_ALL, 'Download ALL slides (Nista)', async () => {
          const ctx = await resolveMediaContextFromElement(art);
          callbacks.onQuickDownload(ctx, 'all');
        }),
      );
    }
    bar.appendChild(
      makeBtn('nista-icon-btn', SVG_MORE, 'More options', async (ev) => {
        const ctx = await resolveMediaContextFromElement(art);
        callbacks.onOpenDownloadMenu(ctx, (ev.currentTarget as HTMLElement).getBoundingClientRect());
      }),
    );
    host.appendChild(bar);
  }
}

export function bindProfileZoom(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  if (!settings.ux.profileZoomEnabled) return;
  const username = extractUsernameFromPath(location.pathname);
  if (!username) return;

  const avatar = document.querySelector('header img[alt*="profile picture"], header img') as HTMLImageElement | null;
  if (!avatar || avatar.getAttribute(PFP_ATTR) === username) return;

  avatar.setAttribute(PFP_ATTR, username);
  avatar.style.cursor = 'zoom-in';
  avatar.title = 'Click to view & download HD profile picture (Nista)';

  avatar.addEventListener(
    'click',
    async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const hdUrl = (await getProfilePicByUsername(username)) || avatar.currentSrc || avatar.src;
      callbacks.onOpenLightbox({
        title: `@${username}`,
        subtitle: 'Profile Picture · HD',
        imageUrl: hdUrl,
        ctx: {
          key: `pfp_${username}`,
          username,
          isStory: false,
          isCarousel: false,
          hasMusicOrAudio: false,
          currentSlideIndex: 0,
          currentImageUrl: hdUrl,
          allSlides: [{ url: hdUrl, kind: 'image', filename: `${username}_avatar.jpg` }],
        },
      });
    },
    true,
  );
}

export function injectDmHeaderControls(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  const threadId = extractThreadIdFromPath(location.pathname);
  const existing = document.getElementById(DM_BAR_ID);
  if (!threadId) {
    existing?.remove();
    return;
  }

  const isAllowed = settings.ghost.allowedThreadIds.includes(threadId);
  if (
    existing &&
    existing.getAttribute('data-thread') === threadId &&
    existing.getAttribute('data-allowed') === String(isAllowed)
  ) {
    return;
  }
  existing?.remove();

  const bar = document.createElement('div');
  bar.id = DM_BAR_ID;
  bar.setAttribute('data-thread', threadId);
  bar.setAttribute('data-allowed', String(isAllowed));
  Object.assign(bar.style, {
    position: 'fixed',
    top: '12px',
    right: '20px',
    zIndex: '99990',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '4px',
    borderRadius: '999px',
    background: 'rgba(10, 10, 10, 0.9)',
    backdropFilter: 'blur(12px)',
    border: '1px solid rgba(255,255,255,0.14)',
    boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: '11px',
  });

  const markBtn = document.createElement('button');
  markBtn.type = 'button';
  markBtn.textContent = isAllowed ? 'Ghost OFF here' : 'Mark Seen';
  Object.assign(markBtn.style, {
    border: 'none',
    borderRadius: '999px',
    padding: '5px 11px',
    background: '#ffffff',
    color: '#000000',
    fontWeight: '600',
    fontSize: '11px',
    cursor: 'pointer',
  });
  markBtn.addEventListener('click', () => callbacks.onManualMarkSeen(threadId));

  const allowBtn = document.createElement('button');
  allowBtn.type = 'button';
  allowBtn.textContent = isAllowed ? 'Re-enable Ghost' : 'Allow Seen';
  Object.assign(allowBtn.style, {
    border: '1px solid rgba(255,255,255,0.16)',
    borderRadius: '999px',
    padding: '5px 10px',
    background: 'transparent',
    color: '#d4d4d8',
    fontWeight: '500',
    fontSize: '11px',
    cursor: 'pointer',
  });
  allowBtn.addEventListener('click', () => callbacks.onToggleThreadAllow(threadId));

  bar.appendChild(markBtn);
  bar.appendChild(allowBtn);
  document.body.appendChild(bar);
}

export async function renderDeletedMessagesBanner(settings: NistaSettings): Promise<void> {
  const threadId = extractThreadIdFromPath(location.pathname);
  const existing = document.getElementById(DELETED_CONTAINER_ID);
  if (!threadId || !settings.vault.enabled) {
    existing?.remove();
    return;
  }

  const msgs: VaultMessage[] = await getThreadMessages(threadId);
  const deleted = msgs.filter((m) => Boolean(m.deletedAt));
  if (!deleted.length) {
    existing?.remove();
    return;
  }

  if (
    existing &&
    existing.getAttribute('data-count') === String(deleted.length) &&
    existing.getAttribute('data-thread') === threadId
  ) {
    return;
  }
  existing?.remove();

  const wrap = document.createElement('div');
  wrap.id = DELETED_CONTAINER_ID;
  wrap.setAttribute('data-count', String(deleted.length));
  wrap.setAttribute('data-thread', threadId);
  Object.assign(wrap.style, {
    position: 'fixed',
    bottom: '76px',
    right: '20px',
    zIndex: '99985',
    width: '296px',
    maxHeight: '220px',
    overflowY: 'auto',
    padding: '10px',
    borderRadius: '14px',
    background: 'rgba(10, 10, 10, 0.94)',
    backdropFilter: 'blur(14px)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    color: '#fafafa',
  });

  const title = document.createElement('div');
  title.textContent = `${deleted.length} unsent message${deleted.length > 1 ? 's' : ''} saved`;
  Object.assign(title.style, {
    fontSize: '10.5px',
    fontWeight: '700',
    letterSpacing: '0.04em',
    color: '#fda4af',
    marginBottom: '6px',
    textTransform: 'uppercase',
  });
  wrap.appendChild(title);

  for (const m of deleted.slice(-5).reverse()) {
    const card = document.createElement('div');
    card.className = 'nista-deleted-card';
    const content = m.text || (m.mediaUrl ? `[${m.type}] media preserved` : `[${m.type}]`);
    card.innerHTML = `<div style="font-weight:500;color:#fff;word-break:break-word;"></div><div style="font-size:10px;opacity:0.65;margin-top:3px;"></div>`;
    (card.children[0] as HTMLElement).textContent = content;
    (card.children[1] as HTMLElement).textContent = `${formatCompactDate(m.timestamp, settings.ux.exactDate24h)} · Unsent`;
    wrap.appendChild(card);
  }

  document.body.appendChild(wrap);
}
