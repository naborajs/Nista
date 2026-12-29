import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildStructuredPath, formatCompactDate, formatTimestampForFile, guessExtension } from '../src/shared/format.ts';
import { countActiveFeatures, DEFAULT_SETTINGS, mergeSettings } from '../src/shared/constants.ts';
import type { NistaSettings } from '../src/shared/types.ts';

const MONTH_WORDS_RE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/i;
const FOUR_DIGIT_YEAR_RE = /\b(?:19|20)\d{2}\b/;

describe('formatCompactDate (shared/format.ts)', () => {
  it('formats localized numeric month/day + 12h time with AM/PM and no month word or year', () => {
    const pmSample = new Date(2026, 7, 27, 13, 24, 0).getTime(); // Aug 27, 2026 1:24 PM local
    const formattedPm = formatCompactDate(pmSample, false);

    assert.ok(formattedPm.includes(' · '), `Expected " · " separator in "${formattedPm}"`);
    const [datePart = '', timePart = ''] = formattedPm.split(' · ');
    assert.match(datePart, /\d{1,2}[./-]\d{1,2}/, `Expected numeric month/day in "${datePart}"`);
    assert.match(timePart, /\d{1,2}:\d{2}/, `Expected hour:minute in "${timePart}"`);
    assert.match(timePart, /\b(?:am|pm)\b/i, `Expected AM/PM in 12h format "${timePart}"`);
    assert.doesNotMatch(formattedPm, MONTH_WORDS_RE, `Did not expect month word in "${formattedPm}"`);
    assert.doesNotMatch(formattedPm, FOUR_DIGIT_YEAR_RE, `Did not expect year in "${formattedPm}"`);

    const amSample = new Date(2026, 11, 5, 8, 5, 0).getTime(); // Dec 5, 2026 8:05 AM local
    const formattedAm = formatCompactDate(amSample, false);
    assert.match(formattedAm, /\b(?:am|pm)\b/i);
    assert.doesNotMatch(formattedAm, MONTH_WORDS_RE);
    assert.doesNotMatch(formattedAm, FOUR_DIGIT_YEAR_RE);
  });

  it('formats 24-hour time without AM/PM, month word, or year', () => {
    const sample = new Date(2026, 7, 27, 13, 24, 0).getTime();
    const formatted = formatCompactDate(sample, true);

    assert.ok(formatted.includes(' · '));
    const [datePart = '', timePart = ''] = formatted.split(' · ');
    assert.match(datePart, /\d{1,2}[./-]\d{1,2}/);
    assert.match(timePart, /13:24/);
    assert.doesNotMatch(timePart, /\b(?:am|pm)\b/i);
    assert.doesNotMatch(formatted, MONTH_WORDS_RE);
    assert.doesNotMatch(formatted, FOUR_DIGIT_YEAR_RE);
  });

  it('returns empty string for invalid or non-positive timestamps', () => {
    assert.equal(formatCompactDate(0), '');
    assert.equal(formatCompactDate(-500), '');
    assert.equal(formatCompactDate(Number.NaN), '');
    assert.equal(formatCompactDate(Number.POSITIVE_INFINITY), '');
  });
});

describe('Settings defaults & migration (shared/constants.ts)', () => {
  it('sets showInstagramSidebar=false and videoControlsEnabled=true by default', () => {
    assert.equal(DEFAULT_SETTINGS.ux.showInstagramSidebar, false);
    assert.equal(DEFAULT_SETTINGS.ux.videoControlsEnabled, true);
  });

  it('preserves backward compatibility in mergeSettings when stored ux lacks new keys', () => {
    const legacyStoredUx = {
      sidebarCollapsed: true,
      sidebarEnabled: true,
      sidebarWidth: 240,
      modalHeightVh: 80,
      exactDatesEnabled: true,
      exactDateInline: true,
      exactDate24h: true,
      copyToolsEnabled: false,
      profileZoomEnabled: true,
      rememberReelsVolume: true,
      lastReelsVolume: 0.5,
      reelsPlaybackRate: 1.25,
    } as Partial<NistaSettings['ux']>;

    const merged = mergeSettings(DEFAULT_SETTINGS, { ux: legacyStoredUx });
    assert.equal(merged.ux.showInstagramSidebar, false);
    assert.equal(merged.ux.videoControlsEnabled, true);
    assert.equal(merged.ux.sidebarCollapsed, true);
    assert.equal(merged.ux.exactDate24h, true);

    const overridden = mergeSettings(DEFAULT_SETTINGS, {
      ux: { showInstagramSidebar: true, videoControlsEnabled: false },
    });
    assert.equal(overridden.ux.showInstagramSidebar, true);
    assert.equal(overridden.ux.videoControlsEnabled, false);
  });

  it('includes videoControlsEnabled in countActiveFeatures appearance totals', () => {
    const baseline = countActiveFeatures(DEFAULT_SETTINGS);
    const disabledVideo = mergeSettings(DEFAULT_SETTINGS, {
      ux: { videoControlsEnabled: false },
    });
    const after = countActiveFeatures(disabledVideo);

    assert.equal(baseline.byFolder.appearance.total, 7);
    assert.equal(after.byFolder.appearance.active, baseline.byFolder.appearance.active - 1);
    assert.equal(DEFAULT_SETTINGS.ux.loopStories, true);
    assert.equal(DEFAULT_SETTINGS.downloads.bundleCarouselAsZip, true);
  });

  it('supports coral-light and coral-dark themes cleanly in mergeSettings', () => {
    const light = mergeSettings(DEFAULT_SETTINGS, { focus: { theme: 'coral-light' } });
    const dark = mergeSettings(DEFAULT_SETTINGS, { focus: { theme: 'coral-dark' } });
    assert.equal(light.focus.theme, 'coral-light');
    assert.equal(dark.focus.theme, 'coral-dark');
    assert.equal(light.ux.showInstagramSidebar, false);
    assert.equal(dark.ux.videoControlsEnabled, true);
  });
});

describe('buildStructuredPath & formatTimestampForFile (shared/format.ts)', () => {
  it('organizes Stories, AutoSaved, Highlights, Carousels, Reels, Profiles, and Pinned under <Kind>/@<username>', () => {
    assert.equal(buildStructuredPath('Stories', '@alice'), 'Stories/@alice');
    assert.equal(buildStructuredPath('Stories', 'alice', 'AutoSaved'), 'Stories/@alice/AutoSaved');
    assert.equal(buildStructuredPath('Highlights', 'bob', 'Trip 2026'), 'Highlights/@bob/Trip 2026');
    assert.equal(buildStructuredPath('Posts', 'alice', 'Single'), 'Posts/@alice/Single');
    assert.equal(buildStructuredPath('Posts', 'alice', 'Carousels/2026-12-28_ABC'), 'Posts/@alice/Carousels/2026-12-28_ABC');
    assert.equal(buildStructuredPath('Reels', 'alice'), 'Reels/@alice');
    assert.equal(buildStructuredPath('Profiles', 'alice'), 'Profiles/@alice');
    assert.equal(buildStructuredPath('Pinned', 'alice'), 'Pinned/@alice');
  });

  it('formats filesystem-safe local timestamps without colons', () => {
    const ts = formatTimestampForFile(new Date(2026, 11, 28, 20, 34, 5).getTime());
    assert.equal(ts, '2026-12-28_20-34-05');
    assert.ok(!ts.includes(':'));
  });
});

describe('guessExtension (shared/format.ts)', () => {
  it('enforces kind-matched extensions so videos never downgrade to .jpg', () => {
    assert.equal(guessExtension('https://cdn.example/thumb.jpg', 'video'), 'mp4');
    assert.equal(guessExtension('https://cdn.example/clip.webm', 'video'), 'webm');
    assert.equal(guessExtension('https://cdn.example/clip.mp4', 'image'), 'jpg');
    assert.equal(guessExtension('https://cdn.example/photo.webp', 'image'), 'webp');
    assert.equal(guessExtension('https://cdn.example/sound.m4a', 'audio'), 'm4a');
    assert.equal(guessExtension('https://cdn.example/bundle.jpg', 'zip'), 'zip');
  });
});
