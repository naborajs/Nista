export interface BackgroundPauseDecisionInput {
  enabled: boolean;
  pathname: string;
  isVideo: boolean;
  isConnected: boolean;
  isPaused: boolean;
  isEnded: boolean;
  readyState: number;
  allowPauseAttr: boolean;
  isPageUnloading: boolean;
  isTabHidden: boolean;
  msSinceWindowBlur: number | null;
  msSinceUserGesture: number | null;
  blurGraceMs?: number;
}

const DEFAULT_BLUR_GRACE_MS = 800;
const USER_GESTURE_GRACE_MS = 250;

/**
 * Routes where background video playback is allowed.
 * Explicitly excludes /stories/, /direct/, and /accounts/ so DM sync and Stories stay native.
 */
export function isBackgroundPlayEligibleRoute(pathname: string): boolean {
  const path = (pathname || '/').trim() || '/';
  if (/^\/(?:stories|direct|accounts)(?:\/|$)/i.test(path)) return false;
  return true;
}

/**
 * Decide whether an outgoing HTMLMediaElement.pause() call should be suppressed
 * to keep Reels & videos playing when the user switches tabs or desktop windows.
 */
export function shouldBlockBackgroundPause(input: BackgroundPauseDecisionInput): boolean {
  if (!input.enabled) return false;
  if (!input.isVideo) return false;
  if (!input.isConnected) return false;
  if (input.isPaused) return false;
  if (input.isEnded) return false;
  if (input.readyState === 0) return false;
  if (input.allowPauseAttr) return false;
  if (input.isPageUnloading) return false;
  if (!isBackgroundPlayEligibleRoute(input.pathname)) return false;

  if (input.isTabHidden) {
    return true;
  }

  const blurGrace = input.blurGraceMs ?? DEFAULT_BLUR_GRACE_MS;
  const inBlurGrace =
    input.msSinceWindowBlur !== null &&
    input.msSinceWindowBlur >= 0 &&
    input.msSinceWindowBlur <= blurGrace;
  const hasRecentUserGesture =
    input.msSinceUserGesture !== null &&
    input.msSinceUserGesture >= 0 &&
    input.msSinceUserGesture <= USER_GESTURE_GRACE_MS;

  if (inBlurGrace && !hasRecentUserGesture) {
    return true;
  }

  return false;
}
