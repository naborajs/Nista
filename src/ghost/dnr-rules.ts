import type { GhostSettings } from '../shared/types';

// Managed via declarativeNetRequest.updateSessionRules so toggling OFF restores normal IG traffic instantly.
// DM read receipts are handled in MAIN world so "Auto-mark read on reply" can allow one-shot thread receipts.
const RULE_ID_STORY_SEEN = 1001;
const RULE_ID_REELS_WATCH = 1002;
const RULE_ID_REELS_LOGGING = 1003;
const RULE_ID_LIVE_HEARTBEAT = 1004;
const RULE_ID_FALCO = 1005;

export const ALL_MANAGED_RULE_IDS = [
  RULE_ID_STORY_SEEN,
  RULE_ID_REELS_WATCH,
  RULE_ID_REELS_LOGGING,
  RULE_ID_LIVE_HEARTBEAT,
  RULE_ID_FALCO,
];

export async function syncDnrRules(
  ghost: GhostSettings,
  options?: { allowStorySeenTemporarily?: boolean },
): Promise<boolean> {
  if (!chrome.declarativeNetRequest?.updateSessionRules) return false;

  const addRules: chrome.declarativeNetRequest.Rule[] = [];

  if (ghost.enabled && ghost.hideStorySeen && !options?.allowStorySeenTemporarily) {
    addRules.push({
      id: RULE_ID_STORY_SEEN,
      priority: 1,
      action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: {
        regexFilter: '^https://(www\\.)?instagram\\.com/api/v1/(stories/reel/seen|media/seen)',
        initiatorDomains: ['www.instagram.com', 'instagram.com'],
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    });
  }

  if (ghost.enabled && ghost.pauseReelsWatchHistory) {
    addRules.push({
      id: RULE_ID_REELS_WATCH,
      priority: 1,
      action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: {
        urlFilter: '||instagram.com/api/v1/clips/write_seen_state',
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.PING,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    });
    addRules.push({
      id: RULE_ID_REELS_LOGGING,
      priority: 1,
      action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: {
        urlFilter: '||instagram.com/logging_client_events',
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.PING,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    });
    addRules.push({
      id: RULE_ID_FALCO,
      priority: 1,
      action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: {
        urlFilter: '||instagram.com/api/v1/ads/track',
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.PING,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    });
  }

  if (ghost.enabled && ghost.anonymousLive) {
    addRules.push({
      id: RULE_ID_LIVE_HEARTBEAT,
      priority: 1,
      action: { type: chrome.declarativeNetRequest.RuleActionType.BLOCK },
      condition: {
        regexFilter: '^https://(www\\.)?instagram\\.com/api/v1/live/[^/]+/(heartbeat_and_get_viewer_count|join)',
        initiatorDomains: ['www.instagram.com', 'instagram.com'],
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    });
  }

  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: ALL_MANAGED_RULE_IDS,
    addRules,
  });

  return addRules.length > 0;
}
