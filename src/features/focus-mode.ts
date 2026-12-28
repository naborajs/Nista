import type { FocusSettings, UxSettings } from '../shared/types';

const STYLE_ID = 'nista-dynamic-page-styles';

export function applyPageStyles(focus: FocusSettings, ux: UxSettings): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head?.appendChild(style);
  }

  const theme = focus.theme || (focus.oledDark ? 'royal-black' : 'royal-dark');
  const rules: string[] = [];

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
    document.documentElement.style.colorScheme = 'dark';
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
  } else if (theme === 'cream-white') {
    document.documentElement.style.colorScheme = 'light';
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
      body svg:not([fill="#ff3040"]):not([fill="rgb(255, 48, 64)"]) {
        color: #141414 !important;
      }
      .nista-inline-btn {
        color: #141414 !important;
      }
      .nista-inline-btn:hover {
        background: rgba(0, 0, 0, 0.08) !important;
      }
      .nista-exact-date {
        color: #6b665f !important;
      }
      .nista-exact-date:hover, .nista-exact-date.copied {
        color: #111111 !important;
      }
    `);
  } else {
    // Royal Dark (#0e0e11 rich deep charcoal)
    document.documentElement.style.colorScheme = 'dark';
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
  if (focus.hideHomeFeed && location.pathname === '/') {
    rules.push(`main article { display: none !important; }`);
  }
  if (focus.hideSuggested) {
    rules.push(`[aria-label*="Suggested"], a[href="/explore/people/"] { display: none !important; }`);
  }

  if (focus.panicBlur) {
    rules.push(`
      a[href^="/direct/"], div[role="listbox"], div[role="listitem"] img,
      main img, main video, header img, span[dir="auto"] {
        filter: blur(10px) !important;
        transition: filter 0.14s ease !important;
      }
      a[href^="/direct/"]:hover, div[role="listitem"]:hover img,
      main img:hover, main video:hover, span[dir="auto"]:hover {
        filter: blur(0) !important;
      }
    `);
  }

  // Smooth layout offset matching resizable Nista sidebar width
  const sidebarWidth = Math.min(340, Math.max(188, ux.sidebarWidth || 228));
  if (ux.sidebarEnabled && !location.pathname.startsWith('/stories/')) {
    const pad = ux.sidebarCollapsed ? 60 : sidebarWidth;
    rules.push(`
      body {
        padding-left: ${pad}px !important;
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

    .nista-inline-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      margin-right: 4px;
      vertical-align: middle;
    }
    .nista-inline-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: #f5f5f5;
      cursor: pointer;
      opacity: 0.9;
      transition: opacity 0.14s ease, background 0.14s ease, transform 0.12s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .nista-inline-btn:hover {
      opacity: 1;
      background: rgba(255, 255, 255, 0.09);
    }
    .nista-inline-btn:active {
      transform: scale(0.92);
    }

    .nista-reel-actions {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .nista-reel-actions .nista-inline-btn {
      width: 36px;
      height: 36px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      backdrop-filter: blur(8px);
    }

    .nista-media-toolbar {
      position: absolute;
      bottom: 12px;
      right: 12px;
      z-index: 30;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px;
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.78);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .nista-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: #ffffff;
      cursor: pointer;
      padding: 0;
      transition: background 0.14s ease, transform 0.1s ease;
    }
    .nista-icon-btn:hover {
      background: rgba(255, 255, 255, 0.14);
      transform: scale(1.04);
    }

    .nista-story-dock {
      position: fixed;
      bottom: 22px;
      right: 26px;
      z-index: 2147483635;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px 7px;
      border-radius: 12px;
      background: rgba(12, 12, 14, 0.9);
      backdrop-filter: blur(14px);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .nista-story-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 32px;
      min-width: 32px;
      padding: 0 9px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: #ffffff;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease;
      white-space: nowrap;
    }
    .nista-story-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }
    .nista-story-btn.active-eye {
      background: #ffffff;
      color: #000000;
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

  style.textContent = rules.join('\n');
}
