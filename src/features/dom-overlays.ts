import {
  extractShortcodeFromPath,
  extractThreadIdFromPath,
  extractUsernameFromPath,
  formatCompactDate,
} from '../shared/format';
import {
  getAllStoryViewers,
  getPinnedItems,
  getThreadMessages,
  isItemPinned,
} from '../storage/db';
import type { NistaSettings, VaultMessage } from '../shared/types';
import { syncHoverControls } from './hover-controls';
import {
  resolveMediaContextFromElement,
  togglePinForContext,
  type ActiveMediaContext,
} from './media-actions';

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
  onTogglePin?: (ctx: ActiveMediaContext, rootEl?: HTMLElement) => Promise<boolean>;
  onRepost?: (ctx: ActiveMediaContext, rootEl?: HTMLElement) => Promise<void>;
  onOpenRawTab?: (ctx: ActiveMediaContext) => void;
  onOpenStoryStudio?: () => void;
  onOpenProfileDownload?: (username: string) => void;
}

const TOOLBAR_ATTR = 'data-nista-toolbar';
const PFP_ATTR = 'data-nista-pfp-bound';
const PROFILE_DL_BTN_ID = 'nista-profile-dl-btn';
const DM_BAR_ID = 'nista-dm-header-controls';
const ADD_STORY_BTN_ID = 'nista-add-story-tray-btn';
const ADD_STORY_LI_ID = 'nista-add-story-tray-li';
const DELETED_CONTAINER_ID = 'nista-deleted-thread-banner';
const IG_SIDEBAR_ATTR = 'data-nista-ig-sidebar';
const IG_DRAWER_ATTR = 'data-nista-ig-drawer';
const DM_SAFE_ATTR = 'data-nista-dm-safe';

// Crisp monochrome icons matching native Instagram stroke weight (1.85-2px)
const SVG_DOWNLOAD_ONE = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7.5 11.5 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>`;
const SVG_DOWNLOAD_ALL = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h11a2 2 0 0 0 2-2V8"/><path d="m6.8 9.2 2.7 2.8 2.7-2.8"/><path d="M9.5 6.4v5.3"/></svg>`;
const SVG_PIN = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
const SVG_PIN_FILLED = `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`;
const SVG_MORE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
const SVG_PLUS = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
const SVG_EYE = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M9.9 9.9a3 3 0 0 0 4.24 4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;
const SVG_CHECK_DOUBLE = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>`;

let dmObserverStarted = false;
let dmTagScheduled = false;
let inlinePinSyncRegistered = false;

function applyInlinePinState(pinBtn: HTMLButtonElement, pinned: boolean): void {
  pinBtn.dataset.pinned = pinned ? '1' : '0';
  pinBtn.dataset.active = pinned ? '1' : '0';
  pinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
  pinBtn.innerHTML = pinned ? SVG_PIN_FILLED : SVG_PIN;
  pinBtn.title = pinned ? 'Pinned in Nista (click to unpin)' : 'Pin post to Nista';
}

function ensureInlinePinSyncListener(): void {
  if (inlinePinSyncRegistered) return;
  inlinePinSyncRegistered = true;

  window.addEventListener('nista:counts-changed', () => {
    void getPinnedItems(500)
      .then((items) => {
        const pinnedKeys = new Set(items.map((item) => item.key));
        document
          .querySelectorAll('button.nista-inline-btn[data-nista-pin-key]')
          .forEach((el) => {
            if (!(el instanceof HTMLButtonElement)) return;
            const key = el.getAttribute('data-nista-pin-key') || '';
            if (!key) return;
            applyInlinePinState(el, pinnedKeys.has(key));
          });
      })
      .catch(() => {});
  });
}

function emitToast(msg: string, isError = false): void {
  window.dispatchEvent(new CustomEvent('nista:toast', { detail: { msg, isError } }));
}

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
  btn.setAttribute('aria-label', title);
  btn.innerHTML = html;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(e);
  });
  return btn;
}

function findBookmarkControl(root: HTMLElement): HTMLElement | null {
  const svgs = root.querySelectorAll(
    'svg[aria-label="Save"], svg[aria-label="Remove"], svg[aria-label="Unsave"]',
  );
  for (const svg of svgs) {
    if (svg.closest('header')) continue;
    const btn = (svg.closest('div[role="button"], button') || svg.parentElement) as HTMLElement | null;
    if (btn && !btn.closest('header')) return btn;
  }
  return null;
}

function findBottomActionSectionFallback(root: HTMLElement): HTMLElement | null {
  const actionSvgs = root.querySelectorAll(
    'svg[aria-label="Like"], svg[aria-label="Unlike"], svg[aria-label="Comment"], svg[aria-label="Share"], svg[aria-label="Share Post"]',
  );
  for (const svg of actionSvgs) {
    if (svg.closest('header')) continue;
    const section = svg.closest('section') as HTMLElement | null;
    if (section && !section.closest('header')) {
      return section;
    }
    const row = svg.closest('div') as HTMLElement | null;
    if (row && !row.closest('header')) {
      return row.parentElement || row;
    }
  }
  return null;
}

function hasCarouselIndicator(root: HTMLElement): boolean {
  return Boolean(
    root.querySelector('button[aria-label="Next"], button[aria-label="Go back"], ul li + li') ||
      root.querySelectorAll('img[sizes]').length > 1,
  );
}

function cleanupRetiredOverlays(): void {
  document.getElementById('nista-story-dock')?.remove();
  document.querySelectorAll('.nista-reel-actions, .nista-media-toolbar').forEach((el) => el.remove());
}

function isDrawerElement(el: HTMLElement): boolean {
  if (el.querySelector('input[aria-label="Search input"], input[placeholder="Search"]')) {
    return true;
  }
  const hasNotificationsHeading = Array.from(el.querySelectorAll('h2, span')).some(
    (n) => n.textContent?.trim() === 'Notifications',
  );
  if (hasNotificationsHeading && !el.querySelector('a[href="/"]')) {
    return true;
  }
  return false;
}

function hasNestedDrawerOrDialog(el: HTMLElement): boolean {
  if (el.matches('[role="dialog"]') || Boolean(el.querySelector('[role="dialog"]'))) {
    return true;
  }
  if (isDrawerElement(el)) return true;
  const headings = el.querySelectorAll('h2, span');
  for (const node of headings) {
    if (node.textContent?.trim() === 'Notifications') {
      const panel = node.closest('div');
      if (panel && !panel.querySelector('a[href="/"]')) return true;
    }
  }
  return false;
}

function tagNativeIgSidebar(settings: NistaSettings): void {
  if (/^\/stories\//i.test(location.pathname)) return;

  // Validate any existing drawer tags (clear if closed or detached)
  document.querySelectorAll(`[${IG_DRAWER_ATTR}="1"]`).forEach((el) => {
    if (!(el instanceof HTMLElement)) return;
    const r = el.getBoundingClientRect();
    if (!isDrawerElement(el) || r.width < 120 || r.height < 120) {
      el.removeAttribute(IG_DRAWER_ATTR);
    }
  });

  // Tag open IG slide-out drawers (Search / Notifications) so CSS shifts them past Nista sidebar
  const dialogsOrFixed = document.querySelectorAll('div');
  for (const el of dialogsOrFixed) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('#nista-shadow-root-host')) continue;
    if (el.querySelector('main, div[role="main"]')) continue;
    if (!isDrawerElement(el)) continue;
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 240 && r.width <= 480 && r.height > window.innerHeight * 0.5 && r.left < 380) {
      el.removeAttribute(IG_SIDEBAR_ATTR);
      el.setAttribute(IG_DRAWER_ATTR, '1');
      break;
    }
  }

  // Keep valid existing sidebar tag (even when display:none makes rect 0x0),
  // but immediately untag if a drawer/dialog mounted inside it!
  const existingSidebar = document.querySelector(`[${IG_SIDEBAR_ATTR}="1"]`) as HTMLElement | null;
  if (existingSidebar) {
    if (
      existingSidebar.querySelector('main, div[role="main"]') ||
      existingSidebar.closest('#nista-shadow-root-host') ||
      hasNestedDrawerOrDialog(existingSidebar)
    ) {
      existingSidebar.removeAttribute(IG_SIDEBAR_ATTR);
    } else if (!settings.ux.sidebarEnabled || settings.ux.showInstagramSidebar) {
      return;
    } else {
      return;
    }
  }

  // Find IG's native left nav rail (supports both collapsed ~72px and expanded ~244-340px rails)
  const navAnchor =
    document.querySelector('a[href="/"] svg[aria-label="Home"]') ||
    document.querySelector('svg[aria-label="Home"]') ||
    document.querySelector('svg[aria-label="Instagram"]') ||
    document.querySelector('a[href="/explore/"]');
  if (!navAnchor) return;

  let cur: HTMLElement | null = navAnchor.parentElement;
  let candidate: HTMLElement | null = null;
  let steps = 0;

  while (cur && cur !== document.body && cur !== document.documentElement && steps < 14) {
    if (
      cur.closest('#nista-shadow-root-host') ||
      cur.querySelector('main, div[role="main"]') ||
      hasNestedDrawerOrDialog(cur)
    ) {
      break;
    }
    const r = cur.getBoundingClientRect();
    const style = window.getComputedStyle(cur);
    const hasNavItems = Boolean(
      cur.querySelector('a[href="/explore/"], a[href="/reels/"], a[href="/direct/inbox/"]') ||
        cur.querySelector('svg[aria-label="Home"], svg[aria-label="Reels"], svg[aria-label="Messages"]'),
    );
    if (
      hasNavItems &&
      r.width > 36 &&
      r.width <= 360 &&
      r.height > window.innerHeight * 0.5 &&
      r.left < 220
    ) {
      candidate = cur;
      if (style.position === 'fixed' || style.position === 'sticky') {
        break;
      }
    }
    cur = cur.parentElement;
    steps += 1;
  }

  if (candidate) {
    candidate.setAttribute(IG_SIDEBAR_ATTR, '1');
  }
}

let viewerTimesBusy = false;

export async function injectInlineStoryViewerTimes(settings: NistaSettings): Promise<void> {
  if (!/^\/stories\//i.test(location.pathname)) return;
  if (!settings.vault.enabled || !settings.vault.showInlineViewerTimes) {
    document.querySelectorAll('.nista-viewer-time').forEach((n) => n.remove());
    return;
  }
  if (viewerTimesBusy) return;
  viewerTimesBusy = true;

  try {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]'));
    const viewersDialog = dialogs.find((d) =>
      Array.from(d.querySelectorAll('h1, h2, h3, span, div')).some(
        (n) => n.children.length === 0 && n.textContent?.trim() === 'Viewers',
      ),
    ) as HTMLElement | undefined;
    if (!viewersDialog) return;

    const allRecords = await getAllStoryViewers(500);
    if (!allRecords.length) return;

    // Map latest record per lowercase username for crisp inline display
    const byUser = new Map<string, (typeof allRecords)[number]>();
    for (const rec of allRecords) {
      const k = rec.username.toLowerCase();
      if (!byUser.has(k) || rec.firstDetectedAt > (byUser.get(k)?.firstDetectedAt ?? 0)) {
        byUser.set(k, rec);
      }
    }

    const links = viewersDialog.querySelectorAll('a[href^="/"]');
    for (const link of links) {
      const href = link.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
      const uname = m?.[1]?.toLowerCase();
      if (!uname) continue;
      const rec = byUser.get(uname);
      if (!rec) continue;

      // Climb to the horizontal row container representing this viewer item
      let row: HTMLElement | null = link.parentElement;
      let depth = 0;
      while (row && row !== viewersDialog && depth < 5) {
        const r = row.getBoundingClientRect();
        const style = window.getComputedStyle(row);
        if (style.display === 'flex' && r.width > 200 && r.height >= 42 && r.height <= 90) {
          break;
        }
        row = row.parentElement;
        depth += 1;
      }
      if (!row || row === viewersDialog) continue;

      const labelText =
        settings.vault.trackLikeChanges && rec.unlikedAt
          ? `${formatCompactDate(rec.firstDetectedAt, settings.ux.exactDate24h)} · unliked`
          : formatCompactDate(rec.firstDetectedAt, settings.ux.exactDate24h);

      let badge = row.querySelector('.nista-viewer-time') as HTMLElement | null;
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nista-viewer-time';
        row.appendChild(badge);
      }
      if (badge.textContent !== labelText) {
        badge.textContent = labelText;
        badge.title = rec.unlikedAt
          ? `First seen: ${formatCompactDate(rec.firstDetectedAt, settings.ux.exactDate24h)} · Unliked: ${formatCompactDate(rec.unlikedAt, settings.ux.exactDate24h)}`
          : `First detected viewing: ${formatCompactDate(rec.firstDetectedAt, settings.ux.exactDate24h)}`;
        if (settings.vault.trackLikeChanges && rec.unlikedAt) {
          badge.classList.add('unliked');
        } else {
          badge.classList.remove('unliked');
        }
      }
    }
  } finally {
    viewerTimesBusy = false;
  }
}

export function tagDmSafeContainers(): void {
  const isDirect = location.pathname.startsWith('/direct');

  // 1. On /direct/, tag DM thread lists & open chat panes inside main (NEVER tag body, main, or nav)
  if (isDirect) {
    const main = document.querySelector('main, div[role="main"]');
    if (main) {
      const dmContainers = main.querySelectorAll(
        'div[role="list"], div[role="listbox"], div[role="grid"], div[role="log"], section',
      );
      for (const el of dmContainers) {
        if (!(el instanceof HTMLElement)) continue;
        if (el.matches('main, div[role="main"], nav, body, html')) continue;
        if (el.closest('#nista-shadow-root-host')) continue;
        el.setAttribute(DM_SAFE_ATTR, '1');
      }
    }
  }

  // 2. On any page, tag floating bottom-right Messages pill & expanded Messages drawer
  const dmTriggers = document.querySelectorAll(
    'svg[aria-label="Messages"], svg[aria-label="Messenger"], a[href^="/direct/"], [aria-label*="Messages" i]',
  );

  for (const node of dmTriggers) {
    if (!(node instanceof HTMLElement || node instanceof SVGElement)) continue;
    if (node.closest('#nista-shadow-root-host')) continue;
    if (node.closest(`[${IG_SIDEBAR_ATTR}="1"]`)) continue;

    const r = node.getBoundingClientRect();
    const inBottomRight =
      r.width > 0 &&
      r.height > 0 &&
      r.right > window.innerWidth - 540 &&
      r.bottom > window.innerHeight - 660;
    if (!inBottomRight) continue;

    let cur = node.parentElement;
    let best: HTMLElement | null = null;
    let steps = 0;
    while (cur && cur !== document.body && cur !== document.documentElement && steps < 10) {
      if (
        cur.matches('main, div[role="main"], nav, article, header') ||
        cur.querySelector('main, div[role="main"], nav, article')
      ) {
        break;
      }
      const cr = cur.getBoundingClientRect();
      const style = window.getComputedStyle(cur);
      const isCompactFloating =
        cr.width > 36 &&
        cr.width <= 480 &&
        cr.height > 28 &&
        cr.height <= window.innerHeight * 0.9 &&
        cr.right > window.innerWidth - 540 &&
        cr.bottom > window.innerHeight - 700;

      if (isCompactFloating) {
        best = cur;
        if (style.position === 'fixed') {
          break;
        }
      }
      cur = cur.parentElement;
      steps += 1;
    }

    if (best && !best.matches('body, html, main, div[role="main"], nav')) {
      best.setAttribute(DM_SAFE_ATTR, '1');
    }
  }
}

export function ensureDmSafeObserver(): void {
  if (dmObserverStarted || !document.body) return;
  dmObserverStarted = true;

  const scheduleTag = () => {
    if (dmTagScheduled) return;
    dmTagScheduled = true;
    window.requestAnimationFrame(() => {
      dmTagScheduled = false;
      tagDmSafeContainers();
    });
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const added of m.addedNodes) {
        if (!(added instanceof HTMLElement)) continue;
        if (added.closest('#nista-shadow-root-host')) continue;
        if (
          added.matches('div, section') &&
          (added.querySelector(
            'svg[aria-label="Messages"], svg[aria-label="Messenger"], a[href^="/direct/"], [aria-label*="Messages" i]',
          ) ||
            added.matches('[role="dialog"]') ||
            location.pathname.startsWith('/direct'))
        ) {
          scheduleTag();
          return;
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

function injectAddStoryTrayButton(callbacks: OverlayCallbacks): void {
  const existingBtn = document.getElementById(ADD_STORY_BTN_ID);
  const existingLi = document.getElementById(ADD_STORY_LI_ID);

  if (location.pathname !== '/') {
    existingLi?.remove();
    existingBtn?.remove();
    return;
  }

  const storyItems = Array.from(
    document.querySelectorAll(
      '[role="button"][aria-label^="Story by"], button[aria-label^="Story by"], a[href^="/stories/"]',
    ),
  ).filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    if (el.closest(`article, [${DM_SAFE_ATTR}="1"], #nista-shadow-root-host`)) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 40 && r.top >= 0 && r.top < 280;
  });

  if (!storyItems.length) return;

  const firstStory = storyItems[0] as HTMLElement;
  const ul = firstStory.closest('ul');
  let tray: HTMLElement | null = ul as HTMLElement | null;

  if (!tray) {
    let cur = firstStory.parentElement;
    let steps = 0;
    while (cur && cur !== document.body && steps < 5) {
      const style = window.getComputedStyle(cur);
      if (
        (style.display === 'flex' || style.display === 'inline-flex') &&
        cur.children.length >= 2 &&
        !cur.closest(`article, [${DM_SAFE_ATTR}="1"]`)
      ) {
        tray = cur;
        break;
      }
      cur = cur.parentElement;
      steps += 1;
    }
  }

  if (!tray) return;

  if (existingBtn && tray.contains(existingBtn)) {
    return;
  }
  existingLi?.remove();
  existingBtn?.remove();

  const btn = document.createElement('button');
  btn.id = ADD_STORY_BTN_ID;
  btn.type = 'button';
  btn.className = 'nista-add-story-item';
  btn.title = 'Add Story (Story Studio)';
  btn.setAttribute('aria-label', 'Add Story');

  const ring = document.createElement('span');
  ring.className = 'nista-add-story-ring';
  ring.innerHTML = SVG_PLUS;

  const label = document.createElement('span');
  label.className = 'nista-add-story-label';
  label.textContent = 'Add Story';

  btn.appendChild(ring);
  btn.appendChild(label);

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('nista:open-story-studio'));
    callbacks.onOpenStoryStudio?.();
  });

  if (tray.tagName === 'UL') {
    const li = document.createElement('li');
    li.id = ADD_STORY_LI_ID;
    Object.assign(li.style, {
      listStyle: 'none',
      display: 'inline-flex',
      flexShrink: '0',
      alignItems: 'flex-start',
    });
    li.appendChild(btn);
    tray.prepend(li);
  } else {
    tray.prepend(btn);
  }
}

export function scanAndInjectMediaToolbars(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  cleanupRetiredOverlays();
  ensureDmSafeObserver();
  ensureInlinePinSyncListener();
  tagNativeIgSidebar(settings);
  tagDmSafeContainers();
  injectAddStoryTrayButton(callbacks);
  syncHoverControls(settings, callbacks);

  if (/^\/stories\//i.test(location.pathname)) return;

  // Feed & Post articles — inline bare symbols in bottom action bar beside Bookmark
  const articles = document.querySelectorAll('article');
  for (const art of articles) {
    if (!(art instanceof HTMLElement)) continue;
    if (art.getAttribute(TOOLBAR_ATTR) === '1') continue;
    const rect = art.getBoundingClientRect();
    if (rect.width < 220 || rect.height < 200) continue;

    const bookmarkBtn = findBookmarkControl(art);
    const fallbackBar = bookmarkBtn ? null : findBottomActionSectionFallback(art);
    if (!bookmarkBtn?.parentElement && !fallbackBar) continue;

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

    // Pin toggle icon
    const pinBtn = makeBtn('nista-inline-btn', SVG_PIN, 'Pin post to Nista', async () => {
      const ctx = await resolveMediaContextFromElement(art);
      if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
      const pinned = callbacks.onTogglePin
        ? await callbacks.onTogglePin(ctx, art)
        : await togglePinForContext(ctx);
      applyInlinePinState(pinBtn, pinned);
      emitToast(pinned ? 'Pinned to Nista' : 'Removed from Pinned');
    });
    pinBtn.setAttribute('aria-pressed', 'false');
    wrap.appendChild(pinBtn);

    // Subtle chevron for Photo/Video/Audio/Folder picker
    wrap.appendChild(
      makeBtn('nista-inline-btn', SVG_MORE, 'Download options (Photo / Video / Folder)', async (ev) => {
        const ctx = await resolveMediaContextFromElement(art);
        callbacks.onOpenDownloadMenu(ctx, (ev.currentTarget as HTMLElement).getBoundingClientRect());
      }),
    );

    if (bookmarkBtn?.parentElement) {
      bookmarkBtn.parentElement.style.display = 'inline-flex';
      bookmarkBtn.parentElement.style.alignItems = 'center';
      bookmarkBtn.insertAdjacentElement('beforebegin', wrap);
    } else if (fallbackBar) {
      wrap.style.marginLeft = 'auto';
      fallbackBar.appendChild(wrap);
    }

    // Stamp pin key and sync initial pin icon state
    const postLink = art.querySelector('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]') as HTMLAnchorElement | null;
    const code =
      (postLink?.href && extractShortcodeFromPath(new URL(postLink.href).pathname)) ||
      extractShortcodeFromPath(location.pathname);
    if (code) {
      pinBtn.setAttribute('data-nista-pin-key', code);
      void isItemPinned(code)
        .then((pinned) => applyInlinePinState(pinBtn, pinned))
        .catch(() => {});
    } else {
      void resolveMediaContextFromElement(art)
        .then(async (ctx) => {
          if (ctx.key) pinBtn.setAttribute('data-nista-pin-key', ctx.key);
          const pinned = await isItemPinned(ctx.key);
          applyInlinePinState(pinBtn, pinned);
        })
        .catch(() => {});
    }
  }
}

export function bindProfileZoom(_settings: NistaSettings, callbacks: OverlayCallbacks): void {
  // Never hijack profile picture clicks — clicking the avatar must open the user's Story natively!
  // Clean up any legacy attribute/cursor from older builds.
  document.querySelectorAll(`[${PFP_ATTR}]`).forEach((el) => {
    if (el instanceof HTMLElement) {
      el.removeAttribute(PFP_ATTR);
      el.style.cursor = '';
      if (el.title.includes('Nista')) el.removeAttribute('title');
    }
  });

  const username = extractUsernameFromPath(location.pathname);
  const existing = document.getElementById(PROFILE_DL_BTN_ID);
  if (!username) {
    existing?.remove();
    return;
  }

  if (existing && existing.getAttribute('data-username') === username) {
    return;
  }
  existing?.remove();

  const header = document.querySelector('main header, header');
  if (!header) return;

  // Locate the profile username heading row (h2 / h1) inside <header>
  const heading = header.querySelector('h2, h1') as HTMLElement | null;
  if (!heading) return;
  const anchorRow = heading.parentElement;
  if (!anchorRow) return;

  const btn = document.createElement('button');
  btn.id = PROFILE_DL_BTN_ID;
  btn.type = 'button';
  btn.className = 'nista-profile-dl-btn';
  btn.setAttribute('data-username', username);
  btn.title = `Download @${username}'s stories, highlights, photos, reels & auto-save`;
  btn.setAttribute('aria-label', `Download options for ${username}`);
  btn.innerHTML = SVG_DOWNLOAD_ONE;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onOpenProfileDownload?.(username);
  });

  // Insert neatly right beside the username/actions row
  anchorRow.insertBefore(btn, heading.nextSibling);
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
  bar.setAttribute(DM_SAFE_ATTR, '1');
  Object.assign(bar.style, {
    position: 'fixed',
    top: '14px',
    right: '20px',
    zIndex: '99990',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
  });

  // Clean bare monochrome symbols (zero boxy pill backgrounds)
  const markBtn = makeBtn(
    'nista-inline-btn',
    SVG_CHECK_DOUBLE,
    'Mark this chat as Seen once',
    () => callbacks.onManualMarkSeen(threadId),
  );

  const allowBtn = makeBtn(
    'nista-inline-btn',
    isAllowed ? SVG_EYE : SVG_EYE_OFF,
    isAllowed ? 'Ghost OFF for this chat (click to re-enable)' : 'Ghost ON for this chat (click to allow Seen)',
    () => callbacks.onToggleThreadAllow(threadId),
  );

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
  wrap.setAttribute(DM_SAFE_ATTR, '1');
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
