import { getTrackedUsersForAccount } from '../shared/autosave';
import {
  extractShortcodeFromPath,
  extractThreadIdFromPath,
  extractUsernameFromPath,
  formatCompactDate,
  getActiveIgUserIdFromCookie,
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
const ADD_STORY_BTN_ID = 'nista-add-story-top-btn';
const ADD_STORY_WRAP_ID = 'nista-add-story-top-wrap';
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
const SVG_CLOCK = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>`;
let slashScheduleBound = false;

function getDmRecipientName(): string | undefined {
  const headings = Array.from(document.querySelectorAll('main header h1, main header h2, main header span, div[role="main"] span'));
  for (const el of headings) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('#nista-shadow-root-host, #nista-dm-header-controls')) continue;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.top > 90 || r.left < 300) continue;
    const txt = (el.textContent || '').trim();
    if (
      txt.length >= 2 &&
      txt.length <= 42 &&
      !/^(messages|requests|active|search|new message|notes?|your note|chats?|general|primary)$/i.test(txt) &&
      !/messages|requests|active/i.test(txt)
    ) {
      return txt;
    }
  }
  return undefined;
}

function bindDmScheduleSlashCommand(): void {
  if (slashScheduleBound) return;
  slashScheduleBound = true;
  document.addEventListener(
    'keydown',
    (ev: KeyboardEvent) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const threadId = extractThreadIdFromPath(location.pathname);
      if (!threadId) return;
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const isComposer =
        (target.isContentEditable && target.getAttribute('role') === 'textbox') ||
        target.tagName === 'TEXTAREA';
      if (!isComposer) return;
      const raw = (target instanceof HTMLTextAreaElement ? target.value : target.textContent || '').trim();
      if (raw.toLowerCase() !== '/schedule') return;

      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();

      // Clear /schedule cleanly without sending anything to Instagram
      if (target instanceof HTMLTextAreaElement) {
        target.value = '';
        target.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        target.focus();
        document.execCommand('selectAll', false);
        document.execCommand('delete', false);
      }

      window.dispatchEvent(
        new CustomEvent('nista:open-schedule-dm', {
          detail: { threadId, recipientName: getDmRecipientName() },
        }),
      );
    },
    true,
  );
}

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
  if (root.querySelector('button[aria-label="Next"], button[aria-label="Go back"]')) {
    return true;
  }
  const mediaImgs = Array.from(root.querySelectorAll('img')).filter((img) => {
    if (img.closest('header, #nista-shadow-root-host, .nista-hover-overlay')) return false;
    if (img.alt?.toLowerCase().includes('profile picture')) return false;
    const r = img.getBoundingClientRect();
    return r.width >= 180 && r.height >= 180;
  });
  if (mediaImgs.length > 1) return true;
  // Carousel slide lists typically hold large media <li> items (unlike comment lists)
  const listItems = Array.from(root.querySelectorAll('ul li')).filter((li) => {
    if (li.closest('header')) return false;
    const r = li.getBoundingClientRect();
    return r.width >= 200 && r.height >= 200 && Boolean(li.querySelector('img, video'));
  });
  return listItems.length > 1;
}

function cleanupRetiredOverlays(): void {
  document.getElementById('nista-story-dock')?.remove();
  document.querySelectorAll('.nista-reel-actions, .nista-media-toolbar').forEach((el) => el.remove());
}

function isElementRenderedVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    Number.parseFloat(style.opacity || '1') <= 0.05
  ) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 16 && r.bottom > 16;
}

function isDrawerElement(el: HTMLElement): boolean {
  if (
    el.closest('#nista-shadow-root-host, main, div[role="main"]') ||
    el.closest(`[${DM_SAFE_ATTR}="1"]`)
  ) {
    return false;
  }
  if (el.querySelector('main, div[role="main"], a[href^="/direct/t/"]')) {
    return false;
  }
  if (!isElementRenderedVisible(el)) return false;

  const searchInputs = el.querySelectorAll('input[aria-label="Search input"], input[placeholder="Search"]');
  for (const inp of searchInputs) {
    if (!(inp instanceof HTMLElement)) continue;
    if (inp.closest('main, div[role="main"], [data-nista-dm-safe="1"]')) continue;
    if (!isElementRenderedVisible(inp)) continue;
    if (inp.getBoundingClientRect().width >= 80) return true;
  }

  const headings = el.querySelectorAll('h1, h2, h3');
  for (const n of headings) {
    if (!(n instanceof HTMLElement)) continue;
    if (n.textContent?.trim() !== 'Notifications') continue;
    if (!isElementRenderedVisible(n)) continue;
    if (!el.querySelector('a[href="/"]')) return true;
  }
  return false;
}

function hasNestedDrawerOrDialog(el: HTMLElement): boolean {
  if (el.matches('[role="dialog"]') && isElementRenderedVisible(el)) {
    const r = el.getBoundingClientRect();
    if (r.width >= 180 && r.height >= 120) return true;
  }
  const dialogs = el.querySelectorAll('[role="dialog"]');
  for (const d of dialogs) {
    if (!(d instanceof HTMLElement)) continue;
    if (!isElementRenderedVisible(d)) continue;
    const r = d.getBoundingClientRect();
    if (r.width >= 180 && r.height >= 120) return true;
  }
  const searchInputs = el.querySelectorAll('input[aria-label="Search input"], input[placeholder="Search"]');
  for (const inp of searchInputs) {
    if (!(inp instanceof HTMLElement)) continue;
    if (inp.closest('main, div[role="main"], [data-nista-dm-safe="1"]')) continue;
    if (!isElementRenderedVisible(inp)) continue;
    if (inp.getBoundingClientRect().width >= 80) return true;
  }
  const headings = el.querySelectorAll('h1, h2, h3');
  for (const node of headings) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.textContent?.trim() !== 'Notifications') continue;
    if (!isElementRenderedVisible(node)) continue;
    if (node.closest('a[href="/"], main, div[role="main"]')) continue;
    const panel = node.closest('div');
    if (panel && !panel.querySelector('a[href="/"]')) return true;
  }
  return false;
}

const IG_NAV_SIGNAL_SELECTORS = [
  'a[href="/"]',
  'a[href="/explore/"]',
  'a[href="/reels/"]',
  'a[href="/direct/inbox/"]',
  'svg[aria-label="Instagram"]',
  'svg[aria-label="Home"]',
  'svg[aria-label="Search"]',
  'svg[aria-label="Explore"]',
  'svg[aria-label="Reels"]',
  'svg[aria-label="Messages"]',
  'svg[aria-label="Direct"]',
  'svg[aria-label="Notifications"]',
  'svg[aria-label="Create"]',
  'svg[aria-label="New post"]',
];

function countIgNavSignals(el: HTMLElement): number {
  let count = 0;
  for (const sel of IG_NAV_SIGNAL_SELECTORS) {
    if (el.querySelector(sel)) count += 1;
  }
  return count;
}

function isHorizontalTopHeader(el: HTMLElement): boolean {
  const header = el.closest('header');
  if (!header) return false;
  const r = header.getBoundingClientRect();
  return r.width > r.height * 2 && r.height < 120;
}

function promoteSidebarTagToOuterWrapper(el: HTMLElement, maxLeftEdge: number): HTMLElement {
  const hasMainOnPage = Boolean(document.querySelector('main, div[role="main"]'));
  if (!hasMainOnPage) return el;

  let current = el;
  let parent = current.parentElement;
  let steps = 0;

  while (
    parent &&
    parent !== document.body &&
    parent !== document.documentElement &&
    steps < 8
  ) {
    if (
      parent.closest('#nista-shadow-root-host') ||
      parent.querySelector('main, div[role="main"]') ||
      hasNestedDrawerOrDialog(parent)
    ) {
      break;
    }

    const pr = parent.getBoundingClientRect();
    const withinRailWidth = pr.width === 0 || pr.width <= 400;
    const withinLeftEdge = pr.width === 0 || pr.left < maxLeftEdge;
    if (!withinRailWidth || !withinLeftEdge) break;

    const onlyRailChildren = Array.from(parent.children).every((child) => {
      if (child === current || !(child instanceof HTMLElement)) return true;
      const cr = child.getBoundingClientRect();
      if (cr.width === 0 || cr.height === 0) return true;
      return countIgNavSignals(child) >= 2 && cr.width <= 380;
    });
    if (!onlyRailChildren) break;

    current.removeAttribute(IG_SIDEBAR_ATTR);
    parent.setAttribute(IG_SIDEBAR_ATTR, '1');
    current = parent;
    parent = current.parentElement;
    steps += 1;
  }

  return current;
}

function tagNativeIgSidebar(settings: NistaSettings): void {
  // Cleanly untag everything when user re-enables native IG sidebar, disables Nista sidebar, or is on /stories/
  if (
    !settings.ux.sidebarEnabled ||
    settings.ux.showInstagramSidebar ||
    /^\/stories\//i.test(location.pathname)
  ) {
    document.querySelectorAll(`[${IG_SIDEBAR_ATTR}="1"]`).forEach((el) => {
      el.removeAttribute(IG_SIDEBAR_ATTR);
    });
    document.querySelectorAll(`[${IG_DRAWER_ATTR}="1"]`).forEach((el) => {
      el.removeAttribute(IG_DRAWER_ATTR);
    });
    return;
  }

  const sidebarOffset = settings.ux.sidebarCollapsed
    ? 64
    : Math.min(340, Math.max(188, settings.ux.sidebarWidth || 228));
  const maxLeftEdge = Math.max(320, sidebarOffset + 140);

  // Validate any existing drawer tags (clear if closed, hidden, or detached)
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
    if (el.closest('#nista-shadow-root-host, main, div[role="main"]')) continue;
    if (el.querySelector('main, div[role="main"], a[href^="/direct/t/"]')) continue;
    if (!isDrawerElement(el)) continue;
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    const r = el.getBoundingClientRect();
    if (
      r.width >= 220 &&
      r.width <= 480 &&
      r.height > window.innerHeight * 0.45 &&
      r.left < sidebarOffset + 260
    ) {
      el.removeAttribute(IG_SIDEBAR_ATTR);
      el.setAttribute(IG_DRAWER_ATTR, '1');
      break;
    }
  }

  // Validate existing sidebar tag(s); untag if unsafe, and promote inner rail tags up to outer wrapper
  document.querySelectorAll(`[${IG_SIDEBAR_ATTR}="1"]`).forEach((el) => {
    if (!(el instanceof HTMLElement)) return;
    if (
      el.querySelector('main, div[role="main"]') ||
      el.closest('#nista-shadow-root-host') ||
      el.querySelector('a[href^="/direct/t/"]') ||
      hasNestedDrawerOrDialog(el)
    ) {
      el.removeAttribute(IG_SIDEBAR_ATTR);
      return;
    }
    promoteSidebarTagToOuterWrapper(el, maxLeftEdge);
  });

  // Scan ALL visible IG nav anchors (handles narrow 72px rail, wide 244px rail, fixed rail,
  // flex sibling rail, border-right rail, localized aria-labels, and dual rails during SPA swaps).
  const navAnchors = document.querySelectorAll(
    'nav, div[role="navigation"], svg[aria-label="Instagram"], a[href="/"] svg[aria-label="Home"], a[href="/"], a[href="/explore/"], a[href="/reels/"], a[href="/direct/inbox/"]',
  );
  const visitedCandidates = new Set<HTMLElement>();
  const hasMainOnPage = Boolean(document.querySelector('main, div[role="main"]'));

  for (const anchor of navAnchors) {
    if (!(anchor instanceof HTMLElement || anchor instanceof SVGElement)) continue;
    if (
      anchor.closest('#nista-shadow-root-host') ||
      anchor.closest('main, div[role="main"], article, [role="dialog"]') ||
      anchor.closest(`[${IG_SIDEBAR_ATTR}="1"]`) ||
      anchor.closest(`[${DM_SAFE_ATTR}="1"]`)
    ) {
      continue;
    }
    if (isHorizontalTopHeader(anchor as HTMLElement)) continue;

    let cur: HTMLElement | null =
      anchor instanceof HTMLElement && anchor.matches('nav, div[role="navigation"]')
        ? anchor
        : anchor.parentElement;
    let candidate: HTMLElement | null = null;
    let steps = 0;

    while (cur && cur !== document.body && cur !== document.documentElement && steps < 20) {
      if (
        cur.closest('#nista-shadow-root-host') ||
        cur.querySelector('main, div[role="main"]') ||
        cur.querySelector('a[href^="/direct/t/"]') ||
        hasNestedDrawerOrDialog(cur)
      ) {
        break;
      }

      const r = cur.getBoundingClientRect();
      const signals = countIgNavSignals(cur);
      const isLeftVertical =
        r.width >= 36 &&
        r.width <= 400 &&
        r.height >= window.innerHeight * 0.32 &&
        r.left < maxLeftEdge;

      const parent = cur.parentElement;
      if (parent && parent.querySelector('main, div[role="main"]')) {
        if (signals >= 2 && isLeftVertical) {
          candidate = cur;
        }
        break;
      }

      const minSignals = hasMainOnPage ? 2 : 3;
      if (signals >= minSignals && isLeftVertical) {
        candidate = cur;
      }

      cur = parent;
      steps += 1;
    }

    if (candidate && !visitedCandidates.has(candidate)) {
      visitedCandidates.add(candidate);
      candidate.setAttribute(IG_SIDEBAR_ATTR, '1');
      promoteSidebarTagToOuterWrapper(candidate, maxLeftEdge);
    }
  }

  // Also catch Instagram's fixed narrow icon-only rail directly if it escaped the anchor scan
  if (!hasMainOnPage || document.querySelectorAll(`[${IG_SIDEBAR_ATTR}="1"]`).length === 0) {
    const fixedEls = document.querySelectorAll('div');
    for (const el of fixedEls) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('#nista-shadow-root-host, main, div[role="main"], [role="dialog"]')) continue;
      if (el.querySelector('main, div[role="main"], a[href^="/direct/t/"]')) continue;
      const st = window.getComputedStyle(el);
      if (st.position !== 'fixed' && st.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.left < maxLeftEdge && r.width >= 48 && r.width <= 120 && r.height >= window.innerHeight * 0.65) {
        if (countIgNavSignals(el) >= 3) {
          el.setAttribute(IG_SIDEBAR_ATTR, '1');
        }
      }
    }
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

    const allRecords = await getAllStoryViewers(1000);
    if (!allRecords.length) return;

    // Extract active storyId from URL if present (/stories/<user>/<storyId>/)
    const urlStoryMatch = location.pathname.match(/^\/stories\/[^/]+\/(\d+)/i);
    const activeStoryId = urlStoryMatch?.[1];

    // Prefer records from the active storyId; fall back to latest per username
    const byUser = new Map<string, (typeof allRecords)[number]>();
    for (const rec of allRecords) {
      if (activeStoryId && rec.storyId !== activeStoryId) continue;
      const k = rec.username.toLowerCase();
      if (!byUser.has(k) || rec.firstDetectedAt > (byUser.get(k)?.firstDetectedAt ?? 0)) {
        byUser.set(k, rec);
      }
    }
    if (byUser.size === 0) {
      for (const rec of allRecords) {
        const k = rec.username.toLowerCase();
        if (!byUser.has(k) || rec.firstDetectedAt > (byUser.get(k)?.firstDetectedAt ?? 0)) {
          byUser.set(k, rec);
        }
      }
    }

    // Remove any duplicate/stale badges first and ensure 1 clean right-aligned timestamp per viewer row
    const seenRows = new Set<HTMLElement>();
    const seenUsers = new Set<string>();
    const links = viewersDialog.querySelectorAll('a[href^="/"]');

    for (const link of links) {
      const href = link.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
      const uname = m?.[1]?.toLowerCase();
      if (!uname || seenUsers.has(uname)) continue;
      const rec = byUser.get(uname);
      if (!rec) continue;

      // Climb to the single viewer row container (stops before climbing into the list containing >1 distinct user)
      let row: HTMLElement | null = link.parentElement;
      let candidate: HTMLElement | null = null;
      let depth = 0;
      while (row && row !== viewersDialog && depth < 8) {
        const distinctUserHrefs = new Set(
          Array.from(row.querySelectorAll('a[href^="/"]'))
            .map((a) => (a.getAttribute('href') || '').toLowerCase())
            .filter((h) => /^\/[a-z0-9._]+\/?$/.test(h)),
        );
        if (distinctUserHrefs.size > 1) break;
        const r = row.getBoundingClientRect();
        if (r.width >= 180 && r.height >= 36 && r.height <= 96) {
          candidate = row;
        }
        row = row.parentElement;
        depth += 1;
      }

      if (!candidate || seenRows.has(candidate)) continue;
      seenRows.add(candidate);
      seenUsers.add(uname);

      // Deduplicate any stray badges inside this viewer row
      const existingBadges = Array.from(candidate.querySelectorAll('.nista-viewer-time'));
      existingBadges.slice(1).forEach((b) => b.remove());

      // Live heart cross-check: NEVER show "unliked" if IG currently displays a red heart on this row
      const hasLiveRedHeart = Boolean(
        candidate.querySelector(
          'svg[fill="#ff3040"], svg[fill="rgb(255, 48, 64)"], path[fill="#ff3040"], path[fill="rgb(255, 48, 64)"], [style*="255, 48, 64"], [style*="#ff3040"]',
        ),
      );
      const showUnliked =
        settings.vault.trackLikeChanges &&
        Boolean(rec.unlikedAt) &&
        !rec.liked &&
        !hasLiveRedHeart;

      const ts = formatCompactDate(rec.firstDetectedAt, settings.ux.exactDate24h, settings.ux.timeZone);
      const labelText = showUnliked ? `${ts} · unliked` : ts;

      if (window.getComputedStyle(candidate).position === 'static') {
        candidate.style.position = 'relative';
      }

      let badge = existingBadges[0] as HTMLElement | undefined;
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nista-viewer-time';
        candidate.appendChild(badge);
      }
      if (badge.textContent !== labelText) {
        badge.textContent = labelText;
        badge.title = showUnliked && rec.unlikedAt
          ? `Seen: ${ts} · Unliked: ${formatCompactDate(rec.unlikedAt, settings.ux.exactDate24h, settings.ux.timeZone)}`
          : `Seen: ${ts}`;
        if (showUnliked) badge.classList.add('unliked');
        else badge.classList.remove('unliked');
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

const ADD_STORY_SLOT_PX = 88;
let trayRafId: number | null = null;
let trayRafUntil = 0;

function getStoriesTrayScrollPx(): { px: number; hasBackArrow: boolean } {
  const rowHost = document.getElementById('nista-add-story-tray-row');
  if (!rowHost) return { px: 0, hasBackArrow: false };

  let maxPx = 0;
  let hasBackArrow = false;

  const backBtns = Array.from(
    rowHost.querySelectorAll('button[aria-label="Go back"], button[aria-label="Previous"]'),
  );
  for (const b of backBtns) {
    if (!(b instanceof HTMLElement)) continue;
    const r = b.getBoundingClientRect();
    const st = window.getComputedStyle(b);
    if (
      r.width > 0 &&
      r.height > 0 &&
      st.visibility !== 'hidden' &&
      st.display !== 'none' &&
      Number.parseFloat(st.opacity || '1') > 0.05
    ) {
      hasBackArrow = true;
      break;
    }
  }

  const scrollers = Array.from(rowHost.querySelectorAll('div, ul'));
  for (const el of scrollers) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.id === ADD_STORY_WRAP_ID || el.closest(`#${ADD_STORY_WRAP_ID}`)) continue;
    if (el.scrollLeft > maxPx) maxPx = el.scrollLeft;
    const tr = window.getComputedStyle(el).transform;
    if (tr && tr !== 'none') {
      const m = tr.match(/matrix\(([^)]+)\)/);
      if (m?.[1]) {
        const parts = m[1].split(',').map((s) => Number.parseFloat(s.trim()));
        if (parts.length >= 6 && Number.isFinite(parts[4]) && parts[4]! < 0) {
          const tx = -parts[4]!;
          if (tx > maxPx) maxPx = tx;
        }
      }
    }
  }

  return { px: maxPx, hasBackArrow };
}

function syncAddStoryTrayVisibility(): void {
  const wrap = document.getElementById(ADD_STORY_WRAP_ID) as HTMLElement | null;
  if (!wrap || !wrap.classList.contains('inline-tray')) return;
  const { px, hasBackArrow } = getStoriesTrayScrollPx();
  // Move pixel-for-pixel in real time with the tray's actual scroll/translateX offset
  const rawShift = px > 1 ? px : hasBackArrow ? ADD_STORY_SLOT_PX : 0;
  const shift = Math.min(ADD_STORY_SLOT_PX, Math.max(0, rawShift));
  const remaining = ADD_STORY_SLOT_PX - shift;
  const opacity = Math.max(0, Math.min(1, 1 - shift / (ADD_STORY_SLOT_PX * 0.72)));
  const hidden = remaining <= 2;

  wrap.style.setProperty('width', `${remaining}px`, 'important');
  wrap.style.setProperty('max-width', `${remaining}px`, 'important');
  wrap.style.setProperty('margin-left', hidden ? '-8px' : '0px', 'important');
  wrap.style.setProperty('opacity', String(opacity), 'important');
  wrap.style.setProperty('transform', `translateX(${-shift}px)`, 'important');
  wrap.style.setProperty('pointer-events', hidden || opacity < 0.15 ? 'none' : 'auto', 'important');
  wrap.classList.toggle('is-scrolled-away', hidden);
  wrap.setAttribute('aria-hidden', hidden ? 'true' : 'false');
}

function kickStoriesTrayRaf(durationMs = 650): void {
  trayRafUntil = Math.max(trayRafUntil, performance.now() + durationMs);
  if (trayRafId !== null) return;
  const tick = () => {
    syncAddStoryTrayVisibility();
    if (performance.now() < trayRafUntil) {
      trayRafId = window.requestAnimationFrame(tick);
    } else {
      trayRafId = null;
      syncAddStoryTrayVisibility();
    }
  };
  trayRafId = window.requestAnimationFrame(tick);
}

function bindStoriesTrayScrollWatch(rowHost: HTMLElement): void {
  if (rowHost.getAttribute('data-nista-tray-watch') === '1') return;
  rowHost.setAttribute('data-nista-tray-watch', '1');
  const kick = () => kickStoriesTrayRaf(700);
  rowHost.addEventListener('click', kick, true);
  rowHost.addEventListener('pointerdown', kick, { passive: true, capture: true });
  rowHost.addEventListener('wheel', kick, { passive: true, capture: true });
  rowHost.addEventListener('scroll', () => {
    syncAddStoryTrayVisibility();
    kickStoriesTrayRaf(320);
  }, { passive: true, capture: true });

  // Watch inline style (translateX) & childList (Go back arrow mounting/unmounting) instantaneously
  // (ignore our own mutations on #nista-add-story-top-wrap so we never re-trigger ourselves!)
  const mo = new MutationObserver((mutations) => {
    const wrap = document.getElementById(ADD_STORY_WRAP_ID);
    const hasForeign = mutations.some((m) => !wrap || (m.target !== wrap && !wrap.contains(m.target)));
    if (!hasForeign) return;
    syncAddStoryTrayVisibility();
    kickStoriesTrayRaf(500);
  });
  mo.observe(rowHost, {
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'aria-hidden'],
    childList: true,
  });
}

function injectAddStoryTrayButton(callbacks: OverlayCallbacks): void {
  // Clean up any legacy tray-inserted button so we never show duplicates
  document.getElementById(ADD_STORY_LI_ID)?.remove();
  document.querySelectorAll('.nista-add-story-item').forEach((n) => n.remove());

  if (location.pathname !== '/') {
    document.getElementById(ADD_STORY_WRAP_ID)?.remove();
    const rowHost = document.getElementById('nista-add-story-tray-row');
    if (rowHost && rowHost.children.length === 0) {
      rowHost.remove();
    }
    return;
  }

  const mainEl = (document.querySelector('main') || document.querySelector('div[role="main"]')) as HTMLElement | null;
  if (!mainEl) return;

  // Check if IG's Stories tray is currently visible at the top of /
  const storyCircle = Array.from(
    mainEl.querySelectorAll('[role="button"][aria-label^="Story by"], button[aria-label^="Story by"], a[href^="/stories/"]'),
  ).find((el) => {
    if (!(el instanceof HTMLElement)) return false;
    if (el.closest('article, #nista-shadow-root-host')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 40 && r.top >= 0 && r.top < 260;
  }) as HTMLElement | undefined;

  const existingWrap = document.getElementById(ADD_STORY_WRAP_ID);
  const existingRow = document.getElementById('nista-add-story-tray-row');
  if (
    existingWrap &&
    existingWrap.isConnected &&
    mainEl.contains(existingWrap) &&
    document.querySelectorAll(`#${ADD_STORY_WRAP_ID}`).length === 1 &&
    // If Stories tray appeared after we placed fallback below/above, re-mount inline right beside the tray!
    (!storyCircle || (existingRow && existingRow.contains(existingWrap)))
  ) {
    if (existingRow) bindStoriesTrayScrollWatch(existingRow);
    syncAddStoryTrayVisibility();
    return;
  }
  document.querySelectorAll(`#${ADD_STORY_WRAP_ID}`).forEach((n) => n.remove());

  const wrap = document.createElement('div');
  wrap.id = ADD_STORY_WRAP_ID;
  wrap.className = 'nista-add-story-top-wrap';

  const btn = document.createElement('button');
  btn.id = ADD_STORY_BTN_ID;
  btn.type = 'button';
  btn.className = 'nista-add-story-top-btn';
  btn.title = 'Add Story — Upload, Caption, Schedule (Nista)';
  btn.setAttribute('aria-label', 'Add Story');

  const ring = document.createElement('span');
  ring.className = 'nista-add-story-top-ring';
  ring.innerHTML = SVG_PLUS;

  const label = document.createElement('span');
  label.className = 'nista-add-story-top-label';
  label.textContent = 'Add Story';

  btn.appendChild(ring);
  btn.appendChild(label);

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('nista:open-story-studio'));
    callbacks.onOpenStoryStudio?.();
  });

  wrap.appendChild(btn);

  if (storyCircle) {
    // Walk up to the tray's row container (usually section/div holding the horizontal scroll list)
    let trayBox: HTMLElement | null = storyCircle.closest('ul') || storyCircle.parentElement;
    while (trayBox && trayBox !== mainEl && trayBox.parentElement && trayBox.parentElement !== mainEl) {
      const r = trayBox.getBoundingClientRect();
      if (r.width >= 300 && r.height >= 70 && r.height <= 170) break;
      trayBox = trayBox.parentElement;
    }
    if (trayBox && trayBox.parentElement) {
      const parent = trayBox.parentElement;
      // Place directly before trayBox in a clean inline row without hiding or altering virtualized <li> items
      let rowHost = document.getElementById('nista-add-story-tray-row') as HTMLElement | null;
      if (!rowHost) {
        rowHost = document.createElement('div');
        rowHost.id = 'nista-add-story-tray-row';
        rowHost.className = 'nista-add-story-tray-row';
        parent.insertBefore(rowHost, trayBox);
        rowHost.appendChild(wrap);
        rowHost.appendChild(trayBox);
      } else {
        rowHost.prepend(wrap);
      }
      wrap.classList.add('inline-tray');
      bindStoriesTrayScrollWatch(rowHost);
      syncAddStoryTrayVisibility();
      return;
    }
  }

  // Fallback when no Stories tray is rendered: pin right at the very top-left above the first post
  // (never buried under a tall blank spacer!)
  wrap.classList.add('no-tray-top');
  const firstArticle = mainEl.querySelector('article');
  const feedCol = firstArticle?.parentElement;
  if (feedCol && feedCol !== mainEl && mainEl.contains(feedCol)) {
    const parentStyle = feedCol.parentElement ? window.getComputedStyle(feedCol.parentElement) : null;
    if (parentStyle && parentStyle.display === 'flex' && parentStyle.flexDirection === 'row') {
      feedCol.prepend(wrap);
    } else {
      feedCol.insertAdjacentElement('beforebegin', wrap);
    }
  } else {
    mainEl.prepend(wrap);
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
        // Capture anchorRect synchronously BEFORE await (ev.currentTarget becomes null after yield)
        const anchorEl = ev.currentTarget as HTMLElement | null;
        const anchorRect =
          anchorEl?.getBoundingClientRect() ??
          new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0);
        const ctx = await resolveMediaContextFromElement(art);
        callbacks.onOpenDownloadMenu(ctx, anchorRect);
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

export function bindProfileZoom(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  // Never hijack profile picture clicks — clicking the avatar must open the user's Story natively!
  document.querySelectorAll(`[${PFP_ATTR}]`).forEach((el) => {
    if (el instanceof HTMLElement) {
      el.removeAttribute(PFP_ATTR);
      el.style.cursor = '';
      if (el.title.includes('Nista')) el.removeAttribute('title');
    }
  });

  const username = extractUsernameFromPath(location.pathname);
  const existing = document.getElementById(PROFILE_DL_BTN_ID);
  const existingStrip = document.getElementById('nista-profile-meta-strip');
  if (!username) {
    existing?.remove();
    existingStrip?.remove();
    return;
  }

  const normalized = username.toLowerCase();
  const activeOwnerId = getActiveIgUserIdFromCookie();
  const isAutoSaved = getTrackedUsersForAccount(
    settings.downloads,
    activeOwnerId,
  ).includes(normalized);
  const autoSaveTitle = isAutoSaved
    ? `Auto-saving @${normalized}'s stories silently${activeOwnerId ? ` (account ID ${activeOwnerId})` : ''}. Click to stop.`
    : `Auto-save @${normalized}'s stories silently${activeOwnerId ? ` (account ID ${activeOwnerId})` : ''}.`;

  // Keep auto-save pill state synced even if already mounted
  if (existingStrip && existingStrip.getAttribute('data-username') === username) {
    const toggleBtn = existingStrip.querySelector('[data-role="autosave"]') as HTMLButtonElement | null;
    if (toggleBtn) {
      toggleBtn.classList.toggle('is-on', isAutoSaved);
      toggleBtn.textContent = isAutoSaved ? 'Auto-save ON' : 'Auto-save stories';
      toggleBtn.setAttribute('aria-pressed', isAutoSaved ? 'true' : 'false');
      toggleBtn.title = autoSaveTitle;
    }
  }

  const header = document.querySelector('main header, header');
  if (!header) return;

  const heading = header.querySelector('h2, h1') as HTMLElement | null;
  if (!heading) return;
  const anchorRow = heading.parentElement;
  if (!anchorRow) return;

  // Bare native download icon right beside the username
  if (!existing || existing.getAttribute('data-username') !== username) {
    existing?.remove();
    const btn = document.createElement('button');
    btn.id = PROFILE_DL_BTN_ID;
    btn.type = 'button';
    btn.className = 'nista-profile-dl-btn';
    btn.setAttribute('data-username', username);
    btn.title = `Download @${username}'s posts, carousels, reels, stories & highlights`;
    btn.setAttribute('aria-label', `Download options for ${username}`);
    btn.innerHTML = SVG_DOWNLOAD_ONE;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onOpenProfileDownload?.(username);
    });
    anchorRow.insertBefore(btn, heading.nextSibling);
  }

  // Native Instagram-font profile info & direct Auto-save Stories strip tucked cleanly inside <header>
  if (!existingStrip || existingStrip.getAttribute('data-username') !== username) {
    existingStrip?.remove();
    const strip = document.createElement('div');
    strip.id = 'nista-profile-meta-strip';
    strip.className = 'nista-profile-meta-strip';
    strip.setAttribute('data-username', username);

    const headerText = header.textContent || '';
    const isPrivate = /this account is private/i.test(headerText);
    const hasVerified = Boolean(header.querySelector('svg[aria-label="Verified"]'));
    const infoSpan = document.createElement('span');
    infoSpan.className = 'nista-profile-meta-text';
    infoSpan.textContent = `${isPrivate ? 'Private' : 'Public'}${hasVerified ? ' · Verified' : ''}`;

    const autoBtn = document.createElement('button');
    autoBtn.type = 'button';
    autoBtn.dataset.role = 'autosave';
    autoBtn.className = `nista-profile-pill-btn${isAutoSaved ? ' is-on' : ''}`;
    autoBtn.textContent = isAutoSaved ? 'Auto-save ON' : 'Auto-save stories';
    autoBtn.setAttribute('aria-pressed', isAutoSaved ? 'true' : 'false');
    autoBtn.title = autoSaveTitle;
    autoBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nextState = autoBtn.getAttribute('aria-pressed') !== 'true';
      autoBtn.classList.toggle('is-on', nextState);
      autoBtn.textContent = nextState ? 'Auto-save ON' : 'Auto-save stories';
      autoBtn.setAttribute('aria-pressed', nextState ? 'true' : 'false');
      autoBtn.title = nextState
        ? `Auto-saving @${normalized}'s stories silently${activeOwnerId ? ` (account ID ${activeOwnerId})` : ''}. Click to stop.`
        : `Auto-save @${normalized}'s stories silently${activeOwnerId ? ` (account ID ${activeOwnerId})` : ''}.`;
      window.dispatchEvent(
        new CustomEvent('nista:toggle-autosave-user', {
          detail: { username: normalized, enabled: nextState },
        }),
      );
    });

    const dlPill = document.createElement('button');
    dlPill.type = 'button';
    dlPill.className = 'nista-profile-pill-btn';
    dlPill.textContent = 'Download media';
    dlPill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      callbacks.onOpenProfileDownload?.(username);
    });

    strip.appendChild(infoSpan);
    strip.appendChild(autoBtn);
    strip.appendChild(dlPill);

    // Mount cleanly inside the header section below username/bio info
    const hostCol = heading.closest('section') || header;
    hostCol.appendChild(strip);
  }
}

function findNativeDmHeaderActionsGroup(): HTMLElement | null {
  const svgs = Array.from(
    document.querySelectorAll(
      'svg[aria-label*="Audio call" i], svg[aria-label*="Voice call" i], svg[aria-label*="Video call" i], svg[aria-label*="Conversation information" i], svg[aria-label*="Thread details" i]',
    ),
  );
  for (const svg of svgs) {
    if (svg.closest('#nista-shadow-root-host, #nista-dm-header-controls')) continue;
    const r = svg.getBoundingClientRect();
    if (r.top < 0 || r.top > 120 || r.right < window.innerWidth - 360) continue;
    let cur = svg.parentElement;
    for (let i = 0; cur && cur !== document.body && i < 6; i += 1) {
      const cr = cur.getBoundingClientRect();
      const st = window.getComputedStyle(cur);
      if (
        st.display === 'flex' &&
        st.flexDirection !== 'column' &&
        cr.width >= 60 &&
        cr.width <= 260 &&
        cr.height <= 64 &&
        cur.querySelectorAll('svg').length >= 2
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
  }
  return null;
}

export function injectDmHeaderControls(settings: NistaSettings, callbacks: OverlayCallbacks): void {
  bindDmScheduleSlashCommand();
  const threadId = extractThreadIdFromPath(location.pathname);
  const existing = document.getElementById(DM_BAR_ID);
  if (!threadId) {
    existing?.remove();
    return;
  }

  const nativeGroup = findNativeDmHeaderActionsGroup();
  const isInlineMounted = Boolean(existing && nativeGroup && nativeGroup.contains(existing));
  const isAllowed = settings.ghost.allowedThreadIds.includes(threadId);

  if (
    existing &&
    existing.getAttribute('data-thread') === threadId &&
    existing.getAttribute('data-allowed') === String(isAllowed) &&
    (isInlineMounted || !nativeGroup)
  ) {
    return;
  }
  existing?.remove();

  const bar = document.createElement('div');
  bar.id = DM_BAR_ID;
  bar.setAttribute('data-thread', threadId);
  bar.setAttribute('data-allowed', String(isAllowed));
  bar.setAttribute(DM_SAFE_ATTR, '1');

  if (nativeGroup) {
    // Dock cleanly INLINE immediately left of IG's Call / Video / Info icons — zero overlap, zero background!
    Object.assign(bar.style, {
      position: 'static',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px',
      marginRight: '10px',
      background: 'transparent',
      border: 'none',
      padding: '0',
      flexShrink: '0',
    });
  } else {
    // Safe fallback parked clearly left of IG's 3 right-hand header icons
    Object.assign(bar.style, {
      position: 'fixed',
      top: '18px',
      right: '148px',
      zIndex: '99990',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px',
      background: 'transparent',
    });
  }

  // Clean bare monochrome translucent symbols (zero background box)
  const scheduleBtn = makeBtn(
    'nista-inline-btn',
    SVG_CLOCK,
    'Schedule message (/schedule) — Ghost-safe',
    () => {
      window.dispatchEvent(
        new CustomEvent('nista:open-schedule-dm', {
          detail: { threadId, recipientName: getDmRecipientName() },
        }),
      );
    },
  );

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

  bar.appendChild(scheduleBtn);
  bar.appendChild(markBtn);
  bar.appendChild(allowBtn);

  if (nativeGroup) {
    nativeGroup.insertBefore(bar, nativeGroup.firstChild);
  } else {
    document.body.appendChild(bar);
  }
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
    (card.children[1] as HTMLElement).textContent = `${formatCompactDate(m.timestamp, settings.ux.exactDate24h, settings.ux.timeZone)} · Unsent`;
    wrap.appendChild(card);
  }

  document.body.appendChild(wrap);
}
