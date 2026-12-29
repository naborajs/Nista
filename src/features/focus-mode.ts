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
  const nistaPad = ux.sidebarCollapsed ? 64 : sidebarWidth;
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
      body svg:not([fill="#ff3040"]):not([fill="rgb(255, 48, 64)"]):not(.nista-hover-circle-btn[data-active="1"] svg):not(.nista-story-eye-fallback svg) {
        color: #2a373a !important;
      }
      .nista-hover-circle-btn[data-active="1"] svg,
      .nista-story-eye-fallback svg {
        color: #ffffff !important;
      }
      .nista-inline-btn { color: #2a373a !important; }
      .nista-inline-btn:hover { background: transparent !important; color: #ff4f64 !important; }
      .nista-exact-date { color: #697d80 !important; }
      .nista-exact-date:hover, .nista-exact-date.copied { color: #ff4f64 !important; }
      .nista-viewer-time { color: #697d80 !important; }
      .nista-viewer-time.unliked { color: #ff4f64 !important; }
      .nista-add-story-ring {
        border-color: rgba(42, 55, 58, 0.34) !important;
        background: rgba(42, 55, 58, 0.04) !important;
        color: #2a373a !important;
      }
      .nista-add-story-item:hover .nista-add-story-ring {
        border-color: #ff4f64 !important;
        background: #ffeef1 !important;
        color: #ff4f64 !important;
      }
      .nista-add-story-label {
        color: #2a373a !important;
      }
    `);
  } else if (theme === 'coral-dark') {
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
      .nista-viewer-time {
        color: #6b665f !important;
      }
      .nista-viewer-time.unliked {
        color: #e11d48 !important;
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

  // Configurable Blur Mode (blurs chats & search names by default when panicBlurChats !== false;
  // hovering any single item temporarily lifts blur only on that item!)
  if (focus.panicBlur) {
    const blurPx = Math.min(30, Math.max(4, Number.isFinite(focus.blurDensity) ? Math.round(focus.blurDensity) : 10));
    const blurChats = focus.panicBlurChats !== false;

    if (blurChats) {
      rules.push(`
        main img:not(#nista-shadow-root-host *),
        main video:not(#nista-shadow-root-host *),
        section img:not(#nista-shadow-root-host *),
        section video:not(#nista-shadow-root-host *),
        article img:not(#nista-shadow-root-host *),
        article video:not(#nista-shadow-root-host *),
        header img:not(#nista-shadow-root-host *),
        main span[dir="auto"]:not(#nista-shadow-root-host *),
        div[role="dialog"] img,
        div[role="dialog"] span[dir="auto"],
        [data-nista-ig-drawer="1"] img,
        [data-nista-ig-drawer="1"] span[dir="auto"],
        a[href^="/direct/"] img,
        a[href^="/direct/"] span[dir="auto"],
        div[data-nista-dm-safe="1"] img,
        div[data-nista-dm-safe="1"] video,
        div[data-nista-dm-safe="1"] span[dir="auto"] {
          filter: blur(${blurPx}px) !important;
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
        div[role="dialog"] img:hover,
        div[role="dialog"] span[dir="auto"]:hover,
        [data-nista-ig-drawer="1"] a:hover img,
        [data-nista-ig-drawer="1"] a:hover span[dir="auto"],
        [data-nista-ig-drawer="1"] [role="button"]:hover img,
        [data-nista-ig-drawer="1"] [role="button"]:hover span[dir="auto"],
        a[href^="/direct/"]:hover img,
        a[href^="/direct/"]:hover span[dir="auto"],
        div[data-nista-dm-safe="1"] [role="row"]:hover img,
        div[data-nista-dm-safe="1"] [role="row"]:hover video,
        div[data-nista-dm-safe="1"] [role="row"]:hover span[dir="auto"],
        div[data-nista-dm-safe="1"] img:hover,
        div[data-nista-dm-safe="1"] video:hover,
        div[data-nista-dm-safe="1"] span[dir="auto"]:hover,
        .nista-hover-stage:hover video,
        .nista-hover-stage.nista-hover-active video,
        .nista-hover-stage:hover img,
        .nista-hover-stage.nista-hover-active img {
          filter: blur(0) !important;
        }
      `);
    } else {
      if (!isDirectRoute) {
        rules.push(`
          main img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *):not(a[href^="/direct/"] *),
          main video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *):not(a[href^="/direct/"] *),
          section img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *):not(a[href^="/direct/"] *),
          section video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
          article img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
          article video:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
          header img:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *),
          main span[dir="auto"]:not([data-nista-dm-safe="1"]):not([data-nista-dm-safe="1"] *) {
            filter: blur(${blurPx}px) !important;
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
  }

  // Hide Instagram's duplicate native left sidebar cleanly when Nista sidebar is enabled
  if (ux.sidebarEnabled && !ux.showInstagramSidebar && !isStoriesRoute) {
    rules.push(`
      :root, html, body, main, div[role="main"] {
        --nav-narrow-width: 0px !important;
        --nav-medium-width: 0px !important;
        --nav-wide-width: 0px !important;
      }
      ${isDirectRoute ? `
      main, div[role="main"] {
        margin-left: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
      }
      main > section, div[role="main"] > section {
        margin-left: 0 !important;
        width: 100% !important;
        max-width: 100% !important;
      }` : ''}
      [data-nista-ig-sidebar="1"] {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
        min-width: 0 !important;
        max-width: 0 !important;
        flex: 0 0 0px !important;
        margin: 0 !important;
        padding: 0 !important;
        border: none !important;
        overflow: hidden !important;
        visibility: hidden !important;
        pointer-events: none !important;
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
      color: ${theme === 'cream-white' ? '#141414' : theme === 'coral-light' ? '#2a373a' : '#f5f5f5'};
      cursor: pointer;
      vertical-align: middle;
      opacity: 0.9;
      transition: opacity 0.14s ease, background 0.14s ease, transform 0.1s ease;
    }
    .nista-profile-dl-btn:hover {
      opacity: 1;
      background: ${theme === 'cream-white' ? 'rgba(0, 0, 0, 0.08)' : theme === 'coral-light' ? '#ffeef1' : 'rgba(255, 255, 255, 0.1)'};
    }
    .nista-profile-dl-btn:active {
      transform: scale(0.92);
    }

    /* Native Instagram-font profile info & direct auto-save stories strip */
    .nista-profile-meta-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 10px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 12.5px;
      line-height: 18px;
    }
    .nista-profile-meta-text {
      color: ${theme === 'cream-white' || theme === 'coral-light' ? '#737373' : '#a8a8a8'};
      font-weight: 400;
      margin-right: 2px;
    }
    .nista-profile-pill-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 30px;
      padding: 0 13px;
      border-radius: 8px;
      border: none;
      background: ${theme === 'cream-white' || theme === 'coral-light' ? '#efefef' : '#363636'};
      color: ${theme === 'cream-white' || theme === 'coral-light' ? '#0f0f0f' : '#f5f5f5'};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease, transform 0.1s ease;
    }
    .nista-profile-pill-btn:hover {
      background: ${theme === 'cream-white' || theme === 'coral-light' ? '#dbdbdb' : '#4a4a4a'};
    }
    .nista-profile-pill-btn.is-on {
      background: #0095f6;
      color: #ffffff;
    }
    .nista-profile-pill-btn.is-on:hover {
      background: #1877f2;
    }
    .nista-profile-pill-btn:active {
      transform: scale(0.96);
    }

    /* Inline viewer timestamps pinned cleanly once on the right middle of each Viewers modal row */
    .nista-viewer-time {
      position: absolute !important;
      right: 14px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 11px;
      line-height: 1.2;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      color: #a1a1aa;
      white-space: nowrap;
      pointer-events: none;
      text-align: right;
      z-index: 2;
    }
    .nista-viewer-time.unliked {
      color: #fda4af;
    }
    .nista-inline-btn[data-pinned="1"] {
      opacity: 1;
    }

    /* Top-left Add Story dashed circle (inline with Stories tray when present, top-left fallback otherwise) */
    .nista-add-story-tray-row {
      display: flex !important;
      flex-direction: row !important;
      align-items: center !important;
      gap: 8px !important;
      width: 100% !important;
      max-width: 630px !important;
      margin: 4px auto 8px !important;
    }
    .nista-add-story-tray-row > :not(.nista-add-story-top-wrap) {
      flex: 1 1 auto !important;
      min-width: 0 !important;
    }
    .nista-add-story-top-wrap {
      width: 100%;
      max-width: 630px;
      margin: 0 auto 6px;
      padding: 4px 0 2px 6px;
      display: flex;
      justify-content: flex-start;
      align-items: center;
      flex-shrink: 0;
    }
    .nista-add-story-top-wrap.inline-tray {
      width: 88px;
      max-width: 88px;
      margin: 0 !important;
      padding: 0 2px !important;
      overflow: hidden !important;
      will-change: transform, width, opacity;
      flex-shrink: 0 !important;
    }
    .nista-add-story-top-wrap.inline-tray.is-scrolled-away {
      padding: 0 !important;
      pointer-events: none !important;
    }
    .nista-add-story-top-wrap.no-tray-top {
      margin: 0 auto 12px !important;
      padding: 8px 0 0 0 !important;
      max-width: 630px !important;
      width: 100% !important;
      justify-content: flex-start !important;
    }
    ${pathname === '/' ? `main, div[role="main"] { padding-top: 4px !important; }` : ''}
    .nista-add-story-top-btn {
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 7px;
      padding: 4px 10px;
      border: none;
      background: transparent;
      cursor: pointer;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .nista-add-story-top-ring {
      width: 68px;
      height: 68px;
      border-radius: 999px;
      border: 1.5px dashed ${theme === 'cream-white' ? 'rgba(20, 20, 20, 0.36)' : theme === 'coral-light' ? 'rgba(42, 55, 58, 0.38)' : 'rgba(255, 255, 255, 0.38)'};
      background: ${theme === 'cream-white' ? 'rgba(20, 20, 20, 0.04)' : theme === 'coral-light' ? '#ffffff' : 'rgba(255, 255, 255, 0.06)'};
      color: ${theme === 'cream-white' ? '#141414' : theme === 'coral-light' ? '#2a373a' : '#e4e4e7'};
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      transition: border-color 0.16s ease, background 0.16s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), color 0.16s ease;
    }
    .nista-add-story-top-btn:hover .nista-add-story-top-ring {
      border-color: ${theme === 'coral-light' || theme === 'coral-dark' ? '#ff4f64' : theme === 'cream-white' ? '#141414' : 'rgba(255, 255, 255, 0.86)'};
      background: ${theme === 'cream-white' ? 'rgba(20, 20, 20, 0.08)' : theme === 'coral-light' ? '#ffeef1' : theme === 'coral-dark' ? 'rgba(255, 79, 100, 0.14)' : 'rgba(255, 255, 255, 0.12)'};
      color: ${theme === 'coral-light' || theme === 'coral-dark' ? '#ff4f64' : theme === 'cream-white' ? '#141414' : '#ffffff'};
      transform: scale(1.05);
    }
    .nista-add-story-top-btn:active .nista-add-story-top-ring {
      transform: scale(0.95);
    }
    .nista-add-story-top-label {
      font-size: 11.5px;
      line-height: 14px;
      font-weight: 500;
      color: ${theme === 'cream-white' ? '#141414' : theme === 'coral-light' ? '#2a373a' : '#e4e4e7'};
      white-space: nowrap;
      text-align: center;
    }

    /* Top-level portal controls: strictly transparent backgrounds, crisp shadows only */
    #nista-portal-bar,
    #nista-portal-bar * {
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
    }
    #nista-portal-bar {
      opacity: 0;
      transition: opacity 0.16s ease;
    }
    #nista-portal-bar.nista-visible {
      opacity: 1;
    }
    #nista-portal-bar .nista-seek-range {
      background: rgba(255, 255, 255, 0.34) !important;
    }
    /* Sleek translucent frosted glass vertical volume capsule (no black box!) */
    #nista-portal-volume-pop {
      position: fixed;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      width: 30px;
      padding: 10px 0 8px;
      border-radius: 999px;
      background: rgba(18, 18, 22, 0.28);
      backdrop-filter: blur(14px) saturate(1.4);
      -webkit-backdrop-filter: blur(14px) saturate(1.4);
      border: 1px solid rgba(255, 255, 255, 0.28);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
      opacity: 0;
      pointer-events: none;
      transform: translateY(4px);
      transition: opacity 0.14s ease, transform 0.14s ease;
      box-sizing: border-box;
    }
    #nista-portal-volume-pop.nista-vol-open {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0);
    }
    #nista-portal-volume-pop .nista-vol-range {
      -webkit-appearance: none;
      appearance: none;
      writing-mode: vertical-lr;
      direction: rtl;
      width: 4px;
      height: 78px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.28);
      outline: none;
      cursor: pointer;
      margin: 0;
      padding: 0;
    }
    #nista-portal-volume-pop .nista-vol-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: #ffffff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
      cursor: pointer;
    }
    #nista-portal-volume-pop .nista-vol-pct {
      font-size: 9px;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      color: rgba(255, 255, 255, 0.94);
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.65);
      user-select: none;
    }
    #nista-portal-story-row {
      opacity: 0;
      transition: opacity 0.16s ease;
    }
    #nista-portal-story-row.nista-visible {
      opacity: 1;
    }
    #nista-portal-story-row button {
      background: transparent !important;
      border: none !important;
      box-shadow: none !important;
    }
    /* Hide Instagram's native mute button & its dark outer circle/pill (tagged by JS with data-nista-hidden-mute) */
    [data-nista-hidden-mute="1"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    /* Hide Instagram's thin native Story progress line while Nista's controllable seek bar replaces it (one line only!) */
    [data-nista-story-progress="1"] {
      opacity: 0 !important;
      visibility: hidden !important;
      pointer-events: none !important;
      transition: opacity 0.14s ease !important;
    }

    /* Unified hover-only controls for Reels, Videos & Stories */
    .nista-hover-stage {
      position: relative;
    }
    .nista-hover-overlay {
      position: absolute;
      inset: 0;
      z-index: 2147483630;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.14s ease;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .nista-hover-stage:hover > .nista-hover-overlay,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay {
      opacity: 1;
    }
    .nista-hover-stage.nista-menu-open > .nista-hover-overlay,
    .nista-hover-stage.nista-paused > .nista-hover-overlay {
      opacity: 1;
    }

    /* Fullscreen in-place zoom styling */
    .nista-hover-stage:fullscreen {
      background: #000000 !important;
      width: 100vw !important;
      height: 100vh !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    .nista-hover-stage:fullscreen video {
      width: 100vw !important;
      height: 100vh !important;
      max-width: 100vw !important;
      max-height: 100vh !important;
      object-fit: contain !important;
    }

    /* Draggable native range seek bar at the top edge */
    .nista-seek-bar {
      position: absolute;
      top: 0;
      left: 8px;
      right: 8px;
      height: 22px;
      display: flex;
      align-items: center;
      pointer-events: auto !important;
      cursor: pointer;
      touch-action: none;
      z-index: 2147483647 !important;
    }
    .nista-seek-range {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.34);
      outline: none;
      cursor: pointer;
      margin: 0;
      padding: 0;
      pointer-events: auto !important;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
      transition: height 0.12s ease;
    }
    .nista-seek-bar:hover .nista-seek-range,
    .nista-hover-stage.nista-dragging .nista-seek-range {
      height: 6px;
    }
    .nista-seek-range::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 13px;
      height: 13px;
      border-radius: 999px;
      background: #ffffff;
      border: 1px solid rgba(0, 0, 0, 0.25);
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.6);
      cursor: grab;
    }
    .nista-seek-range::-webkit-slider-thumb:active {
      cursor: grabbing;
      transform: scale(1.15);
    }
    .nista-hover-stage:hover > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-menu-open > .nista-hover-overlay .nista-seek-bar,
    .nista-hover-stage.nista-paused > .nista-hover-overlay .nista-seek-bar {
      pointer-events: auto;
    }
    .nista-seek-time-pill {
      position: absolute;
      top: 18px;
      left: 0;
      padding: 2px 6px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.72);
      color: #ffffff;
      font-size: 10px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.12s ease;
    }
    .nista-seek-bar:hover .nista-seek-time-pill,
    .nista-hover-stage.nista-dragging .nista-seek-time-pill {
      opacity: 1;
    }

    /* Bottom media bar (Play/Pause, Time, Fullscreen Zoom, 3-dot Speed/About — clears IG native mute icon) */
    .nista-media-bar {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      padding: 20px 52px 8px 10px;
      background: linear-gradient(transparent, rgba(0, 0, 0, 0.78));
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      pointer-events: none;
      z-index: 2147483635;
    }
    /* Docked Reel side actions matching Instagram's right Like/Comment/Save column */
    .nista-reel-side-actions {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      margin-top: 10px;
      padding: 4px 0;
      z-index: 2147483630;
    }
    .nista-reel-side-btn {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: ${theme === 'cream-white' ? '#141414' : theme === 'coral-light' ? '#2a373a' : '#f5f5f7'};
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      opacity: 0.92;
      transition: transform 0.12s ease, opacity 0.12s ease, background 0.12s ease;
    }
    .nista-reel-side-btn:hover {
      opacity: 1;
      background: ${theme === 'cream-white' || theme === 'coral-light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.14)'};
      transform: scale(1.08);
    }
    .nista-reel-side-btn[data-active="1"] {
      background: ${theme === 'cream-white' || theme === 'coral-light' ? '#141414' : '#ffffff'};
      color: ${theme === 'cream-white' || theme === 'coral-light' ? '#ffffff' : '#09090b'};
    }
    .nista-hover-stage:hover > .nista-hover-overlay .nista-media-bar,
    .nista-hover-stage.nista-hover-active > .nista-hover-overlay .nista-media-bar,
    .nista-hover-stage.nista-dragging > .nista-hover-overlay .nista-media-bar,
    .nista-hover-stage.nista-menu-open > .nista-hover-overlay .nista-media-bar,
    .nista-hover-stage.nista-paused > .nista-hover-overlay .nista-media-bar {
      pointer-events: auto;
    }
    .nista-media-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .nista-media-btn {
      width: 30px;
      height: 30px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      transition: background 0.12s ease, transform 0.1s ease;
    }
    .nista-media-btn:hover {
      background: rgba(255, 255, 255, 0.18);
    }
    .nista-media-btn:active {
      transform: scale(0.92);
    }
    .nista-media-time {
      background: transparent;
      border: none;
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      padding: 3px 6px;
      border-radius: 4px;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.65);
    }
    .nista-media-time:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .nista-vol-wrap {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .nista-vol-slider {
      width: 0;
      opacity: 0;
      pointer-events: none;
      accent-color: #ffffff;
      transition: width 0.16s ease, opacity 0.16s ease;
      cursor: pointer;
    }
    .nista-vol-wrap:hover .nista-vol-slider {
      width: 68px;
      opacity: 1;
      pointer-events: auto;
    }
    .nista-media-menu {
      position: absolute;
      right: 10px;
      bottom: 48px;
      width: 224px;
      padding: 10px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(14, 14, 18, 0.94);
      backdrop-filter: blur(10px);
      color: #f5f5f7;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
      pointer-events: auto;
      z-index: 2147483600;
    }
    .nista-media-menu-title {
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #a1a1aa;
      margin-bottom: 6px;
    }
    .nista-speed-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      margin-bottom: 8px;
    }
    .nista-speed-btn {
      padding: 4px 0;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: transparent;
      color: #f5f5f7;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .nista-speed-btn[data-active="1"] {
      background: #ffffff;
      color: #09090b;
      border-color: #ffffff;
    }
    .nista-about-toggle-btn {
      width: 100%;
      padding: 6px 8px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      text-align: center;
    }
    .nista-about-toggle-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .nista-about-box {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 10.5px;
    }
    .nista-about-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .nista-about-k {
      color: #a1a1aa;
      flex-shrink: 0;
    }
    .nista-about-v {
      color: #ffffff;
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: right;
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
      position: relative;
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
    .nista-hover-dl-count {
      position: absolute;
      top: -4px;
      right: -4px;
      min-width: 15px;
      height: 15px;
      padding: 0 3px;
      border-radius: 999px;
      background: #111111;
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.72);
      font-size: 9px;
      line-height: 13px;
      font-weight: 700;
      text-align: center;
      pointer-events: none;
      box-sizing: border-box;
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

    /* Stories single horizontal line pinned solidly above the reply bar (never sways or hides on hover-out) */
    .nista-story-overlay {
      opacity: 1 !important;
      z-index: 2147483640 !important;
    }
    .nista-story-hover-row {
      position: absolute;
      bottom: 68px;
      right: 16px;
      display: flex;
      flex-direction: row;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      pointer-events: auto !important;
      white-space: nowrap;
      z-index: 2147483645 !important;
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
  const isLight = theme === 'cream-white' || theme === 'coral-light';
  document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
  style.textContent = buildPageStylesCss(focus, ux, location.pathname);

  // Mirror minimal prepaint state for 0ms document_start anti-flash on next open
  try {
    localStorage.setItem(
      '__nista_prepaint_v1__',
      JSON.stringify({
        theme,
        panicBlur: Boolean(focus.panicBlur),
        panicBlurChats: focus.panicBlurChats !== false,
        blurDensity: focus.blurDensity || 10,
      }),
    );
  } catch {
    // ignore storage errors
  }

  // Remove prepaint shim once authoritative dynamic styles are mounted
  document.getElementById('nista-prepaint-styles')?.remove();
}
