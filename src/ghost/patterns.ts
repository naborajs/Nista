import type { GhostCategory, GhostSettings } from '../shared/types';

export interface ClassificationResult {
  category: GhostCategory;
  detail: string;
  threadId?: string;
}

// REST / HTTP URL matchers for known Instagram Web privacy/telemetry endpoints.
// Note: DM seen is also handled at runtime so "Auto-mark read on reply" can selectively allow it.
export const STORY_SEEN_URL_RE =
  /\/api\/v1\/(?:stories\/reel\/seen|media\/seen|stories\/.*\/seen)/i;

export const DM_SEEN_URL_RE =
  /\/api\/v1\/direct_v2\/threads\/([^/]+)\/(?:items\/[^/]+\/)?seen/i;

export const DM_SEND_URL_RE =
  /\/api\/v1\/direct_v2\/threads\/broadcast\/|\/api\/v1\/direct_v2\/threads\/([^/]+)\/broadcast/i;

export const TYPING_URL_RE =
  /\/api\/v1\/direct_v2\/threads\/(?:([^/]+)\/)?indicate_activity|\/direct_v2\/.*typing/i;

export const REELS_WATCH_URL_RE =
  /\/api\/v1\/(?:clips\/write_seen_state|media\/[^/]+\/seen|media\/seen)|\/logging_client_events|\/ajax\/bz|\/api\/v1\/ads\/track|\/qp\/batch_fetch|\/api\/v1\/clips\/.*log|falco/i;

export const LIVE_HEARTBEAT_URL_RE =
  /\/api\/v1\/live\/[^/]+\/(?:heartbeat_and_get_viewer_count|get_viewer_list|join|seen|ping)/i;

// GraphQL friendly names / body markers
const STORY_SEEN_GQL_RE =
  /(?:PolarisStories.*Seen|Story.*Seen|Reel.*Seen|view_seen_at|stories_reel_seen|usePolarisStoriesV3SeenMutation)/i;

const DM_SEEN_GQL_RE =
  /(?:Direct.*(?:MarkSeen|Seen|ReadReceipt)|mark_thread_seen|mark_seen|send_read_receipt|last_read_watermark_ts|igd_read_receipt)/i;

const DM_SEND_GQL_RE =
  /(?:Direct.*Send(?:Message|Text|Media)|send_text_message|send_message|LSThreadSendMessage)/i;

const TYPING_GQL_RE =
  /(?:TypingIndicator|SendTyping|indicate_activity|is_typing|activity_indicator|typing_state|update_typing)/i;

const REELS_WATCH_GQL_RE =
  /(?:Clips.*Seen|Reels.*Seen|write_seen_state|playback_event|video_watch_time|log_impression|falco_log|ig_organic_video_view|media_impression|usePolarisClipsSeenMutation)/i;

const LIVE_GQL_RE =
  /(?:Live.*(?:Heartbeat|Join|Seen|ViewerCount)|live_heartbeat|live_viewer_join)/i;

const STRICT_MUTATION_RE =
  /(?:seen|read.?receipt|mark.?read|typing|activity.?indicator|heartbeat|impression|watch.?time|playback.?event)/i;

// WebSocket / MQTT payload markers (Instagram Lightspeed / MQTT over WS)
const WS_DM_SEEN_RE =
  /"(?:mark_seen|mark_thread_seen|send_read_receipt|last_read_watermark_ts|read_watermark_ts|mark_read|thread_seen|item_seen|dm_seen)"|"action"\s*:\s*"mark_seen"|"op"\s*:\s*"mark_seen"|read_receipt|markThreadRead|sendReadReceipt/i;

const WS_TYPING_RE =
  /"(?:indicate_activity|is_typing|typing_status|typing_state|activity_indicator|sender_typing)"|"task"\s*:\s*"typing"|typing_indicator|indicateActivity/i;

const WS_DM_SEND_RE =
  /"(?:send_message|send_text|broadcast_text|reply_text|igd_send_message)"|"item_type"\s*:\s*"text".*"mutation_token"/i;

const WS_STORY_SEEN_RE = /"(?:reel_seen|story_seen|view_seen_at)"/i;

const WS_UNSEND_RE =
  /"(?:unsend|delete_item|item_removed|remove_item)"|"op"\s*:\s*"remove"|"action"\s*:\s*"(?:remove|delete|unsend)"/i;

const WS_POSSIBLE_MUTATION_RE = /"(?:tasks|mutations|payload|mutation_token|queue_name)"/i;

export const STORY_LIKE_URL_RE =
  /\/api\/v1\/(?:stories\/reel\/like|story_interactions\/send_story_like|media\/[^/]+\/like)/i;

const STORY_LIKE_GQL_RE =
  /(?:usePolarisStories.*Like|Story.*Like|send_story_like|stories_like)/i;

export function isOutgoingStoryLikeHttp(
  url: string,
  bodyText: string,
): { isLike: boolean; mediaId?: string } {
  const friendly = extractGqlFriendlyName(bodyText);
  const mediaMatch =
    url.match(/\/media\/([0-9]+)\/like/) ||
    bodyText.match(/"media_id"\s*:\s*"?([0-9]{6,})"?/) ||
    bodyText.match(/media_id=([0-9]{6,})/);
  if (STORY_LIKE_URL_RE.test(url)) {
    // Exclude normal feed post likes when body doesn't indicate story
    if (/\/media\/[^/]+\/like/i.test(url) && !/story|reel/i.test(bodyText) && !/stories/i.test(location.pathname)) {
      return { isLike: false };
    }
    return { isLike: true, mediaId: mediaMatch?.[1] };
  }
  if (friendly && STORY_LIKE_GQL_RE.test(friendly)) {
    return { isLike: true, mediaId: mediaMatch?.[1] };
  }
  return { isLike: false };
}

export function extractThreadIdFromText(text: string): string | undefined {
  const m =
    text.match(/"thread_id"\s*:\s*"?(\d{6,})"?/) ||
    text.match(/thread_id=(\d{6,})/) ||
    text.match(/\/threads\/(\d{6,})/);
  return m?.[1];
}

export function extractGqlFriendlyName(bodyText: string): string | undefined {
  const m =
    bodyText.match(/fb_api_req_friendly_name=([^&]+)/) ||
    bodyText.match(/"fb_api_req_friendly_name"\s*:\s*"([^"]+)"/) ||
    bodyText.match(/"operationName"\s*:\s*"([^"]+)"/);
  if (!m?.[1]) return undefined;
  try {
    return decodeURIComponent(m[1]).replace(/\+/g, ' ');
  } catch {
    return m[1];
  }
}

export function classifyOutgoingHttp(
  url: string,
  method: string,
  bodyText: string,
  settings: GhostSettings,
): ClassificationResult | null {
  if (!settings.enabled) return null;
  const upperMethod = method.toUpperCase();
  const isMutation = upperMethod === 'POST' || upperMethod === 'PUT' || upperMethod === 'PATCH';
  const threadId = extractThreadIdFromText(url) || extractThreadIdFromText(bodyText);
  const friendly = extractGqlFriendlyName(bodyText);
  const probe = `${friendly ?? ''} ${bodyText.slice(0, 4000)}`;

  // 1. Story Seen
  if (settings.hideStorySeen) {
    if (STORY_SEEN_URL_RE.test(url)) {
      return { category: 'story_seen', detail: `Blocked REST ${safePath(url)}` };
    }
    if (isMutation && /\/graphql/i.test(url) && STORY_SEEN_GQL_RE.test(probe)) {
      return {
        category: 'story_seen',
        detail: `Blocked GraphQL ${friendly || 'story_seen'}`,
      };
    }
  }

  // 2. Typing Indicator
  if (settings.hideTypingStatus) {
    if (TYPING_URL_RE.test(url)) {
      return {
        category: 'typing',
        detail: `Blocked typing REST ${safePath(url)}`,
        threadId,
      };
    }
    if (isMutation && TYPING_GQL_RE.test(probe)) {
      return {
        category: 'typing',
        detail: `Blocked typing ${friendly || safePath(url)}`,
        threadId,
      };
    }
  }

  // 3. DM Read Receipts
  if (settings.hideDmSeen) {
    if (DM_SEEN_URL_RE.test(url)) {
      return {
        category: 'dm_seen',
        detail: `Blocked DM seen ${safePath(url)}`,
        threadId,
      };
    }
    if (isMutation && DM_SEEN_GQL_RE.test(probe) && !DM_SEND_GQL_RE.test(probe)) {
      return {
        category: 'dm_seen',
        detail: `Blocked DM seen ${friendly || safePath(url)}`,
        threadId,
      };
    }
  }

  // 4. Live Stream Heartbeat / Join / Viewer Seen
  if (settings.anonymousLive) {
    if (LIVE_HEARTBEAT_URL_RE.test(url)) {
      return {
        category: 'live_heartbeat',
        detail: `Blocked Live heartbeat ${safePath(url)}`,
      };
    }
    if (isMutation && LIVE_GQL_RE.test(probe)) {
      return {
        category: 'live_heartbeat',
        detail: `Blocked Live ${friendly || safePath(url)}`,
      };
    }
  }

  // 5. Reels Watch History / Telemetry
  if (settings.pauseReelsWatchHistory) {
    if (REELS_WATCH_URL_RE.test(url)) {
      return {
        category: 'reels_watch',
        detail: `Blocked telemetry ${safePath(url)}`,
      };
    }
    if (isMutation && REELS_WATCH_GQL_RE.test(probe)) {
      return {
        category: 'reels_watch',
        detail: `Blocked watch telemetry ${friendly || safePath(url)}`,
      };
    }
  }

  // 6. Strict Lock Mode fail-closed guard (never blocks actual DM send)
  if (
    settings.strictLockMode &&
    isMutation &&
    !DM_SEND_URL_RE.test(url) &&
    !DM_SEND_GQL_RE.test(probe) &&
    friendly &&
    STRICT_MUTATION_RE.test(friendly)
  ) {
    return {
      category: 'strict_guard',
      detail: `Strict guard blocked ${friendly}`,
      threadId,
    };
  }

  return null;
}

export function isOutgoingDmSendHttp(url: string, bodyText: string): { isSend: boolean; threadId?: string } {
  const threadId = extractThreadIdFromText(url) || extractThreadIdFromText(bodyText);
  if (DM_SEND_URL_RE.test(url)) {
    return { isSend: true, threadId };
  }
  const friendly = extractGqlFriendlyName(bodyText);
  if (friendly && DM_SEND_GQL_RE.test(friendly)) {
    return { isSend: true, threadId };
  }
  return { isSend: false };
}

export function classifyOutgoingWsPayload(
  text: string,
  settings: GhostSettings,
): {
  block: ClassificationResult | null;
  isSend: boolean;
  threadId?: string;
  possibleUnknownMutation: boolean;
} {
  const threadId = extractThreadIdFromText(text);
  const isSend = WS_DM_SEND_RE.test(text);

  if (!settings.enabled) {
    return { block: null, isSend, threadId, possibleUnknownMutation: false };
  }

  if (settings.hideTypingStatus && WS_TYPING_RE.test(text)) {
    return {
      block: { category: 'typing', detail: 'Blocked WebSocket typing frame', threadId },
      isSend: false,
      threadId,
      possibleUnknownMutation: false,
    };
  }

  if (settings.hideDmSeen && WS_DM_SEEN_RE.test(text) && !isSend) {
    return {
      block: { category: 'dm_seen', detail: 'Blocked WebSocket read receipt', threadId },
      isSend: false,
      threadId,
      possibleUnknownMutation: false,
    };
  }

  if (settings.hideStorySeen && WS_STORY_SEEN_RE.test(text)) {
    return {
      block: { category: 'story_seen', detail: 'Blocked WebSocket story seen frame' },
      isSend: false,
      threadId,
      possibleUnknownMutation: false,
    };
  }

  // Flag suspicious unknown mutation frames when DM Ghost is active so Diagnostics warns user
  const possibleUnknownMutation =
    settings.hideDmSeen &&
    !isSend &&
    WS_POSSIBLE_MUTATION_RE.test(text) &&
    /(?:read|seen|receipt|watermark|typing)/i.test(text);

  return { block: null, isSend, threadId, possibleUnknownMutation };
}

export function looksLikeUnsendPayload(text: string): boolean {
  return WS_UNSEND_RE.test(text);
}

export function safePath(url: string): string {
  try {
    const u = new URL(url, location.origin);
    return u.pathname.slice(0, 64);
  } catch {
    return url.slice(0, 48);
  }
}
