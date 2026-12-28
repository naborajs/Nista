import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPageStylesCss } from '../src/features/focus-mode.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants.ts';
import type { FocusSettings, UxSettings } from '../src/shared/types.ts';

function makeFocus(overrides: Partial<FocusSettings> = {}): FocusSettings {
  return { ...DEFAULT_SETTINGS.focus, ...overrides };
}

function makeUx(overrides: Partial<UxSettings> = {}): UxSettings {
  return { ...DEFAULT_SETTINGS.ux, ...overrides };
}

describe('buildPageStylesCss — Chat-safe Panic Blur & IG sidebar visibility', () => {
  it('blurs feed, reel, story, and profile media on non-DM routes while protecting DM-safe elements', () => {
    const focus = makeFocus({ panicBlur: true });
    const ux = makeUx();

    for (const pathname of ['/', '/reels/', '/stories/alice/123/', '/alice/']) {
      const css = buildPageStylesCss(focus, ux, pathname);
      assert.match(css, /filter:\s*blur\(10px\)\s*!important/, `Expected blur(10px) on ${pathname}`);
      for (const selector of [
        'main img:not([data-nista-dm-safe="1"])',
        'main video:not([data-nista-dm-safe="1"])',
        'section img:not([data-nista-dm-safe="1"])',
        'section video:not([data-nista-dm-safe="1"])',
        'article img:not([data-nista-dm-safe="1"])',
        'article video:not([data-nista-dm-safe="1"])',
      ]) {
        assert.ok(css.includes(selector), `Expected selector "${selector}" on ${pathname}`);
      }
      assert.ok(css.includes(':not(a[href^="/direct/"] *)'));
      assert.match(
        css,
        /\[data-nista-dm-safe="1"\],\s*\[data-nista-dm-safe="1"\] \*,\s*a\[href\^="\/direct\/"\],\s*a\[href\^="\/direct\/"\] \*\s*\{\s*filter:\s*none\s*!important;/,
      );
    }
  });

  it('never blurs DM thread lists or open chats on /direct routes', () => {
    const focus = makeFocus({ panicBlur: true });
    const ux = makeUx();

    for (const pathname of ['/direct/inbox/', '/direct/t/340282366841710/']) {
      const css = buildPageStylesCss(focus, ux, pathname);
      assert.doesNotMatch(css, /(?:^|[^-])filter:\s*blur\(/i, `Did not expect filter: blur( on ${pathname}`);
      assert.ok(!css.includes('main span[dir="auto"]:not('));
      assert.match(css, /\[data-nista-dm-safe="1"\][\s\S]*filter:\s*none\s*!important/);
    }
  });

  it('emits no Panic Blur filter rules when panicBlur is false', () => {
    const css = buildPageStylesCss(makeFocus({ panicBlur: false }), makeUx(), '/');
    assert.doesNotMatch(css, /(?:^|[^-])filter:\s*blur\(/i);
    assert.ok(!css.includes('data-nista-dm-safe'));
  });

  it('hides IG native sidebar and offsets slide-out drawers when showInstagramSidebar is false', () => {
    const css = buildPageStylesCss(
      makeFocus(),
      makeUx({ sidebarEnabled: true, showInstagramSidebar: false, sidebarWidth: 260, sidebarCollapsed: false }),
      '/',
    );
    assert.match(css, /\[data-nista-ig-sidebar="1"\]\s*\{\s*display:\s*none\s*!important;/);
    assert.match(css, /\[data-nista-ig-drawer="1"\]\s*\{\s*left:\s*260px\s*!important;/);

    const collapsedCss = buildPageStylesCss(
      makeFocus(),
      makeUx({ sidebarEnabled: true, showInstagramSidebar: false, sidebarWidth: 260, sidebarCollapsed: true }),
      '/',
    );
    assert.match(collapsedCss, /\[data-nista-ig-drawer="1"\]\s*\{\s*left:\s*60px\s*!important;/);
  });

  it('keeps IG native sidebar visible when showInstagramSidebar is true or sidebarEnabled is false', () => {
    const shownCss = buildPageStylesCss(
      makeFocus(),
      makeUx({ sidebarEnabled: true, showInstagramSidebar: true }),
      '/',
    );
    assert.ok(!shownCss.includes('[data-nista-ig-sidebar="1"]'));

    const disabledSidebarCss = buildPageStylesCss(
      makeFocus(),
      makeUx({ sidebarEnabled: false, showInstagramSidebar: false }),
      '/',
    );
    assert.ok(!disabledSidebarCss.includes('[data-nista-ig-sidebar="1"]'));
  });

  it('keeps Story hover controls in a single horizontal row and post inline buttons bare', () => {
    const css = buildPageStylesCss(makeFocus(), makeUx(), '/stories/alice/1/');
    assert.match(css, /\.nista-story-hover-row\s*\{[\s\S]*flex-direction:\s*row;[\s\S]*flex-wrap:\s*nowrap;/);
    assert.match(css, /\.nista-inline-btn\s*\{[\s\S]*border:\s*none\s*!important;[\s\S]*background:\s*transparent\s*!important;/);
  });
});
