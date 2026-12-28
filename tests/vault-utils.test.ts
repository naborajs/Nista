import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeViewerInsights,
  groupDeletedByThread,
  isTodayEpoch,
  toCsv,
  validateVaultBackup,
} from '../src/shared/vault-utils.ts';

describe('Vault utilities (shared/vault-utils.ts)', () => {
  it('groups deleted messages by chat thread sorted by latest activity', () => {
    const groups = groupDeletedByThread([
      {
        messageId: 'm1',
        threadId: '100111',
        senderId: '1',
        timestamp: 1000,
        deletedAt: 5000,
        type: 'text',
        text: 'hello',
        source: 'api',
      },
      {
        messageId: 'm2',
        threadId: '100111',
        senderId: '1',
        senderUsername: 'alice',
        timestamp: 2000,
        deletedAt: 9000,
        type: 'image',
        source: 'api',
      },
      {
        messageId: 'm3',
        threadId: '200222',
        senderId: '2',
        senderUsername: 'bob',
        timestamp: 3000,
        deletedAt: 7000,
        type: 'text',
        text: 'secret',
        source: 'websocket',
      },
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.threadId, '100111');
    assert.equal(groups[0]?.senderLabel, '@alice');
    assert.equal(groups[0]?.count, 2);
    assert.equal(groups[0]?.mediaCount, 1);
    assert.equal(groups[1]?.threadId, '200222');
    assert.equal(groups[1]?.preview, 'secret');
  });

  it('computes repeat story viewers, likes, unlikes, and earliest timestamp', () => {
    const insights = computeViewerInsights(
      [
        {
          key: 's1_u1',
          storyId: 's1',
          viewerId: 'u1',
          username: 'alice',
          liked: true,
          firstDetectedAt: 1000,
          lastDetectedAt: 2000,
        },
        {
          key: 's2_u1',
          storyId: 's2',
          viewerId: 'u1',
          username: 'alice',
          liked: false,
          unlikedAt: 5000,
          firstDetectedAt: 3000,
          lastDetectedAt: 5000,
        },
        {
          key: 's2_u2',
          storyId: 's2',
          viewerId: 'u2',
          username: 'bob',
          liked: false,
          firstDetectedAt: 4000,
          lastDetectedAt: 4000,
        },
      ],
      true,
    );
    assert.equal(insights.storyGroups.length, 2);
    assert.equal(insights.likedCount, 1);
    assert.equal(insights.unlikedCount, 1);
    assert.equal(insights.earliestAt, 1000);
    assert.equal(insights.repeatViewers[0]?.username, 'alice');
    assert.equal(insights.repeatViewers[0]?.storiesSeen, 2);
    assert.equal(insights.repeatViewers[0]?.likesGiven, 1);
    assert.equal(insights.repeatViewers[0]?.unlikesGiven, 1);
  });

  it('escapes CSV cells properly per RFC-4180', () => {
    const csv = toCsv([
      { user: 'alice', text: 'hi, "world"\nline2', count: 2 },
    ]);
    assert.equal(csv, 'user,text,count\r\nalice,"hi, ""world""\nline2",2');
  });

  it('validates Vault JSON backups and rejects invalid payloads', () => {
    assert.equal(validateVaultBackup([]).ok, false);
    assert.equal(validateVaultBackup({ messages: [{ foo: 'bar' }] }).ok, false);
    const ok = validateVaultBackup({
      messages: [{ messageId: 'm1', threadId: 't1', senderId: '1', timestamp: 1, type: 'text', source: 'api' }],
      pinnedItems: [{ key: 'p1', kind: 'post', username: 'alice', postUrl: 'https://instagram.com/p/1/', pinnedAt: 1 }],
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.counts?.messages, 1);
    assert.equal(ok.counts?.pinnedItems, 1);
  });

  it('detects timestamps on the current calendar day', () => {
    const now = new Date(2026, 11, 28, 23, 30, 0).getTime();
    assert.equal(isTodayEpoch(new Date(2026, 11, 28, 0, 5, 0).getTime(), now), true);
    assert.equal(isTodayEpoch(new Date(2026, 11, 27, 23, 59, 0).getTime(), now), false);
    assert.equal(isTodayEpoch(undefined, now), false);
  });
});
