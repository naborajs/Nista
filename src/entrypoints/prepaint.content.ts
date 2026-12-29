const PREPAINT_KEY = '__nista_prepaint_v1__';
const PREPAINT_STYLE_ID = 'nista-prepaint-styles';
const SETTINGS_STORAGE_KEY = 'nista_settings_v1';

interface PrepaintState {
  theme?: string;
  panicBlur?: boolean;
  panicBlurChats?: boolean;
  blurDensity?: number;
}

function buildPrepaintCss(state: PrepaintState): string {
  const parts: string[] = [];
  if (state.theme === 'royal-black') {
    parts.push('html, body { background-color: #000000 !important; color: #f5f5f5 !important; }');
  } else if (state.theme === 'cream-white') {
    parts.push('html, body { background-color: #f7f4ee !important; color: #141414 !important; }');
  } else if (state.theme === 'coral-light') {
    parts.push('html, body { background-color: #fcfcfc !important; color: #2a373a !important; }');
  } else if (state.theme === 'coral-dark') {
    parts.push('html, body { background-color: #0f1111 !important; color: #fcfcfc !important; }');
  } else if (state.theme === 'royal-dark') {
    parts.push('html, body { background-color: #0e0e11 !important; color: #f5f5f7 !important; }');
  }

  if (state.panicBlur) {
    const px = Math.min(30, Math.max(4, Number.isFinite(state.blurDensity) ? Math.round(state.blurDensity!) : 10));
    if (state.panicBlurChats !== false) {
      parts.push(`
        body img, body video, main span[dir="auto"], a[href^="/direct/"] span[dir="auto"], div[role="dialog"] img, div[role="dialog"] span[dir="auto"] {
          filter: blur(${px}px) !important;
        }
      `);
    } else if (!location.pathname.startsWith('/direct')) {
      parts.push(`
        main img, main video, section img, section video, article img, article video, header img, main span[dir="auto"] {
          filter: blur(${px}px) !important;
        }
      `);
    }
  }
  return parts.join('\n');
}

function applyPrepaintStyle(state: PrepaintState): void {
  if (document.getElementById('nista-dynamic-page-styles')) return;
  const css = buildPrepaintCss(state);
  let el = document.getElementById(PREPAINT_STYLE_ID) as HTMLStyleElement | null;
  if (!css) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = PREPAINT_STYLE_ID;
    (document.head || document.documentElement).appendChild(el);
  }
  el.textContent = css;
}

export default defineContentScript({
  matches: ['https://www.instagram.com/*'],
  world: 'ISOLATED',
  runAt: 'document_start',
  main() {
    // 1. Synchronous 0ms prepaint from localStorage (prevents any unblurred flash before React loads!)
    try {
      const raw = localStorage.getItem(PREPAINT_KEY);
      if (raw) {
        applyPrepaintStyle(JSON.parse(raw) as PrepaintState);
      }
    } catch {
      // ignore malformed cache
    }

    // 2. Confirm asynchronously against canonical chrome.storage.local
    try {
      chrome.storage?.local?.get?.(SETTINGS_STORAGE_KEY, (data) => {
        const s = data?.[SETTINGS_STORAGE_KEY] as { focus?: PrepaintState } | undefined;
        if (!s?.focus) return;
        const snapshot: PrepaintState = {
          theme: s.focus.theme,
          panicBlur: s.focus.panicBlur,
          panicBlurChats: s.focus.panicBlurChats,
          blurDensity: s.focus.blurDensity,
        };
        try {
          localStorage.setItem(PREPAINT_KEY, JSON.stringify(snapshot));
        } catch {
          // ignore quota errors
        }
        applyPrepaintStyle(snapshot);
      });
    } catch {
      // ignore if extension context unavailable
    }
  },
});
