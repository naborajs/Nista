import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isBackgroundPlayEligibleRoute,
  shouldBlockBackgroundPause,
  type BackgroundPauseDecisionInput,
} from '../src/shared/background-play.ts';
import { DEFAULT_SETTINGS } from '../src/shared/constants.ts';

function baseInput(overrides: Partial<BackgroundPauseDecisionInput> = {}): BackgroundPauseDecisionInput {
  return {
    enabled: true,
    pathname: '/reels/CxYz123/',
    isVideo: true,
    isConnected: true,
    isPaused: false,
    isEnded: false,
    readyState: 4,
    allowPauseAttr: false,
    isPageUnloading: false,
    isTabHidden: true,
    msSinceWindowBlur: null,
    msSinceUserGesture: null,
    ...overrides,
  };
}

describe('background reel playback helpers (shared/background-play.ts)', () => {
  it('defaults backgroundReelPlay to true in DEFAULT_SETTINGS', () => {
    assert.equal(DEFAULT_SETTINGS.ux.backgroundReelPlay, true);
  });

  it('allows eligible reel/feed/profile routes and excludes stories, DMs, and accounts', () => {
    assert.equal(isBackgroundPlayEligibleRoute('/'), true);
    assert.equal(isBackgroundPlayEligibleRoute('/reels/'), true);
    assert.equal(isBackgroundPlayEligibleRoute('/reels/ABC123/'), true);
    assert.equal(isBackgroundPlayEligibleRoute('/reel/ABC123/'), true);
    assert.equal(isBackgroundPlayEligibleRoute('/p/ABC123/'), true);
    assert.equal(isBackgroundPlayEligibleRoute('/naborajs/'), true);

    assert.equal(isBackgroundPlayEligibleRoute('/stories/naborajs/12345/'), false);
    assert.equal(isBackgroundPlayEligibleRoute('/direct/inbox/'), false);
    assert.equal(isBackgroundPlayEligibleRoute('/direct/t/999/'), false);
    assert.equal(isBackgroundPlayEligibleRoute('/accounts/login/'), false);
  });

  it('blocks automatic pause when tab is hidden on a playing reel or home video', () => {
    assert.equal(shouldBlockBackgroundPause(baseInput()), true);
    assert.equal(shouldBlockBackgroundPause(baseInput({ pathname: '/' })), true);
    assert.equal(shouldBlockBackgroundPause(baseInput({ pathname: '/reel/XYZ/' })), true);
  });

  it('blocks automatic pause during short window.blur grace window without recent user click', () => {
    assert.equal(
      shouldBlockBackgroundPause(
        baseInput({
          isTabHidden: false,
          msSinceWindowBlur: 150,
          msSinceUserGesture: 2000,
        }),
      ),
      true,
    );
    assert.equal(
      shouldBlockBackgroundPause(
        baseInput({
          isTabHidden: false,
          msSinceWindowBlur: 150,
          msSinceUserGesture: 80,
        }),
      ),
      false,
    );
    assert.equal(
      shouldBlockBackgroundPause(
        baseInput({
          isTabHidden: false,
          msSinceWindowBlur: 1500,
          msSinceUserGesture: 5000,
        }),
      ),
      false,
    );
  });

  it('allows normal user pause, disabled setting, unload, ended, detached, audio, and excluded routes', () => {
    assert.equal(shouldBlockBackgroundPause(baseInput({ isTabHidden: false })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ enabled: false })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ isVideo: false })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ isConnected: false })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ isPaused: true })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ isEnded: true })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ readyState: 0 })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ allowPauseAttr: true })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ isPageUnloading: true })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ pathname: '/stories/user/1/' })), false);
    assert.equal(shouldBlockBackgroundPause(baseInput({ pathname: '/direct/t/1/' })), false);
  });
});
