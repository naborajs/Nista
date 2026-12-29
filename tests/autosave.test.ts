import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOSAVE_COOLDOWN_MS,
  buildAutoSaveCategory,
  buildAutoSaveFilename,
  buildStoryGqlRequestBody,
  buildStoryGqlTemplateFromRequest,
  computeJazoest,
  countOtherTrackedAccounts,
  countSavedStoriesToday,
  extractIsPrivateForUser,
  extractStoriesFromGraphql,
  extractStoriesFromHtml,
  formatAutoSaveStatusLine,
  getAutoSaveStatus,
  getAutoSaveStatusKey,
  getTrackedUsersForAccount,
  hasSavedStoryToday,
  nextStatusAfterCheck,
  normalizeTrackedUsers,
  normalizeUsername,
  selectBestStoryMedia,
  setTrackedUsersForAccount,
  shouldCheckAccount,
} from '../src/shared/autosave.ts';

describe('auto-save stories helpers (shared/autosave.ts)', () => {
  it('normalizes and deduplicates usernames case-insensitively', () => {
    assert.equal(normalizeUsername('  @Alice.Dev '), 'alice.dev');
    assert.deepEqual(
      normalizeTrackedUsers(['@Alice', 'alice', '  BOB  ', '', 'bob']),
      ['alice', 'bob'],
    );
  });

  it('respects cooldown normally and bypasses it when force=true (Instagram open / manual RUN)', () => {
    const now = Date.now();
    assert.equal(shouldCheckAccount(undefined, now, false), true);
    assert.equal(shouldCheckAccount(now - 60_000, now, false), false);
    assert.equal(shouldCheckAccount(now - 60_000, now, true), true);
    assert.equal(shouldCheckAccount(now - AUTOSAVE_COOLDOWN_MS, now, false), true);
  });

  it('does NOT advance lastCheckedAt on error so failed accounts retry on the next check', () => {
    const prevTime = 1_700_000_000_000;
    const prev = { username: 'alice', lastCheckedAt: prevTime, lastResult: 'up_to_date' as const };
    const afterErr = nextStatusAfterCheck(
      prev,
      { username: '@Alice', lastResult: 'error', lastError: 'HTTP 429' },
      false,
    );
    assert.equal(afterErr.lastCheckedAt, prevTime);
    assert.equal(afterErr.lastResult, 'error');
    assert.equal(afterErr.lastError, 'HTTP 429');

    const okTime = prevTime + 500_000;
    const afterOk = nextStatusAfterCheck(
      afterErr,
      { username: 'alice', lastResult: 'saved', lastCheckedAt: okTime },
      true,
    );
    assert.equal(afterOk.lastCheckedAt, okTime);
    assert.equal(afterOk.lastResult, 'saved');
  });

  it('picks max resolution and prefers clean photo for music-over-photo stories', () => {
    const node = {
      pk: '12345_678',
      media_type: 1,
      taken_at: 1798468000,
      has_audio: true,
      story_music_stickers: [{}],
      image_versions2: {
        candidates: [
          { url: 'https://cdn.example/small.jpg', width: 320, height: 568 },
          { url: 'https://cdn.example/hd.jpg', width: 1080, height: 1920 },
        ],
      },
      video_versions: [
        { url: 'https://cdn.example/loop30s.mp4', width: 720, height: 1280 },
      ],
    };
    const photoPick = selectBestStoryMedia(node, '@Alice', true);
    assert.ok(photoPick);
    assert.equal(photoPick.storyId, '12345');
    assert.equal(photoPick.kind, 'image');
    assert.equal(photoPick.url, 'https://cdn.example/hd.jpg');

    const videoPick = selectBestStoryMedia(node, '@Alice', false);
    assert.ok(videoPick);
    assert.equal(videoPick.kind, 'video');
    assert.equal(videoPick.url, 'https://cdn.example/loop30s.mp4');

    // Real video story (media_type: 2) with music metadata MUST ALWAYS remain .mp4 even when preferPhoto=true
    const realVideoNode = {
      ...node,
      media_type: 2,
      video_versions: [{ url: 'https://cdn.example/real_story.mp4', width: 1080, height: 1920 }],
    };
    const realVideoPick = selectBestStoryMedia(realVideoNode, '@naborajs', true);
    assert.ok(realVideoPick);
    assert.equal(realVideoPick.kind, 'video');
    assert.equal(realVideoPick.url, 'https://cdn.example/real_story.mp4');
    assert.match(realVideoPick.filename, /\.mp4$/);

    // GraphQL video story using video_resources / playable_url instead of video_versions
    const altVideoPick = selectBestStoryMedia(
      {
        pk: '998877',
        media_type: 2,
        image_versions2: { candidates: [{ url: 'https://cdn.example/thumb.jpg', width: 720, height: 1280 }] },
        video_resources: [{ src: 'https://cdn.example/alt_story.mp4', config_width: 1080, config_height: 1920 }],
      },
      '@naborajs',
      true,
    );
    assert.ok(altVideoPick);
    assert.equal(altVideoPick.kind, 'video');
    assert.equal(altVideoPick.url, 'https://cdn.example/alt_story.mp4');
    assert.match(altVideoPick.filename, /\.mp4$/);
  });

  it('builds structured Stories/@username/AutoSaved paths and clean filenames', () => {
    assert.equal(buildAutoSaveCategory('@Alice'), 'Stories/@alice/AutoSaved');
    const name = buildAutoSaveFilename(
      '@Alice',
      '987654',
      'https://cdn.example/video.mp4',
      'video',
      new Date(2026, 11, 28, 21, 5, 9).getTime(),
    );
    assert.equal(name, 'alice_2026-12-28_21-05-09_auto_story_987654.mp4');
  });

  it('formats accurate per-account status lines including errors and private hint', () => {
    const saved = [
      { storyId: '1', username: 'alice', mediaType: 'image' as const, savedAt: 10 },
      { storyId: '2', username: 'alice', mediaType: 'video' as const, savedAt: 20 },
    ];
    assert.match(
      formatAutoSaveStatusLine({ username: 'alice', lastResult: 'error', lastError: 'HTTP 429' }, saved, 'Alice'),
      /2 saved · error: HTTP 429 \(will retry\)/,
    );
    assert.match(
      formatAutoSaveStatusLine({ username: 'bob', lastResult: 'private_not_followed' }, saved, 'bob'),
      /0 saved · private/,
    );
  });

  it('extracts live stories from inline Instagram /stories/{user}/ HTML JSON chunks', () => {
    const fakeHtml = `
      <html><head>
      <script type="application/json">{"require":[[{"reel":{"items":[{"pk":"555666_999","expiring_at":1800000000,"taken_at":1798468000,"image_versions2":{"candidates":[{"url":"https://cdn.example/s1.jpg","width":1080,"height":1920}]}}]}}]]}</script>
      </head></html>
    `;
    const list = extractStoriesFromHtml(fakeHtml, '@naborajs', true);
    assert.equal(list.length, 1);
    assert.equal(list[0]?.storyId, '555666');
    assert.equal(list[0]?.kind, 'image');
    assert.equal(list[0]?.url, 'https://cdn.example/s1.jpg');
  });

  it('extracts stories from xdt_api__v1__feed__reels_media inline JSON even without expiring_at', () => {
    const fakeHtml = `
      <html><head>
      <script type="application/json">{"data":{"xdt_api__v1__feed__reels_media":{"reels_media":[{"id":"123","items":[{"pk":"555666777_123","taken_at":1798470000,"video_versions":[{"url":"https://cdn.example/s.mp4","width":720,"height":1280}]}]}]}}}</script>
      </head></html>
    `;
    const list = extractStoriesFromHtml(fakeHtml, 'naborajs', false);
    assert.equal(list.length, 1);
    assert.equal(list[0]?.storyId, '555666777');
    assert.equal(list[0]?.kind, 'video');
    assert.equal(list[0]?.url, 'https://cdn.example/s.mp4');
  });

  it('captures live GraphQL story query template and rejects mutations or highlights', () => {
    const body = new URLSearchParams({
      doc_id: '291827364556',
      fb_api_req_friendly_name: 'PolarisStoriesV3ReelPageGalleryQuery',
      fb_api_caller_class: 'RelayModern',
      fb_dtsg: 'old_dtsg',
      lsd: 'old_lsd',
      variables: JSON.stringify({
        reel_ids_arr: ['111222333'],
        first: 5,
        initial_reel_id: '111222333',
      }),
    }).toString();
    const okResp = JSON.stringify({
      data: {
        xdt_api__v1__feed__reels_media: {
          reels_media: [{ id: '111222333', items: [{ pk: '99', image_versions2: { candidates: [{ url: 'https://cdn/x.jpg' }] } }] }],
        },
      },
    });
    const tpl = buildStoryGqlTemplateFromRequest('https://www.instagram.com/api/graphql', body, okResp);
    assert.ok(tpl);
    assert.equal(tpl.docId, '291827364556');
    assert.equal(tpl.targetKey, 'reel_ids_arr');

    // Mutation must be rejected
    const mutBody = new URLSearchParams({
      doc_id: '291827364556',
      fb_api_req_friendly_name: 'usePolarisStoriesV3SeenMutation',
      variables: JSON.stringify({ reel_ids_arr: ['111222333'] }),
    }).toString();
    assert.equal(
      buildStoryGqlTemplateFromRequest('https://www.instagram.com/api/graphql', mutBody, okResp),
      null,
    );

    // Highlight-only query must be rejected
    const hlBody = new URLSearchParams({
      doc_id: '291827364556',
      fb_api_req_friendly_name: 'PolarisStoriesV3HighlightsPageQuery',
      variables: JSON.stringify({ reel_ids_arr: ['highlight:18361898329172452'] }),
    }).toString();
    assert.equal(
      buildStoryGqlTemplateFromRequest('https://www.instagram.com/api/graphql', hlBody, okResp),
      null,
    );

    // Rebuilt body swaps userId + fresh tokens cleanly
    const rebuilt = new URLSearchParams(
      buildStoryGqlRequestBody(tpl, '987654321', { fbDtsg: 'fresh_dtsg', lsd: 'fresh_lsd' }),
    );
    assert.equal(rebuilt.get('fb_dtsg'), 'fresh_dtsg');
    assert.equal(rebuilt.get('lsd'), 'fresh_lsd');
    assert.equal(rebuilt.get('jazoest'), computeJazoest('fresh_dtsg'));

    const stripped = new URLSearchParams(
      buildStoryGqlRequestBody(tpl, '987654321', { stripStaleTokens: true }),
    );
    assert.equal(stripped.get('fb_dtsg'), null);
    assert.equal(stripped.get('lsd'), null);
    assert.equal(stripped.get('jazoest'), null);
    const parsedVars = JSON.parse(rebuilt.get('variables') || '{}') as Record<string, unknown>;
    assert.deepEqual(parsedVars.reel_ids_arr, ['987654321']);
    assert.equal(parsedVars.initial_reel_id, '987654321');
    assert.equal(parsedVars.first, 1);

    // Expanded stale token stripping (__rev, __spin_r, __spin_t, __hsi, __s, __dyn, __csr, __req)
    const staleTpl = {
      ...tpl,
      extraFields: {
        ...tpl.extraFields,
        fb_dtsg: 'stale_dtsg',
        lsd: 'stale_lsd',
        jazoest: '2999',
        __rev: '101999',
        __spin_r: '101999',
        __spin_t: '1798000000',
        __hsi: '7450000000',
        __s: 'abc:def:ghi',
        __dyn: '7xeUm',
        __csr: 'g8',
        __req: '7',
        __a: '1',
      },
    };
    const strippedFull = new URLSearchParams(
      buildStoryGqlRequestBody(staleTpl, '987654321', { stripStaleTokens: true }),
    );
    for (const staleKey of [
      'fb_dtsg',
      'lsd',
      'jazoest',
      '__rev',
      '__spin_r',
      '__spin_t',
      '__hsi',
      '__s',
      '__dyn',
      '__csr',
      '__req',
    ]) {
      assert.equal(strippedFull.get(staleKey), null, `Expected stale key ${staleKey} to be stripped`);
    }
    assert.equal(strippedFull.get('__a'), '1');
  });

  it('extracts only the requested user stories from GraphQL reels_media responses', () => {
    const json = {
      data: {
        xdt_api__v1__feed__reels_media: {
          reels_media: [
            {
              id: '111',
              user: { pk: '111', username: 'other_user' },
              items: [{ pk: '101_111', video_versions: [{ url: 'https://cdn.example/other.mp4', width: 720, height: 1280 }] }],
            },
            {
              id: '222',
              user: { pk: '222', username: 'naborajs' },
              items: [{ pk: '202_222', taken_at: 1798470000, video_versions: [{ url: 'https://cdn.example/target.mp4', width: 1080, height: 1920 }] }],
            },
          ],
        },
      },
    };
    const list = extractStoriesFromGraphql(json, 'naborajs', false, '222');
    assert.equal(list.length, 1);
    assert.equal(list[0]?.storyId, '202');
    assert.equal(list[0]?.kind, 'video');
    assert.equal(list[0]?.url, 'https://cdn.example/target.mp4');
  });

  it('captures GET /graphql/query template and strips reel: prefix when matching owner', () => {
    const vars = encodeURIComponent(JSON.stringify({ reel_ids: ['222'] }));
    const url = `https://www.instagram.com/graphql/query/?doc_id=998877665&variables=${vars}`;
    const resp = JSON.stringify({
      data: {
        xdt_api__v1__feed__reels_media_stream: {
          edges: [
            {
              node: {
                id: 'reel:222',
                user: { username: 'naborajs' },
                items: [{ pk: '303_222', image_versions2: { candidates: [{ url: 'https://cdn.example/g.jpg', width: 1080, height: 1920 }] } }],
              },
            },
          ],
        },
      },
    });
    const tpl = buildStoryGqlTemplateFromRequest(url, '', resp);
    assert.ok(tpl);
    assert.equal(tpl.docId, '998877665');
    assert.equal(tpl.targetKey, 'reel_ids');

    const extracted = extractStoriesFromGraphql(JSON.parse(resp), 'naborajs', false, '222');
    assert.equal(extracted.length, 1);
    assert.equal(extracted[0]?.storyId, '303');
  });

  it('extracts IG 2026 single-reel, reels map, Relay node, and pk_id shapes while rejecting highlights', () => {
    const json = {
      data: {
        reel_media: {
          id: 'highlight:18361898329172452',
          items: [{ pk: '900_222', image_versions2: { candidates: [{ url: 'https://cdn.example/hl.jpg', width: 1080, height: 1920 }] } }],
        },
        story_feed_items: {
          reels: {
            '111': {
              id: '111',
              user: { pk_id: '111', username: 'other_user' },
              items: [{ pk_id: '901_111', image_versions2: { candidates: [{ url: 'https://cdn.example/other.jpg', width: 1080, height: 1920 }] } }],
            },
            '222': {
              id: '222',
              user: { pk_id: '222', username: 'naborajs' },
              items: [
                {
                  node: {
                    pk_id: '902_222',
                    media_type: 2,
                    playable_url: 'https://cdn.example/relay.mp4',
                  },
                },
              ],
            },
          },
        },
        xdt_api__v1__feed__user__story: {
          id: '222',
          user: { pk: '222', username: 'naborajs' },
          items: [
            {
              pk: '903_222',
              media_type: 1,
              image_versions2: { candidates: [{ url: 'https://cdn.example/single.jpg', width: 1080, height: 1920 }] },
            },
          ],
        },
      },
    };
    const list = extractStoriesFromGraphql(json, 'naborajs', true, '222');
    const byId = [...list]
      .map((x) => ({ id: x.storyId, kind: x.kind }))
      .sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(byId, [
      { id: '902', kind: 'video' },
      { id: '903', kind: 'image' },
    ]);
  });

  it('scopes extractStoriesFromHtml by targetUserId and detects video_resources / playable_url scripts', () => {
    const fakeHtml = `
      <html><head>
      <script type="application/json">{"require":[[{"reel":{"id":"111","user":{"pk":"111","username":"stranger"},"items":[{"pk":"701_111","expiring_at":1800000000,"playable_url":"https://cdn.example/stranger.mp4"}]}}]]}</script>
      <script type="application/json">{"require":[[{"reel":{"id":"222","user":{"pk":"222","username":"naborajs"},"items":[{"pk":"702_222","expiring_at":1800000000,"media_type":2,"video_resources":[{"src":"https://cdn.example/mine.mp4","config_width":1080,"config_height":1920}]}]}}]]}</script>
      </head></html>
    `;
    const list = extractStoriesFromHtml(fakeHtml, 'naborajs', true, '222');
    assert.equal(list.length, 1);
    assert.equal(list[0]?.storyId, '702');
    assert.equal(list[0]?.kind, 'video');
    assert.equal(list[0]?.url, 'https://cdn.example/mine.mp4');
  });

  it('captures JSON POST body and JSON batch array story GraphQL templates', () => {
    const okResp = JSON.stringify({
      data: {
        xdt_api__v1__feed__reels_media: {
          reels_media: [{ id: '222', items: [{ pk: '88', video_resources: [{ src: 'https://cdn/v.mp4' }] }] }],
        },
      },
    });
    const objBody = JSON.stringify({
      doc_id: '3344556677',
      fb_api_req_friendly_name: 'PolarisStoriesV3ReelPageGalleryQuery',
      variables: { reel_ids_arr: ['222'] },
    });
    const tplObj = buildStoryGqlTemplateFromRequest('https://www.instagram.com/api/graphql', objBody, okResp);
    assert.ok(tplObj);
    assert.equal(tplObj.docId, '3344556677');
    assert.equal(tplObj.targetKey, 'reel_ids_arr');

    const batchBody = JSON.stringify([
      { query: 'noop' },
      {
        doc_id: '4455667788',
        fb_api_req_friendly_name: 'PolarisStoriesV3ReelPageGalleryQuery',
        variables: JSON.stringify({ reel_ids: ['222'] }),
      },
    ]);
    const tplBatch = buildStoryGqlTemplateFromRequest('https://www.instagram.com/api/graphql', batchBody, okResp);
    assert.ok(tplBatch);
    assert.equal(tplBatch.docId, '4455667788');
    assert.equal(tplBatch.targetKey, 'reel_ids');
  });

  it('isolates tracked auto-save lists and status keys per IG account', () => {
    const legacy = {
      autoSaveStoryUsers: ['legacy_user'],
      autoSaveStoryUsersByAccount: {},
    };
    assert.deepEqual(getTrackedUsersForAccount(legacy, '111'), ['legacy_user']);

    const patch111 = setTrackedUsersForAccount(legacy, '111', ['@Alice', 'bob']);
    const after111 = { ...legacy, ...patch111 };
    assert.deepEqual(getTrackedUsersForAccount(after111, '111'), ['alice', 'bob']);

    const patch222 = setTrackedUsersForAccount(after111, '222', ['@charlie']);
    const after222 = { ...after111, ...patch222 };
    assert.deepEqual(getTrackedUsersForAccount(after222, '111'), ['alice', 'bob']);
    assert.deepEqual(getTrackedUsersForAccount(after222, '222'), ['charlie']);

    // Clearing the last user persists empty [] instead of reviving legacy_user
    const clear222 = setTrackedUsersForAccount(after222, '222', []);
    const afterClear222 = { ...after222, ...clear222 };
    assert.deepEqual(getTrackedUsersForAccount(afterClear222, '222'), []);
    assert.deepEqual(getTrackedUsersForAccount(afterClear222, '111'), ['alice', 'bob']);
    // Legacy global list is retired on first scoped write and never leaks to a 3rd account
    assert.deepEqual(after111.autoSaveStoryUsers, []);
    const unmigratedOther = {
      autoSaveStoryUsers: ['legacy_user'],
      autoSaveStoryUsersByAccount: { '111': ['alice'] },
    };
    assert.deepEqual(getTrackedUsersForAccount(unmigratedOther, '333'), []);

    assert.equal(getAutoSaveStatusKey('@Alice', '111'), '111:alice');
    assert.equal(getAutoSaveStatusKey('@Alice', '222'), '222:alice');
    const statuses = {
      alice: { username: 'alice', lastResult: 'error' as const, lastError: 'old' },
      '111:alice': { username: 'alice', ownerUserId: '111', lastResult: 'saved' as const },
    };
    assert.equal(getAutoSaveStatus(statuses, '@Alice', '111')?.lastResult, 'saved');
    assert.equal(getAutoSaveStatus(statuses, '@Alice', '222'), undefined);
    assert.equal(getAutoSaveStatus(statuses, '@Alice', undefined)?.lastResult, 'error');
    assert.deepEqual(countOtherTrackedAccounts(afterClear222, '222'), {
      accountCount: 1,
      totalUsers: 2,
    });
  });

  it('scopes is_private to the target username so suggested users never poison public profiles', () => {
    const htmlWithOtherPrivate = `
      <script type="application/json">
        {"suggested":[{"username":"stranger_priv","is_private":true}],
         "profile":{"username":"naborajs","id":"123456","is_private":false}}
      </script>
    `;
    assert.equal(extractIsPrivateForUser(htmlWithOtherPrivate, 'naborajs'), false);
    assert.equal(extractIsPrivateForUser(htmlWithOtherPrivate, 'stranger_priv'), true);
    assert.equal(extractIsPrivateForUser(htmlWithOtherPrivate, 'missing_user'), undefined);
  });

  it('tracks today saved status cleanly and shows needs_permission / downloading hints', () => {
    const now = new Date('2026-12-29T18:00:00Z').getTime();
    const yesterday = new Date('2026-12-28T17:51:00Z').getTime();
    const todayRec = new Date('2026-12-29T10:00:00Z').getTime();
    const saved = [
      { storyId: '1', username: 'naborajs', mediaType: 'video' as const, savedAt: yesterday },
    ];
    assert.equal(hasSavedStoryToday(saved, 'naborajs', now, 'UTC'), false);
    assert.equal(countSavedStoriesToday(saved, 'naborajs', now, 'UTC'), 0);
    assert.match(
      formatAutoSaveStatusLine(
        { username: 'naborajs', lastResult: 'needs_permission' },
        saved,
        'naborajs',
        'UTC',
        now,
      ),
      /allow download folder/,
    );
    assert.match(
      formatAutoSaveStatusLine(
        { username: 'naborajs', lastResult: 'downloading' },
        saved,
        'naborajs',
        'UTC',
        now,
      ),
      /downloading/,
    );
    const savedWithToday = [
      ...saved,
      { storyId: '2', username: 'naborajs', mediaType: 'video' as const, savedAt: todayRec },
    ];
    assert.equal(hasSavedStoryToday(savedWithToday, 'naborajs', now, 'UTC'), true);
    assert.equal(countSavedStoriesToday(savedWithToday, 'naborajs', now, 'UTC'), 1);
    assert.match(
      formatAutoSaveStatusLine(
        { username: 'naborajs', lastResult: 'up_to_date' },
        savedWithToday,
        'naborajs',
        'UTC',
        now,
      ),
      /1 today \(2 total\).*today's stories saved/,
    );
  });
});
