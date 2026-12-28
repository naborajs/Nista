import type { FocusSettings, UxSettings } from '../shared/types';

const STYLE_ID = 'nista-dynamic-page-styles';

/**
 * Pure CSS builder for Instagram Web page styles.
 * Kept free of `document`, `window`, and `location` references so unit tests
 * can import and verify it directly under `node --test`.
 */
export function buildPageStylesCss(
  focus: FocusSettings,
  ux: UxSettings,
  pathname: string,
): string {
  const theme = focus.theme || (focus.oledDark ? 'royal-black' : 'royal-dark');
  const rules: string[] = [];
  const sidebarWidth = Math.min(340, Math.max(188, ux.sidebarWidth || 228));
  const nistaPad = ux.sidebarCollapsed ? 60 : sidebarWidth;
  const isDirectRoute = pathname.startsWith('/direct');
  const isStoriesRoute = pathname.startsWith('/stories/');

  if (ux.copyToolsEnabled) {
    rules.push(`
      main span, main div[dir="auto"], main h1, main p, article span, article p, ul li span {
        user-select: text !important;
        -webkit-user-select: text !important;
      }
    `);
  }

  // Real 3-Theme Engine applying to BOTH Instagram Web and Nista
  if (theme === 'royal-black') {
    rules.push(`
      html, body, main, div[role="main"], nav, header, article, section {
        --ig-primary-background: 0, 0, 0 !important;
        --ig-secondary-background: 0, 0, 0 !important;
        --ig-elevated-background: 4, 4, 4 !important;
        --ig-elevated-highlight-background: 16, 16, 16 !important;
        --ig-banner-background: 0, 0, 0 !important;
        --ig-highlight-background: 14, 14, 14 !important;
        --ig-primary-text: 250, 250, 250 !important;
        --ig-secondary-text: 158, 158, 164 !important;
        --web-always-black: 0, 0, 0 !important;
      }
      html, body, main, div[role="main"], section, nav, [style*="rgb(18, 18, 18)"], [style*="rgb(12, 16, 20)"], [style*="rgb(255, 255, 255)"] {
        background-color: #000000 !important;
        color: #f5f5f5 !important;
      }
      article {
        background-color: #000000 !important;
        border-color: rgba(255, 255, 255, 0.08) !important;
      }
    `);
  } else if (theme === 'coral-light') {
    document.documentElement.style.colorScheme = 'light';
    rules.push(`
      html, body, main, div[role="main"], nav, header, article, section {
        --ig-primary-background: 252, 252, 252 !important;
        --ig-secondary-background: 249, 251, 251 !important;
        --ig-elevated-background: 255, 255, 255 !important;
        --ig-elevated-highlight-background: 231, 244, 244 !important;
        --ig-banner-background: 252, 252, 252 !important;
        --ig-highlight-background: 255, 238, 241 !important;
        --ig-primary-text: 42, 55, 58 !important;
        --ig-secondary-text: 66, 86, 89 !important;
        --ig-primary-icon: 42, 55, 58 !important;
        --ig-separator: 208, 225, 227 !important;
        --ig-stroke: 208, 225, 227 !important;
      }
      html, body, main, div[role="main"], section, nav, [style*="rgb(0, 0, 0)"], [style*="rgb(12, 16, 20)"], [style*="rgb(18, 18, 18)"] {
        background-color: #fcfcfc !important;
        color: #2a373a !important;
      }
      article {
        background-color: #ffffff !important;
        border-color: #d0e1e3 !important;
      }
      body svg:not([fill="#ff3040"]):not([fill="rgb(255, 48, 64)"]) {
        color: #2a373a !important;
      }
      .nista-inline-btn { color: #2a373a !important; }
      .nista-inline-btn:hover { background: #ffeef1 !important; color: #ff4f64 !important; }
      .nista-exact-date { color: #697d80 !important; }
      .nista-exact-date:hover, .nista-exact-date.copied { color: #ff4f64 !important; }
    `);
  } else if (theme === 'coral-dark') {
    document.documentElement.style.colorScheme = 'dark';
    rules.push(`
      html, body, main, div[role="main"], nav, header, article, section {
        --ig-primary-background: 15, 17, 17 !important;
        --ig-secondary-background: 27, 29, 29 !important;
        --ig-elevated-background: 27, 29, 29 !important;
        --ig-elevated-highlight-background: 43, 45, 45 !important;
        --ig-banner-background: 15, 17, 17 !important;
        --ig-highlight-background: 27, 29, 29 !important;
        --ig-primary-text: 252, 252, 252 !important;
        --ig-secondary-text: 186, 186, 186 !important;
        --ig-separator: 43, 45, 45 !important;
        --ig-stroke: 43, 45, 45 !important;
      }
      html, body, main, div[role="main"], [style*="rgb(255, 255, 255)"] {
        background-color: #0f1111 !important;
        color: #fcfcfc !important;
      }
      article {
        background-color: #0f1111 !important;
        border-color: #2b2d2d !important;
      }
    `);
  } else if (theme === 'cream-white') {
    rules.push(`
      html, body, main, div[role="main"], nav, header, article, section {
        --ig-primary-background: 247, 244, 238 !important;
        --ig-secondary-background: 240, 236, 228 !important;
        --ig-elevated-background: 252, 250, 246 !important;
        --ig-elevated-highlight-background: 235, 230, 220 !important;
        --ig-banner-background: 247, 244, 238 !important;
        --ig-highlight-background: 238, 233, 224 !important;
        --ig-primary-text: 18, 18, 18 !important;
        --ig-secondary-text: 102, 98, 92 !important;
        --ig-primary-icon: 18, 18, 18 !important;
        --ig-separator: 222, 217, 208 !important;
        --ig-stroke: 222, 217, 208 !important;
      }
      html, body, main, div[role="main"], section, nav, [style*="rgb(0, 0, 0)"], [style*="rgb(12, 16, 20)"], [style*="rgb(18, 18, 18)"] {
        background-color: #f7f4ee !important;
        color: #141414 !important;
      }
      article {
        background-color: #f7f4ee !important;
        border-color: #ded9d0 !important;
      }
      body svg:not([fill="#ff3040"]):not([fill="rgb(255, 48, 64)"]):not(.nista-hover-circle-btn[data-active="1"] svg):not(.nista-story-eye-fallback svg) {
        color: #141414 !important;
      }
      .nista-hover-circle-btn[data-active="1"] svg,
      .nista-story-eye-fallback svg {
        color: #ffffff !important;
      }
      .nista-inline-btn {
        color: #141414 !important;
      }
      .nista-inline-btn:hover {
        opacity: 1 !important;
      }
      .nista-exact-date {
        color: #6b665f !important;
      }
      .nista-exact-date:hover, .nista-exact-date.copied {
        color: #111111 !important;
      }
      .nista-add-story-ring {
        border-color: rgba(20, 20, 20, 0.34) !important;
        background: rgba(20, 20, 20, 0.04) !important;
        color: #141414 !important;
      }
      .nista-add-story-label {
        color: #141414 !important;
      }
    `);
  } else {
    // Royal Dark (#0e0e11 rich deep charcoal)
    rules.push(`
      html, body, main, div[role="main"], nav, header, article, section {
        --ig-primary-background: 14, 14, 17 !important;
        --ig-secondary-background: 18, 18, 22 !important;
        --ig-elevated-background: 22, 22, 26 !important;
        --ig-elevated-highlight-background: 30, 30, 36 !important;
        --ig-banner-background: 14, 14, 17 !important;
        --ig-highlight-background: 24, 24, 29 !important;
        --ig-primary-text: 245, 245, 247 !important;
        --ig-secondary-text: 152, 152, 160 !important;
      }
      html, body, main, div[role="main"], [style*="rgb(255, 255, 255)"] {
        background-color: #0e0e11 !important;
        color: #f5f5f7 !important;
      }
      article {
        background-color: #0e0e11 !important;
        border-color: rgba(255, 255, 255, 0.08) !important;
      }
    `);
  }

  if (focus.hideReels) {
    rules.push(`a[href="/reels/"], a[href^="/reels/"] { display: none !important; }`);
  }
  if (focus.hideExplore) {
    rules.push(`a[href="/explore/"], a[href^="/explore/"] { display: none !important; }`);
  }
  if (focus.hideHomeFeed && pathname === '/') {
    rules.push(`main article { display: none !important; }`);
  }
  if (focus.hideSuggested) {
    rules.push(`[aria-label*="Suggested"], a[href="/explore/people/"] { display: none !important; }`);
  }

  // Chat-safe Panic Blur: blurs feeds, reels, profiles & stories, NEVER DMs/chats or floating Messages drawer
  if (focus.panicBlur) {
    if (!isDirectRoute) {
      rules.push(`
        main img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *):not(a[href^="/direct/"] *),
        main video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
        section img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *):not(a[href^="/direct/"] *),
        section video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
        article img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
        article video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
        header img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
        main span[dir="auto"]:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *) {
          filter: blur(10px) !important;
          transition: filter 0.14s ease !important;
        }
        main img:hover,
        main video:hover,
        section img:hover,
        section video:hover,
        article img:hover,
        article video:hover,
        header img:hover,
        main span[dir="auto"]:hover,
        .nista-hover-stage:hover video,
        .nista-hover-stage.nista-hover-active video,
        .nista-hover-stage:hover img,
        .nista-hover-stage.nista-hover-active img {
          filter: blur(0) !important;
        }
      `);
    }
    rules.push(`
      [data-nista-dm-safe="1"],
      [data-nista-dm-safe="1"] *,
      a[href^="/direct/"],
      a[href^="/direct/"] * {
        filter: none !important;
      }
    `);
  }

  // Hide Instagram's duplicate native left sidebar cleanly when Nista sidebar is enabled
  if (ux.sidebarEnabled && !ux.showInstagramSidebar && !isStoriesRoute) {
    rules.push(`
      :root, body {
        --nav-narrow-width: 0px !important;
        --nav-medium-width: 0px !important;
        --nav-wide-width: 0px !important;
      }
      [data-nista-ig-sidebar="1"] {
        display: none !important;
      }
      [data-nista-ig-drawer="1"] {
        left: ${nistaPad}px !important;
        z-index: 2147483500 !important;
      }
      @media (max-width: 760px) {
        [data-nista-ig-drawer="1"] {
          left: 0px !important;
        }
      }
    `);
  }

  // Smooth layout offset matching resizable Nista sidebar width
  if (ux.sidebarEnabled && !isStoriesRoute) {
    rules.push(`
      body {
        padding-left: ${nistaPad}px !important;
        box-sizing: border-box !important;
        transition: padding-left 0.2s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.22s ease !important;
      }
      @media (max-width: 760px) {
        body { padding-left: 0 !important; }
      }
    `);
  }

  rules.push(`
    .nista-exact-date {
      display: inline;
      margin-left: 6px;
      font-size: 10.5px;
      line-height: 1.2;
      font-weight: 400;
      letter-spacing: 0.01em;
      color: #8e8e93;
      cursor: pointer;
      white-space: nowrap;
      transition: color 0.14s ease;
    }
    .nista-exact-date:hover, .nista-exact-date.copied {
      color: #ffffff;
    }
    .nista-exact-date.copied {
      font-weight: 600;
    }

    /* Bare monochrome symbols in post bottom action bar — zero pill/background container */
    .nista-inline-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-right: 4px;
      vertical-align: middle;
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
      padding: 0 !important;
    }
    .nista-inline-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0 !important;
      margin: 0 !important;
      border: none !important;
      border-radius: 0 !important;
      background: transparent !important;
      box-shadow: none !important;
      color: #f5f5f5;
      cursor: pointer;
      opacity: 0.88;
      transition: opacity 0.14s ease, transform 0.12s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .nista-inline-btn:hover {
      opacity: 1;
      background: transparent !important;
      transform: scale(1.06);
    }
    .nista-inline-btn:active {
      transform: scale(0.92);
    }

    .nista-profile-dl-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      margin-left: 4px;
      padding: 0;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: ${theme === 'cream-white' ? '#141414' : '#f5f5f5'};
      cursor: pointer;
      vertical-align: middle;
      opacity: 0.9;
      transition: opacity 0.14s ease, background 0.14s ease, transform 0.1s ease;
    }
    .nista-profile-dl-btn:hover {
      opacity: 1;
      background: ${theme === 'cream-white' ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.1)'};
    }
    .nista-profile-dl-btn:active {
      transform: scale(0.92);
    }

    /* Inline viewer timestamps placed in the blank right area of IG's native Viewers modal */
    .nista-viewer-time {
      margin-left: auto;
      padding-left: 10px;
      font-size: 11px;
      line-height: 1.2;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #8e8e93;
      white-space: nowrap;
      flex-shrink: 0;
      align-self: center;
    }
    .nista-viewer-time.unliked {
      color: #fda4af;
    }
    .nista-inline-btn[data-pinned="1"] {
      opacity: 1;
    }

    /* Stories tray Add Story item matching IG story circle geometry */
    .nista-add-story-item {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      gap: 6px;
      width: 68px;
      padding: 0 3px;
      margin: 0 4px 0 0;
      border: none;
      background: transparent;
      cursor: pointer;
      flex-shrink: 0;
      vertical-align: top;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .nista-add-story-ring {
      width: 62px;
      height: 62px;
      border-radius: 999px;
      border: 1.5px dashed rgba(255, 255, 255, 0.38);
      background: rgba(255, 255, 255, 0.04);
      color: #f5f5f7;
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      transition: border-color 0.15s ease, background 0.15s ease, transform 0.12s ease;
    }
    .nista-add-story-item:hover .nista-add-story-ring {
      border-color: rgba(255, 255, 255, 0.72);
      background: rgba(255, 255, 255, 0.09);
      transform: scale(1.03);
    }
    .nista-add-story-label {
      font-size: 11px;
      line-height: 14px;
      font-weight: 400;
      color: #e4e4e7;
      max-width: 66px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: center;
    }

    /* Unified hover-only controls for Reels, Videos & Stories */
    .nista-hover-stage {
      position: relative;
    }
    .nista-hover-overlay {
      position: absolute;
      inset: 0;
      z-index: 2147483000;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.16s ease;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .nista-hover-stage:hover > .nista-hover-overlay,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay {
      opacity: 1;
    }

    /* Draggable top seek bar */
    .nista-seek-bar {
      position: absolute;
      top: 6px;
      left: 8px;
      right: 8px;
      height: 18px;
      display: flex;
      align-items: center;
      pointer-events: none;
      cursor: pointer;
      touch-action: none;
    }
    .nista-hover-stage:hover > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay .nista-seek-bar {
      pointer-events: auto;
    }
    .nista-seek-track {
      position: relative;
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.34);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
      transition: height 0.12s ease;
    }
    .nista-seek-bar:hover .nista-seek-track,
    .nista-hover-stage.nista-dragging .nista-seek-track {
      height: 6px;
    }
    .nista-seek-fill {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      width: 0%;
      border-radius: 999px;
      background: #ffffff;
    }
    .nista-seek-thumb {
      position: absolute;
      top: 50%;
      left: 0%;
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: #ffffff;
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
      transform: translate(-50%, -50%);
      pointer-events: none;
    }

    /* Circular action buttons on Reels & feed/profile videos */
    .nista-hover-actions {
      position: absolute;
      top: 28px;
      right: 10px;
      display: flex;
      flex-direction: row;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      pointer-events: none;
    }
    .nista-hover-stage:hover > .nista-hover-overlay .nista-hover-actions,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay .nista-hover-actions,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay .nista-hover-actions {
      pointer-events: auto;
    }
    .nista-hover-circle-btn {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      border: 1px solid rgba(0, 0, 0, 0.12);
      background: rgba(255, 255, 255, 0.94);
      color: #111111;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.34);
      transition: transform 0.12s cubic-bezier(0.22, 1, 0.36, 1), background 0.12s ease;
      flex-shrink: 0;
    }
    .nista-hover-circle-btn:hover {
      background: #ffffff;
      transform: scale(1.07);
    }
    .nista-hover-circle-btn:active {
      transform: scale(0.94);
    }
    .nista-hover-circle-btn[data-active="1"] {
      background: #111111;
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.65);
    }

    /* Stories single horizontal line at bottom of Story stage (never stacked) */
    .nista-story-hover-row {
      position: absolute;
      bottom: 66px;
      right: 16px;
      display: flex;
      flex-direction: row;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      pointer-events: none;
      white-space: nowrap;
    }
    .nista-hover-stage:hover > .nista-hover-overlay .nista-story-hover-row,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay .nista-story-hover-row,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay .nista-story-hover-row {
      pointer-events: auto;
    }

    /* Minimal unobtrusive Story Eye fallback when videoControlsEnabled is OFF */
    .nista-story-eye-fallback {
      position: fixed;
      bottom: 22px;
      right: 22px;
      z-index: 2147483600;
      width: 34px;
      height: 34px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(16, 16, 20, 0.78);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      backdrop-filter: blur(8px);
      opacity: 0.75;
      transition: opacity 0.14s ease, transform 0.12s ease;
    }
    .nista-story-eye-fallback:hover {
      opacity: 1;
      transform: scale(1.06);
    }
    .nista-story-eye-fallback.active-eye {
      background: #ffffff;
      color: #111111;
      opacity: 1;
    }

    .nista-deleted-card {
      margin: 4px 0;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px dashed rgba(244, 63, 94, 0.45);
      background: rgba(244, 63, 94, 0.08);
      color: #ffe4e6;
      font-size: 12px;
      line-height: 1.4;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
  `);

  return rules.join('\n');
}

export function applyPageStyles(focus: FocusSettings, ux: UxSettings): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head?.appendChild(style);
  }

  const theme = focus.theme || (focus.oledDark ? 'royal-black' : 'royal-dark');
  document.documentElement.style.colorScheme = theme === 'cream-white' ? 'light' : 'dark';
  style.textContent = buildPageStylesCss(focus, ux, location.pathname);
}
