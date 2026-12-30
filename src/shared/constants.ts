import type { GhostStats, NistaSettings } from './types';

export const SETTINGS_STORAGE_KEY = 'nista_settings_v1';
export const PROFILES_STORAGE_KEY = 'nista_profiles_v1';
export const STATS_STORAGE_KEY = 'nista_ghost_stats_v1';

export const EVENT_MAIN_TO_ISO = '__nista_m2i_v1__';
export const EVENT_ISO_TO_MAIN = '__nista_i2m_v1__';

export const DEFAULT_DOWNLOAD_CATEGORIES = [
  'Research',
  'Reference',
  'Repost Idea',
  'Personal',
];

export const PROFILE_COLORS = [
  '#f4f4f5',
  '#a1a1aa',
  '#71717a',
  '#e4e4e7',
  '#d4d4d8',
  '#52525b',
];

export const DEFAULT_SETTINGS: NistaSettings = {
  ghost: {
    enabled: true,
    hideStorySeen: true,
    autoViewOnStoryLike: true,
    hideDmSeen: true,
    autoMarkReadOnReply: true,
    hideTypingStatus: true,
    pauseReelsWatchHistory: true,
    anonymousLive: true,
    disableScreenshotDetection: true,
    strictLockMode: false,
    allowedThreadIds: [],
  },
  loopGuard: {
    enabled: true,
    reelThreshold: 5,
    showBrowserNotification: false,
    snoozeMinutes: 5,
  },
  focus: {
    hideReels: false,
    hideExplore: false,
    hideSuggested: false,
    hideHomeFeed: false,
    oledDark: false,
    theme: 'royal-dark',
    panicBlur: false,
    panicBlurChats: true,
    blurDensity: 10,
    autoBlurOnScreenShare: true,
    autoBlurOnScreenshot: true,
    autoBlurOnIdleLock: true,
  },
  downloads: {
    defaultCategory: 'Research',
    categories: DEFAULT_DOWNLOAD_CATEGORIES,
    bundleCarouselAsZip: true,
    promptCategoryOnClick: false,
    preferPhotoForMusicStories: false,
    autoSaveStories: true,
    autoSaveStoryUsers: [],
    autoSaveStoryUsersByAccount: {},
    autoSaveLastChecked: {},
  },
  vault: {
    enabled: true,
    cacheMediaLocally: true,
    maxMediaCacheMb: 250,
    keepStoryGhostHistory: true,
    trackOwnStoryViewers: true,
    showInlineViewerTimes: true,
    trackLikeChanges: true,
  },
  ux: {
    sidebarCollapsed: true,
    sidebarEnabled: true,
    sidebarWidth: 228,
    modalHeightVh: 82,
    exactDatesEnabled: true,
    exactDateInline: true,
    exactDate24h: false,
    timeZone: 'auto',
    copyToolsEnabled: true,
    profileZoomEnabled: true,
    rememberReelsVolume: true,
    lastReelsVolume: 0.35,
    reelsPlaybackRate: 1,
    showInstagramSidebar: false,
    videoControlsEnabled: true,
    loopStories: true,
    backgroundReelPlay: true,
  },
};

export function createEmptyGhostStats(): GhostStats {
  return {
    blockedTotal: 0,
    byCategory: {
      story_seen: 0,
      dm_seen: 0,
      typing: 0,
      reels_watch: 0,
      live_heartbeat: 0,
      screenshot: 0,
      strict_guard: 0,
    },
    recentEvents: [],
    health: {
      fetch: false,
      xhr: false,
      sendBeacon: false,
      websocket: false,
      visibilityShield: false,
      dnrActive: false,
      unknownWsWarnings: 0,
      lastUpdated: Date.now(),
    },
  };
}

export function mergeSettings(
  base: NistaSettings,
  patch: Partial<{ [K in keyof NistaSettings]: Partial<NistaSettings[K]> }> | undefined,
): NistaSettings {
  if (!patch) return structuredClone(base);
  const nextFocus = { ...base.focus, ...(patch.focus ?? {}) };
  // Keep legacy oledDark aligned with theme
  if (patch.focus?.theme) {
    nextFocus.oledDark = patch.focus.theme === 'royal-black';
  } else if (typeof patch.focus?.oledDark === 'boolean') {
    nextFocus.theme = patch.focus.oledDark ? 'royal-black' : 'royal-dark';
  }
  return {
    ghost: { ...base.ghost, ...(patch.ghost ?? {}) },
    loopGuard: { ...base.loopGuard, ...(patch.loopGuard ?? {}) },
    focus: nextFocus,
    downloads: {
      ...base.downloads,
      ...(patch.downloads ?? {}),
      autoSaveStoryUsersByAccount: {
        ...(base.downloads.autoSaveStoryUsersByAccount ?? {}),
        ...(patch.downloads?.autoSaveStoryUsersByAccount ?? {}),
      },
    },
    vault: { ...base.vault, ...(patch.vault ?? {}) },
    ux: { ...base.ux, ...(patch.ux ?? {}) },
  };
}

export function countActiveFeatures(s: NistaSettings): {
  active: number;
  total: number;
  byFolder: Record<'ghost' | 'focus' | 'downloads' | 'vault' | 'appearance', { active: number; total: number }>;
} {
  const ghostFlags = [
    s.ghost.hideStorySeen,
    s.ghost.autoViewOnStoryLike,
    s.ghost.hideDmSeen,
    s.ghost.autoMarkReadOnReply,
    s.ghost.hideTypingStatus,
    s.ghost.pauseReelsWatchHistory,
    s.ghost.anonymousLive,
    s.ghost.disableScreenshotDetection,
    s.ghost.strictLockMode,
  ];
  const focusFlags = [
    s.loopGuard.enabled,
    s.focus.hideReels,
    s.focus.hideExplore,
    s.focus.hideSuggested,
    s.focus.hideHomeFeed,
    s.focus.panicBlur,
  ];
  const dlFlags = [
    s.downloads.preferPhotoForMusicStories,
    s.downloads.bundleCarouselAsZip,
    s.downloads.promptCategoryOnClick,
    s.downloads.autoSaveStories,
  ];
  const vaultFlags = [
    s.vault.enabled,
    s.vault.keepStoryGhostHistory,
    s.vault.trackOwnStoryViewers,
    s.vault.showInlineViewerTimes,
    s.vault.trackLikeChanges,
    s.vault.cacheMediaLocally,
  ];
  const appFlags = [
    s.ux.exactDatesEnabled,
    s.ux.exactDateInline,
    s.ux.copyToolsEnabled,
    s.ux.profileZoomEnabled,
    s.ux.rememberReelsVolume,
    s.ux.videoControlsEnabled,
    s.ux.loopStories,
  ];
  const cnt = (arr: boolean[]) => ({ active: arr.filter(Boolean).length, total: arr.length });
  const ghostActive = s.ghost.enabled ? cnt(ghostFlags) : { active: 0, total: ghostFlags.length };
  const byFolder = {
    ghost: ghostActive,
    focus: cnt(focusFlags),
    downloads: cnt(dlFlags),
    vault: cnt(vaultFlags),
    appearance: cnt(appFlags),
  };
  const active =
    byFolder.ghost.active +
    byFolder.focus.active +
    byFolder.downloads.active +
    byFolder.vault.active +
    byFolder.appearance.active;
  const total =
    byFolder.ghost.total +
    byFolder.focus.total +
    byFolder.downloads.total +
    byFolder.vault.total +
    byFolder.appearance.total;
  return { active, total, byFolder };
}
