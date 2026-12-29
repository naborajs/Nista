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
    const focus = makeFocus({ panicBlur: true, panicBlurChats: false });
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
    const focus = makeFocus({ panicBlur: true, panicBlurChats: false });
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
    assert.match(collapsedCss, /\[data-nista-ig-drawer="1"\]\s*\{\s*left:\s*64px\s*!important;/);

    // Pure CSS builder must work without document/window for coral themes too
    const coralLightCss = buildPageStylesCss(makeFocus({ theme: 'coral-light' }), makeUx(), '/');
    assert.ok(coralLightCss.includes('#fcfcfc'));
    assert.ok(coralLightCss.includes('.nista-add-story-top-wrap'));
    assert.ok(coralLightCss.includes('.nista-add-story-top-ring'));
    assert.ok(coralLightCss.includes('#2a373a'));
    assert.ok(coralLightCss.includes('#ff4f64'));
    assert.ok(coralLightCss.includes('.nista-hover-circle-btn[data-active="1"] svg'));
    assert.ok(coralLightCss.includes('.nista-viewer-time.unliked'));
    assert.match(coralLightCss, /\.nista-inline-btn:hover\s*\{\s*background:\s*transparent\s*!important;/);
    const coralDarkCss = buildPageStylesCss(makeFocus({ theme: 'coral-dark' }), makeUx(), '/');
    assert.ok(coralDarkCss.includes('#0f1111'));
    assert.ok(coralDarkCss.includes('#2b2d2d'));
  });

  it('keeps Panic Blur chat-safe across all 5 themes and resets IG nav width variables cleanly', () => {
    const themes: FocusSettings['theme'][] = [
      'royal-dark',
      'royal-black',
      'cream-white',
      'coral-light',
      'coral-dark',
    ];
    for (const theme of themes) {
      const dmCss = buildPageStylesCss(makeFocus({ theme, panicBlur: true, panicBlurChats: false }), makeUx(), '/direct/t/12345/');
      assert.doesNotMatch(dmCss, /(?:^|[^-])filter:\s*blur\(/i, `DM route must not blur on ${theme}`);
      assert.match(dmCss, /\[data-nista-dm-safe="1"\][\s\S]*filter:\s*none\s*!important/);

      const blurAllCss = buildPageStylesCss(makeFocus({ theme, panicBlur: true, panicBlurChats: true, blurDensity: 18 }), makeUx(), '/direct/t/12345/');
      assert.match(blurAllCss, /filter:\s*blur\(18px\)\s*!important/, `Default Blur Mode must blur DMs at chosen density on ${theme}`);

      const feedCss = buildPageStylesCss(
        makeFocus({ theme, panicBlur: true }),
        makeUx({ sidebarEnabled: true, showInstagramSidebar: false }),
        '/',
      );
      assert.match(feedCss, /--nav-narrow-width:\s*0px\s*!important;/);
      assert.match(feedCss, /--nav-medium-width:\s*0px\s*!important;/);
      assert.match(feedCss, /--nav-wide-width:\s*0px\s*!important;/);
      assert.match(feedCss, /\[data-nista-ig-sidebar="1"\][\s\S]*border:\s*none\s*!important;/);
    }
  });

  it('protects active dark hover icons and viewer timestamps on cream-white light theme', () => {
    const creamCss = buildPageStylesCss(makeFocus({ theme: 'cream-white' }), makeUx(), '/');
    assert.ok(creamCss.includes('.nista-hover-circle-btn[data-active="1"] svg'));
    assert.ok(creamCss.includes('.nista-story-eye-fallback svg'));
    assert.ok(creamCss.includes('.nista-viewer-time.unliked'));
    assert.ok(creamCss.includes('#e11d48'));
  });

  it('hides IG native sidebar on /direct/ and profile routes while leaving /stories/ untouched', () => {
    const ux = makeUx({ sidebarEnabled: true, showInstagramSidebar: false, sidebarCollapsed: true });
    for (const route of ['/', '/direct/t/999/', '/ruhanisharma94/']) {
      const css = buildPageStylesCss(makeFocus(), ux, route);
      assert.match(css, /\[data-nista-ig-sidebar="1"\]/, `Expected sidebar hide rule on ${route}`);
      assert.match(css, /padding-left:\s*64px\s*!important;/, `Expected 64px offset on ${route}`);
    }
    const storyCss = buildPageStylesCss(makeFocus(), ux, '/stories/alice/123/');
    assert.ok(!storyCss.includes('[data-nista-ig-sidebar="1"]'));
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
    assert.match(css, /\[data-nista-story-progress="1"\]\s*\{[\s\S]*opacity:\s*0\s*!important;/);
  });

  it('defaults screen-share, screenshot, idle-lock, and chat blur protections ON', () => {
    assert.equal(DEFAULT_SETTINGS.focus.autoBlurOnScreenShare, true);
    assert.equal(DEFAULT_SETTINGS.focus.autoBlurOnScreenshot, true);
    assert.equal(DEFAULT_SETTINGS.focus.autoBlurOnIdleLock, true);
    assert.equal(DEFAULT_SETTINGS.focus.panicBlurChats, true);
  });

  it('uses dark translucent backing and text-shadow on the frosted volume capsule for bright-frame contrast', () => {
    const css = buildPageStylesCss(makeFocus(), makeUx(), '/');
    assert.match(css, /#nista-portal-volume-pop\s*\{[\s\S]*background:\s*rgba\(18,\s*18,\s*22,\s*0\.28\)/);
    assert.match(css, /\.nista-vol-pct\s*\{[\s\S]*text-shadow:\s*0 1px 3px rgba\(0,\s*0,\s*0,\s*0\.65\)/);
  });
});
