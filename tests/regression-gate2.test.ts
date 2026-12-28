import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPageStylesCss } from '../src/features/focus-mode.ts';
import { DEFAULT_SETTINGS, mergeSettings } from '../src/shared/constants.ts';
import { extractUsernameFromPath, formatCompactDate } from '../src/shared/format.ts';
import {
  classifyOutgoingHttp,
  classifyOutgoingWsPayload,
  isOutgoingDmSendHttp,
  isOutgoingStoryLikeHttp,
} from '../src/ghost/patterns.ts';
import type { FocusSettings, GhostSettings, NistaTheme, UxSettings } from '../src/shared/types.ts';

const MONTH_WORDS_RE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/i;
const FOUR_DIGIT_YEAR_RE = /\b(?:19|20)\d{2}\b/;

function makeFocus(overrides: Partial<FocusSettings> = {}): FocusSettings {
  return { ...DEFAULT_SETTINGS.focus, ...overrides };
}

function makeUx(overrides: Partial<UxSettings> = {}): UxSettings {
  return { ...DEFAULT_SETTINGS.ux, ...overrides };
}

function makeGhost(overrides: Partial<GhostSettings> = {}): GhostSettings {
  return { ...DEFAULT_SETTINGS.ghost, ...overrides };
}

describe('R1 Boundary Regression — formatCompactDate & profile path guard', () => {
  it('handles midnight, noon, and single-digit month/day in both 12h and 24h without month words or year', () => {
    const samples = [
      { label: 'midnight', ms: new Date(2026, 0, 5, 0, 5, 0).getTime() },
      { label: 'noon', ms: new Date(2026, 0, 5, 12, 5, 0).getTime() },
      { label: 'single-digit', ms: new Date(2026, 2, 3, 9, 4, 0).getTime() },
    ];

    for (const s of samples) {
      const f12 = formatCompactDate(s.ms, false);
      assert.ok(f12.includes(' · '), `${s.label} 12h missing separator: "${f12}"`);
      assert.match(f12, /\b(?:am|pm)\b/i, `${s.label} 12h missing AM/PM: "${f12}"`);
      assert.doesNotMatch(f12, MONTH_WORDS_RE, `${s.label} 12h has month word: "${f12}"`);
      assert.doesNotMatch(f12, FOUR_DIGIT_YEAR_RE, `${s.label} 12h has year: "${f12}"`);

      const f24 = formatCompactDate(s.ms, true);
      assert.ok(f24.includes(' · '), `${s.label} 24h missing separator: "${f24}"`);
      assert.doesNotMatch(f24, /\b(?:am|pm)\b/i, `${s.label} 24h unexpected AM/PM: "${f24}"`);
      assert.doesNotMatch(f24, MONTH_WORDS_RE, `${s.label} 24h has month word: "${f24}"`);
      assert.doesNotMatch(f24, FOUR_DIGIT_YEAR_RE, `${s.label} 24h has year: "${f24}"`);
    }
  });

  it('returns empty string for out-of-range Date timestamps and negative infinity', () => {
    assert.equal(formatCompactDate(1e20), '');
    assert.equal(formatCompactDate(Number.NEGATIVE_INFINITY), '');
    assert.equal(formatCompactDate(-1), '');
  });

  it('ignores reserved Instagram routes in extractUsernameFromPath', () => {
    for (const reserved of ['/explore/', '/reels/', '/direct/', '/stories/', '/accounts/', '/notifications/', '/saved/', '/live/']) {
      assert.equal(extractUsernameFromPath(reserved), undefined, `Expected undefined for ${reserved}`);
    }
    assert.equal(extractUsernameFromPath('/alice.dev/'), 'alice.dev');
  });
});

describe('R1/R3/R4 Regression — buildPageStylesCss retired classes, hover-only CSS & DM-safe routes', () => {
  it('omits retired .nista-media-toolbar, #nista-story-dock, and .nista-reel-actions selectors', () => {
    const css = buildPageStylesCss(makeFocus({ panicBlur: true }), makeUx(), '/');
    assert.ok(!css.includes('.nista-media-toolbar'));
    assert.ok(!css.includes('#nista-story-dock'));
    assert.ok(!css.includes('.nista-reel-actions'));
  });

  it('enforces bare styling on .nista-inline-btn and hover-only opacity/pointer-events on .nista-hover-overlay', () => {
    const css = buildPageStylesCss(makeFocus(), makeUx(), '/reels/');
    assert.match(
      css,
      /\.nista-inline-btn\s*\{[\s\S]*border:\s*none\s*!important;[\s\S]*background:\s*transparent\s*!important;[\s\S]*box-shadow:\s*none\s*!important;/,
    );
    assert.match(
      css,
      /\.nista-hover-overlay\s*\{[\s\S]*pointer-events:\s*none;[\s\S]*opacity:\s*0;/,
    );
    assert.match(
      css,
      /\.nista-hover-stage:hover\s*>\s*\.nista-hover-overlay,[\s\S]*\.nista-hover-stage\.nista-hover-active\s*>\s*\.nista-hover-overlay,[\s\S]*\.nista-hover-stage\.nista-dragging\s*>\s*\.nista-hover-overlay\s*\{\s*opacity:\s*1;\s*\}/,
    );
    assert.match(
      css,
      /\.nista-story-hover-row\s*\{[\s\S]*display:\s*flex;[\s\S]*flex-direction:\s*row;[\s\S]*flex-wrap:\s*nowrap;[\s\S]*white-space:\s*nowrap;/,
    );
  });

  it('keeps DM routes unblurred and protects DM-safe elements across all 5 themes', () => {
    const themes: NistaTheme[] = ['royal-dark', 'royal-black', 'cream-white', 'coral-light', 'coral-dark'];
    for (const theme of themes) {
      const focus = makeFocus({ panicBlur: true, panicBlurChats: false, theme });
      const ux = makeUx();

      for (const dmPath of ['/direct/', '/direct/inbox/', '/direct/t/340282366841710/', '/direct/requests/']) {
        const dmCss = buildPageStylesCss(focus, ux, dmPath);
        assert.doesNotMatch(dmCss, /(?:^|[^-])filter:\s*blur\(/i, `Unexpected blur on ${dmPath} (${theme})`);
        assert.match(dmCss, /\[data-nista-dm-safe="1"\][\s\S]*filter:\s*none\s*!important;/);
      }

      for (const mediaPath of ['/', '/reels/C123abc/', '/stories/bob/999/', '/alice/', '/explore/', '/p/XYZ/']) {
        const mediaCss = buildPageStylesCss(focus, ux, mediaPath);
        assert.match(mediaCss, /filter:\s*blur\(10px\)\s*!important/, `Expected blur on ${mediaPath} (${theme})`);
        assert.match(mediaCss, /\[data-nista-dm-safe="1"\],\s*\[data-nista-dm-safe="1"\] \*,\s*a\[href\^="\/direct\/"\],\s*a\[href\^="\/direct\/"\] \*\s*\{\s*filter:\s*none\s*!important;/);
      }
    }
  });

  it('does not apply sidebar padding or IG sidebar hiding on /stories/ routes', () => {
    const css = buildPageStylesCss(makeFocus(), makeUx({ sidebarEnabled: true, showInstagramSidebar: false }), '/stories/alice/123/');
    assert.ok(!css.includes('[data-nista-ig-sidebar="1"]'));
    assert.doesNotMatch(css, /padding-left:\s*\d+px\s*!important/);
  });

  it('syncs legacy oledDark flag cleanly when merging theme patches', () => {
    const black = mergeSettings(DEFAULT_SETTINGS, { focus: { theme: 'royal-black' } });
    assert.equal(black.focus.theme, 'royal-black');
    assert.equal(black.focus.oledDark, true);

    const cream = mergeSettings(black, { focus: { theme: 'cream-white' } });
    assert.equal(cream.focus.theme, 'cream-white');
    assert.equal(cream.focus.oledDark, false);

    const coralLight = mergeSettings(cream, { focus: { theme: 'coral-light' } });
    assert.equal(coralLight.focus.theme, 'coral-light');
    assert.equal(coralLight.focus.oledDark, false);

    const coralDark = mergeSettings(coralLight, { focus: { theme: 'coral-dark' } });
    assert.equal(coralDark.focus.theme, 'coral-dark');
    assert.equal(coralDark.focus.oledDark, false);
  });

  it('preserves white SVG contrast inside dark active hover circles and Story Eye fallback under cream-white theme', () => {
    const creamCss = buildPageStylesCss(makeFocus({ theme: 'cream-white' }), makeUx(), '/reels/');
    assert.match(
      creamCss,
      /body svg:not\(\[fill="#ff3040"\]\):not\(\[fill="rgb\(255, 48, 64\)"\]\):not\(\.nista-hover-circle-btn\[data-active="1"\] svg\):not\(\.nista-story-eye-fallback svg\)\s*\{\s*color:\s*#141414\s*!important;/,
    );
    assert.match(
      creamCss,
      /\.nista-hover-circle-btn\[data-active="1"\] svg,\s*\.nista-story-eye-fallback svg\s*\{\s*color:\s*#ffffff\s*!important;/,
    );
  });
});

describe('R5 Regression — Ghost Mode strictLockMode never blocks DM sends or Story likes', () => {
  it('allows DM sends and Story likes under strictLockMode while blocking seen/typing/telemetry', () => {
    const strict = makeGhost({ strictLockMode: true });

    const sendRes = isOutgoingDmSendHttp(
      'https://www.instagram.com/api/v1/direct_v2/threads/broadcast/text/',
      'thread_id=12345678',
    );
    assert.equal(sendRes.isSend, true);
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/v1/direct_v2/threads/broadcast/text/',
        'POST',
        'thread_id=12345678',
        strict,
      ),
      null,
    );

    const likeRes = isOutgoingStoryLikeHttp(
      'https://www.instagram.com/api/v1/story_interactions/send_story_like/',
      'media_id=987654321',
    );
    assert.equal(likeRes.isLike, true);
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/v1/story_interactions/send_story_like/',
        'POST',
        'media_id=987654321',
        strict,
      ),
      null,
    );

    const wsSend = classifyOutgoingWsPayload(
      '{"action":"send_message","thread_id":"12345678","mutation_token":"tok"}',
      strict,
    );
    assert.equal(wsSend.block, null);
    assert.equal(wsSend.isSend, true);

    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/graphql/query/',
        'POST',
        'fb_api_req_friendly_name=PolarisDirectInboxQuery_defer_0',
        strict,
      ),
      null,
    );
  });

  it('allows /api/v1/media/seen/ when hideStorySeen is OFF even if pauseReelsWatchHistory is ON', () => {
    const ghost = makeGhost({ hideStorySeen: false, pauseReelsWatchHistory: true });
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/v1/media/seen/?reel=1',
        'POST',
        '',
        ghost,
      ),
      null,
    );
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/v1/clips/write_seen_state/',
        'POST',
        '',
        ghost,
      )?.category,
      'reels_watch',
    );
  });
});
