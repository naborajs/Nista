import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GhostSettings } from '../src/shared/types.ts';
import {
  classifyOutgoingHttp,
  classifyOutgoingWsPayload,
  extractGqlFriendlyName,
  extractThreadIdFromText,
  isOutgoingDmSendHttp,
  isOutgoingStoryLikeHttp,
  looksLikeUnsendPayload,
} from '../src/ghost/patterns.ts';

function makeGhostSettings(overrides: Partial<GhostSettings> = {}): GhostSettings {
  return {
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
    ...overrides,
  };
}

function withLocation<T>(pathname: string, fn: () => T): T {
  const g = globalThis as unknown as { location?: { pathname: string; origin: string } };
  const prev = g.location;
  g.location = { pathname, origin: 'https://www.instagram.com' };
  try {
    return fn();
  } finally {
    if (prev === undefined) {
      delete g.location;
    } else {
      g.location = prev;
    }
  }
}

describe('Ghost Mode HTTP classification (patterns.ts)', () => {
  it('blocks Story seen REST and GraphQL mutations when hideStorySeen is enabled', () => {
    const settings = makeGhostSettings();

    const restUrls = [
      'https://www.instagram.com/api/v1/stories/reel/seen',
      'https://www.instagram.com/api/v1/media/seen/',
      'https://www.instagram.com/api/v1/stories/12345/seen/',
    ];
    for (const url of restUrls) {
      const res = classifyOutgoingHttp(url, 'POST', '', settings);
      assert.equal(res?.category, 'story_seen', `Expected story_seen for ${url}`);
    }

    const gqlBodies = [
      'fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=%7B%7D',
      'fb_api_req_friendly_name=usePolarisStoriesV3SeenMutation&variables=%7B%7D',
      '{"operationName":"StoryViewerSeenMutation","variables":{"view_seen_at":1700000000}}',
    ];
    for (const body of gqlBodies) {
      const res = classifyOutgoingHttp('https://www.instagram.com/api/graphql', 'POST', body, settings);
      assert.equal(res?.category, 'story_seen', `Expected story_seen for GQL body ${body}`);
    }

    // Respects disabled toggle
    const offRes = classifyOutgoingHttp(
      'https://www.instagram.com/api/v1/stories/reel/seen',
      'POST',
      '',
      makeGhostSettings({ hideStorySeen: false }),
    );
    assert.equal(offRes, null);
  });

  it('detects outgoing Story likes without blocking them as seen receipts', () => {
    const settings = makeGhostSettings({ strictLockMode: true });

    withLocation('/stories/alice/3456789012/', () => {
      const likeUrl = 'https://www.instagram.com/api/v1/media/3456789012/like/';
      const likeCheck = isOutgoingStoryLikeHttp(likeUrl, '');
      assert.equal(likeCheck.isLike, true);
      assert.equal(likeCheck.mediaId, '3456789012');

      // Story likes must NEVER be blocked by classifyOutgoingHttp (even under strictLockMode)
      assert.equal(classifyOutgoingHttp(likeUrl, 'POST', '', settings), null);
    });

    withLocation('/', () => {
      // Feed post like without story context must not trigger Story Like auto-view
      const feedLike = isOutgoingStoryLikeHttp('https://www.instagram.com/api/v1/media/3456789012/like/', 'container_module=feed_timeline');
      assert.equal(feedLike.isLike, false);

      // Explicit story endpoint or GraphQL friendly name works from any pathname
      const storyEndpoint = isOutgoingStoryLikeHttp(
        'https://www.instagram.com/api/v1/stories/reel/like/',
        'media_id=987654321',
      );
      assert.equal(storyEndpoint.isLike, true);
      assert.equal(storyEndpoint.mediaId, '987654321');

      const gqlLikeBody = 'fb_api_req_friendly_name=usePolarisStoriesV3LikeMutation&media_id=555666777';
      const gqlLike = isOutgoingStoryLikeHttp('https://www.instagram.com/graphql/query', gqlLikeBody);
      assert.equal(gqlLike.isLike, true);
      assert.equal(gqlLike.mediaId, '555666777');
      assert.equal(
        classifyOutgoingHttp('https://www.instagram.com/graphql/query', 'POST', gqlLikeBody, settings),
        null,
      );

      // Friendly name passed via URL query string (no body copy) must also be detected
      const urlLike = isOutgoingStoryLikeHttp(
        'https://www.instagram.com/api/graphql?fb_api_req_friendly_name=usePolarisStoriesV3LikeMutation',
        '{"media_id":"444555666"}',
      );
      assert.equal(urlLike.isLike, true);
      assert.equal(urlLike.mediaId, '444555666');
    });
  });

  it('blocks DM read receipts and extracts threadId', () => {
    const settings = makeGhostSettings();

    const restSeen = classifyOutgoingHttp(
      'https://www.instagram.com/api/v1/direct_v2/threads/340282366841710/items/112233/seen/',
      'POST',
      '',
      settings,
    );
    assert.equal(restSeen?.category, 'dm_seen');
    assert.equal(restSeen?.threadId, '340282366841710');

    const gqlNames = [
      'IGDirectMarkThreadSeenMutation',
      'mark_thread_seen',
      'send_read_receipt',
    ];
    for (const name of gqlNames) {
      const body = `fb_api_req_friendly_name=${name}&thread_id=9988776655`;
      const res = classifyOutgoingHttp('https://www.instagram.com/api/graphql', 'POST', body, settings);
      assert.equal(res?.category, 'dm_seen', `Expected dm_seen for ${name}`);
      assert.equal(res?.threadId, '9988776655');
    }
  });

  it('identifies DM send requests and never blocks them', () => {
    const settings = makeGhostSettings({ strictLockMode: true });

    const restSendCases = [
      'https://www.instagram.com/api/v1/direct_v2/threads/broadcast/text/',
      'https://www.instagram.com/api/v1/direct_v2/threads/340282366841710/broadcast/configure_photo/',
    ];
    for (const url of restSendCases) {
      const sendInfo = isOutgoingDmSendHttp(url, 'thread_id=340282366841710');
      assert.equal(sendInfo.isSend, true);
      assert.equal(classifyOutgoingHttp(url, 'POST', 'thread_id=340282366841710', settings), null);
    }

    const gqlSendBodies = [
      'fb_api_req_friendly_name=LSThreadSendMessage&thread_id=1234567',
      'fb_api_req_friendly_name=DirectSendTextMessage&thread_id=1234567',
    ];
    for (const body of gqlSendBodies) {
      const sendInfo = isOutgoingDmSendHttp('https://www.instagram.com/api/graphql', body);
      assert.equal(sendInfo.isSend, true);
      assert.equal(sendInfo.threadId, '1234567');
      assert.equal(classifyOutgoingHttp('https://www.instagram.com/api/graphql', 'POST', body, settings), null);
    }
  });

  it('blocks typing indicators across REST and GraphQL', () => {
    const settings = makeGhostSettings();

    const restTyping = classifyOutgoingHttp(
      'https://www.instagram.com/api/v1/direct_v2/threads/5544332211/indicate_activity/',
      'POST',
      '',
      settings,
    );
    assert.equal(restTyping?.category, 'typing');
    assert.equal(restTyping?.threadId, '5544332211');

    const altTyping = classifyOutgoingHttp(
      'https://www.instagram.com/api/v1/direct_v2/typing_status/',
      'POST',
      'thread_id=5544332211',
      settings,
    );
    assert.equal(altTyping?.category, 'typing');

    const gqlTyping = classifyOutgoingHttp(
      'https://www.instagram.com/api/graphql',
      'POST',
      'fb_api_req_friendly_name=TypingIndicatorMutation&thread_id=5544332211',
      settings,
    );
    assert.equal(gqlTyping?.category, 'typing');
    assert.equal(gqlTyping?.threadId, '5544332211');
  });

  it('blocks Reels watch history and telemetry endpoints without breaking /ajax/bz or read queries', () => {
    const settings = makeGhostSettings();
    const telemetryUrls = [
      'https://www.instagram.com/api/v1/clips/write_seen_state/',
      'https://www.instagram.com/logging_client_events',
      'https://www.instagram.com/api/v1/ads/track/',
    ];
    for (const url of telemetryUrls) {
      const res = classifyOutgoingHttp(url, 'POST', '', settings);
      assert.equal(res?.category, 'reels_watch', `Expected reels_watch for ${url}`);
    }

    // Core Instagram transport & GraphQL read queries must NEVER be blocked
    assert.equal(
      classifyOutgoingHttp('https://www.instagram.com/ajax/bz?__a=1', 'POST', '', settings),
      null,
    );
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/graphql/query',
        'POST',
        'fb_api_req_friendly_name=PolarisProfilePostsQuery&variables={"view_seen_at":1}',
        settings,
      ),
      null,
    );
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/graphql',
        'POST',
        'fb_api_req_friendly_name=DirectThreadMessagesQuery&variables={"last_read_watermark_ts":123}',
        settings,
      ),
      null,
    );
    assert.equal(
      classifyOutgoingWsPayload(
        JSON.stringify({ last_read_watermark_ts: 123, thread_id: '123456789' }),
        settings,
      ).block,
      null,
    );
    assert.equal(
      classifyOutgoingWsPayload(
        JSON.stringify({ is_typing: false, thread_id: '123456789' }),
        settings,
      ).block,
      null,
    );

    // Turning Story Ghost OFF must allow /api/v1/media/seen/ even when Reels watch history is paused
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/v1/media/seen/',
        'POST',
        '',
        makeGhostSettings({ hideStorySeen: false, pauseReelsWatchHistory: true }),
      ),
      null,
    );

    const gqlRes = classifyOutgoingHttp(
      'https://www.instagram.com/api/graphql',
      'POST',
      'fb_api_req_friendly_name=usePolarisClipsSeenMutation',
      settings,
    );
    assert.equal(gqlRes?.category, 'reels_watch');
  });

  it('blocks Live heartbeat and viewer join endpoints', () => {
    const settings = makeGhostSettings();
    const liveUrls = [
      'https://www.instagram.com/api/v1/live/179999999/heartbeat_and_get_viewer_count/',
      'https://www.instagram.com/api/v1/live/179999999/join/',
    ];
    for (const url of liveUrls) {
      const res = classifyOutgoingHttp(url, 'POST', '', settings);
      assert.equal(res?.category, 'live_heartbeat', `Expected live_heartbeat for ${url}`);
    }
  });

  it('respects master Ghost disabled switch and strictLockMode', () => {
    const disabled = makeGhostSettings({ enabled: false });
    assert.equal(
      classifyOutgoingHttp('https://www.instagram.com/api/v1/stories/reel/seen/', 'POST', '', disabled),
      null,
    );

    const strict = makeGhostSettings({ strictLockMode: true });
    const guarded = classifyOutgoingHttp(
      'https://www.instagram.com/api/graphql',
      'POST',
      'fb_api_req_friendly_name=UnknownVideoWatchTimeMutation',
      strict,
    );
    assert.equal(guarded?.category, 'strict_guard');

    // Relay _connection / _defer / _fragment read queries must never be blocked even in strictLockMode
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/graphql/query',
        'POST',
        'fb_api_req_friendly_name=PolarisProfilePostsTabContentQuery_connection&variables={"seen_state":1}',
        strict,
      ),
      null,
    );
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/graphql/query',
        'POST',
        'fb_api_req_friendly_name=DirectThreadMessagesQuery_connection&variables={"last_read_watermark_ts":1}',
        strict,
      ),
      null,
    );
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/graphql/query?fb_api_req_friendly_name=PolarisProfilePostsTabContentQuery_defer_0',
        'POST',
        'variables={"seen_state":1}',
        strict,
      ),
      null,
    );

    // Friendly name passed via query string is still classified for mutations
    assert.equal(
      classifyOutgoingHttp(
        'https://www.instagram.com/api/graphql?fb_api_req_friendly_name=PolarisDirectMarkThreadReadMutation',
        'POST',
        '',
        strict,
      )?.category,
      'dm_seen',
    );
  });
});

describe('Ghost Mode WebSocket & helpers (patterns.ts)', () => {
  it('classifies outgoing WebSocket frames accurately', () => {
    const settings = makeGhostSettings();

    const typingWs = classifyOutgoingWsPayload(
      '{"topic":"/ls_req","indicate_activity":1,"thread_id":"88776655"}',
      settings,
    );
    assert.equal(typingWs.block?.category, 'typing');
    assert.equal(typingWs.threadId, '88776655');
    assert.equal(typingWs.isSend, false);

    const seenWs = classifyOutgoingWsPayload(
      '{"tasks":[{"label":"mark_thread_seen","thread_id":"88776655"}]}',
      settings,
    );
    assert.equal(seenWs.block?.category, 'dm_seen');
    assert.equal(seenWs.threadId, '88776655');

    const itemSeenWs = classifyOutgoingWsPayload(
      '{"action":"item_seen","thread_id":"88776655"}',
      settings,
    );
    assert.equal(itemSeenWs.block?.category, 'dm_seen');

    const storySeenWs = classifyOutgoingWsPayload(
      '{"story_seen":true,"reel_id":"123"}',
      settings,
    );
    assert.equal(storySeenWs.block?.category, 'story_seen');

    const sendWs = classifyOutgoingWsPayload(
      '{"action":"send_message","thread_id":"88776655","mutation_token":"abc"}',
      settings,
    );
    assert.equal(sendWs.block, null);
    assert.equal(sendWs.isSend, true);
    assert.equal(sendWs.threadId, '88776655');

    const storyReplyWs = classifyOutgoingWsPayload(
      '{"action":"reply_text","thread_id":"88776655","view_seen_at":1700000000}',
      settings,
    );
    assert.equal(storyReplyWs.block, null);
    assert.equal(storyReplyWs.isSend, true);

    const unknownReadWs = classifyOutgoingWsPayload(
      '{"tasks":[{"op":"mark_as_seen"}],"mutation_token":"xyz"}',
      settings,
    );
    assert.equal(unknownReadWs.block, null);
    assert.equal(unknownReadWs.possibleUnknownMutation, true);
  });

  it('detects unsend payloads and extracts GQL friendly names and thread IDs', () => {
    assert.equal(looksLikeUnsendPayload('{"op":"remove","item_id":"123"}'), true);
    assert.equal(looksLikeUnsendPayload('{"action":"unsend","thread_id":"11223344"}'), true);
    assert.equal(looksLikeUnsendPayload('{"action":"send_message"}'), false);

    assert.equal(
      extractGqlFriendlyName('fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&x=1'),
      'PolarisStoriesV3SeenMutation',
    );
    assert.equal(extractThreadIdFromText('/api/v1/direct_v2/threads/99887766/seen/'), '99887766');
    assert.equal(extractThreadIdFromText('{"thread_key":"340282366841710"}'), '340282366841710');
  });
});
