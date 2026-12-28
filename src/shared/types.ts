export type NistaTheme = 'royal-dark' | 'royal-black' | 'cream-white' | 'coral-light' | 'coral-dark';

export type GhostCategory =
  | 'story_seen'
  | 'dm_seen'
  | 'typing'
  | 'reels_watch'
  | 'live_heartbeat'
  | 'screenshot'
  | 'strict_guard';

export interface GhostSettings {
  enabled: boolean;
  hideStorySeen: boolean;
  autoViewOnStoryLike: boolean;
  hideDmSeen: boolean;
  autoMarkReadOnReply: boolean;
  hideTypingStatus: boolean;
  pauseReelsWatchHistory: boolean;
  anonymousLive: boolean;
  disableScreenshotDetection: boolean;
  strictLockMode: boolean;
  allowedThreadIds: string[];
}

export interface LoopGuardSettings {
  enabled: boolean;
  reelThreshold: number;
  showBrowserNotification: boolean;
  snoozeMinutes: number;
}

export interface FocusSettings {
  hideReels: boolean;
  hideExplore: boolean;
  hideSuggested: boolean;
  hideHomeFeed: boolean;
  oledDark: boolean;
  theme: NistaTheme;
  panicBlur: boolean;
  panicBlurChats: boolean;
  blurDensity: number;
  autoBlurOnScreenshot: boolean;
  autoBlurOnIdleLock: boolean;
}

export interface DownloadSettings {
  defaultCategory: string;
  categories: string[];
  bundleCarouselAsZip: boolean;
  promptCategoryOnClick: boolean;
  preferPhotoForMusicStories: boolean;
  autoSaveStories: boolean;
  autoSaveStoryUsers: string[];
  autoSaveLastChecked: Record<string, number>;
}

export interface VaultSettings {
  enabled: boolean;
  cacheMediaLocally: boolean;
  maxMediaCacheMb: number;
  keepStoryGhostHistory: boolean;
  trackOwnStoryViewers: boolean;
  showInlineViewerTimes: boolean;
  trackLikeChanges: boolean;
}

export interface UxSettings {
  sidebarCollapsed: boolean;
  sidebarEnabled: boolean;
  sidebarWidth: number;
  modalHeightVh: number;
  exactDatesEnabled: boolean;
  exactDateInline: boolean;
  exactDate24h: boolean;
  timeZone: string;
  copyToolsEnabled: boolean;
  profileZoomEnabled: boolean;
  rememberReelsVolume: boolean;
  lastReelsVolume: number;
  reelsPlaybackRate: number;
  showInstagramSidebar: boolean;
  videoControlsEnabled: boolean;
  loopStories: boolean;
}

export interface NistaSettings {
  ghost: GhostSettings;
  loopGuard: LoopGuardSettings;
  focus: FocusSettings;
  downloads: DownloadSettings;
  vault: VaultSettings;
  ux: UxSettings;
}

export interface GhostEventLog {
  id: string;
  at: number;
  category: GhostCategory;
  layer: 'fetch' | 'xhr' | 'sendBeacon' | 'websocket' | 'dnr' | 'dom';
  action: 'blocked' | 'allowed_reply' | 'allowed_manual' | 'allowed_like' | 'warning';
  detail: string;
  threadId?: string;
}

export interface HookHealth {
  fetch: boolean;
  xhr: boolean;
  sendBeacon: boolean;
  websocket: boolean;
  visibilityShield: boolean;
  dnrActive: boolean;
  unknownWsWarnings: number;
  lastUpdated: number;
}

export interface GhostStats {
  blockedTotal: number;
  byCategory: Record<GhostCategory, number>;
  recentEvents: GhostEventLog[];
  health: HookHealth;
}

export interface VaultMessage {
  messageId: string;
  threadId: string;
  senderId: string;
  senderUsername?: string;
  timestamp: number;
  type: 'text' | 'image' | 'video' | 'voice' | 'reel_share' | 'story_reply' | 'link' | 'unknown';
  text?: string;
  mediaUrl?: string;
  mediaMime?: string;
  mediaBlobKey?: string;
  deletedAt?: number;
  source: 'api' | 'websocket';
  ownerUserId?: string;
}

export interface StoryHistoryEntry {
  id: string;
  username: string;
  userId?: string;
  mediaType: 'image' | 'video' | 'music_photo';
  thumbnailUrl?: string;
  viewedAt: number;
  takenAt?: number;
  storyUrl?: string;
  ownerUserId?: string;
}

export interface StoryViewerRecord {
  key: string; // `${storyId}_${viewerId}`
  storyId: string;
  viewerId: string;
  username: string;
  fullName?: string;
  avatarUrl?: string;
  liked: boolean;
  likedExplicit?: boolean;
  likedAt?: number;
  unlikedAt?: number;
  firstDetectedAt: number;
  lastDetectedAt: number;
  viewOrder?: number;
  ownerUserId?: string;
}

export interface MediaVariant {
  id: string;
  kind: 'image' | 'video' | 'audio';
  url: string;
  width?: number;
  height?: number;
  mime?: string;
  isMusicPhotoVideo?: boolean;
}

export interface MediaMeta {
  key: string;
  username?: string;
  userId?: string;
  takenAt?: number;
  caption?: string;
  isStory?: boolean;
  isReel?: boolean;
  isCarousel?: boolean;
  hasAudio?: boolean;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  hdProfilePicUrl?: string;
  carouselItems: MediaVariant[];
  updatedAt: number;
}

export interface DownloadLogEntry {
  id: string;
  filename: string;
  category: string;
  reason?: string;
  mediaType: 'image' | 'video' | 'audio' | 'zip';
  sourceUrl?: string;
  username?: string;
  fileSize?: number;
  ownerUserId?: string;
  at: number;
}

export interface AutoSavedStoryRecord {
  storyId: string;
  username: string;
  mediaType: 'image' | 'video';
  savedAt: number;
}

export interface ScheduledStoryRecord {
  id: string;
  dataUrl: string;
  caption?: string;
  overlayText?: string;
  linkUrl?: string;
  linkLabel?: string;
  closeFriendsOnly?: boolean;
  scheduledAt: number;
  createdAt: number;
  status: 'pending' | 'publishing' | 'published' | 'failed';
  error?: string;
  mediaId?: string;
  fileName?: string;
}

export interface ScheduledDmRecord {
  id: string;
  threadId: string;
  recipientName?: string;
  text: string;
  scheduledAt: number;
  createdAt: number;
  status: 'pending' | 'sending' | 'sent' | 'failed';
  error?: string;
  ownerUserId?: string;
}

export interface PinnedItem {
  key: string; // shortcode or storyId
  kind: 'post' | 'reel' | 'story';
  username: string;
  postUrl: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  caption?: string;
  pinnedAt: number;
  ownerUserId?: string;
}

export interface QuickReplyTemplate {
  id: string;
  label: string;
  text: string;
  updatedAt: number;
}

export interface ContactNote {
  username: string;
  tag: string;
  note: string;
  updatedAt: number;
}

export interface SavedProfileMeta {
  id: string;
  username: string;
  fullName?: string;
  avatarUrl?: string;
  label: string;
  color: string;
  savedAt: number;
  lastUsedAt: number;
}

export interface EncryptedCookiePayload {
  iv: string;
  data: string;
}

export interface StoredProfileRecord {
  meta: SavedProfileMeta;
  cookiesEnc: EncryptedCookiePayload;
}

export interface ProfileSummary {
  meta: SavedProfileMeta;
  isActive: boolean;
}

export interface DownloadRequest {
  url: string;
  filename: string;
  category?: string;
  reason?: string;
  mediaType: 'image' | 'video' | 'audio' | 'zip';
  username?: string;
  isDataUrl?: boolean;
}

export interface BatchDownloadItem {
  url: string;
  filename: string;
  kind: 'image' | 'video' | 'audio';
  subfolder?: string;
}

export type BgMessage =
  | { type: 'NISTA_GET_SETTINGS' }
  | { type: 'NISTA_UPDATE_SETTINGS'; patch: Partial<NistaSettings> | { [K in keyof NistaSettings]?: Partial<NistaSettings[K]> } }
  | { type: 'NISTA_DOWNLOAD_SINGLE'; payload: DownloadRequest }
  | { type: 'NISTA_DOWNLOAD_BATCH'; items: BatchDownloadItem[]; category?: string; reason?: string; username?: string; asZip: boolean; zipName?: string }
  | { type: 'NISTA_FETCH_DATA_URL'; url: string }
  | { type: 'NISTA_PROFILES_LIST' }
  | { type: 'NISTA_PROFILES_SAVE_CURRENT'; label?: string; color?: string; username?: string; fullName?: string; avatarUrl?: string }
  | { type: 'NISTA_PROFILES_SWITCH'; profileId: string }
  | { type: 'NISTA_PROFILES_DELETE'; profileId: string }
  | { type: 'NISTA_PROFILES_UPDATE_META'; profileId: string; label?: string; color?: string; username?: string; avatarUrl?: string }
  | { type: 'NISTA_UPDATE_BADGE'; blockedCount: number; ghostEnabled: boolean }
  | { type: 'NISTA_OPEN_TAB'; url: string }
  | { type: 'NISTA_GET_DOWNLOAD_LOG' }
  | { type: 'NISTA_GET_DOWNLOAD_COUNT' }
  | { type: 'NISTA_CLEAR_DOWNLOAD_LOG' }
  | {
      type: 'NISTA_PROFILES_AUTO_CAPTURE';
      username?: string;
      fullName?: string;
      avatarUrl?: string;
      source?: 'api' | 'dom';
      expectedUserId?: string;
    }
  | { type: 'NISTA_PROFILES_ADD_ACCOUNT' }
  | { type: 'NISTA_PROFILES_LOGOUT' }
  | { type: 'NISTA_TEMP_ALLOW_STORY_SEEN'; durationMs: number }
  | {
      type: 'NISTA_PUBLISH_STORY_PHOTO';
      dataUrl: string;
      caption?: string;
      closeFriendsOnly?: boolean;
      linkUrl?: string;
    }
  | {
      type: 'NISTA_SCHEDULE_STORY';
      record: Omit<ScheduledStoryRecord, 'id' | 'createdAt' | 'status'>;
    }
  | { type: 'NISTA_LIST_SCHEDULED_STORIES' }
  | { type: 'NISTA_CANCEL_SCHEDULED_STORY'; id: string }
  | { type: 'NISTA_PUBLISH_SCHEDULED_NOW'; id: string }
  | {
      type: 'NISTA_SCHEDULE_DM';
      record: Omit<ScheduledDmRecord, 'id' | 'createdAt' | 'status'>;
    }
  | { type: 'NISTA_LIST_SCHEDULED_DMS'; threadId?: string }
  | { type: 'NISTA_CANCEL_SCHEDULED_DM'; id: string }
  | { type: 'NISTA_SEND_SCHEDULED_DM_NOW'; id: string };

export type MainToIsoEvent =
  | { kind: 'ghost_event'; event: GhostEventLog }
  | { kind: 'health'; health: HookHealth }
  | { kind: 'dm_messages'; messages: VaultMessage[] }
  | { kind: 'dm_deleted'; threadId: string; messageIds: string[]; at: number }
  | { kind: 'media_meta'; items: MediaMeta[] }
  | { kind: 'story_seen_attempt'; story: StoryHistoryEntry }
  | { kind: 'story_viewers'; storyId: string; viewers: Omit<StoryViewerRecord, 'key' | 'firstDetectedAt' | 'lastDetectedAt'>[] }
  | { kind: 'story_liked'; mediaId?: string; at: number }
  | { kind: 'reply_sent'; threadId?: string; at: number }
  | { kind: 'active_profile_hint'; userId?: string; username?: string; avatarUrl?: string; fullName?: string }
  | {
      kind: 'resolved_active_media';
      reqId: string;
      videoUrl?: string;
      imageUrl?: string;
      userId?: string;
      mediaId?: string;
    };

export type IsoToMainEvent =
  | { kind: 'settings_sync'; settings: GhostSettings }
  | { kind: 'allow_mark_seen'; threadId?: string; durationMs: number; reason: 'manual' | 'reply' }
  | { kind: 'allow_story_seen'; durationMs: number; reason?: 'manual' | 'like' }
  | { kind: 'request_health' }
  | { kind: 'reset_stats' }
  | { kind: 'resolve_active_media'; reqId: string; isStory: boolean; targetMediaId?: string };
