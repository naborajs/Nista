import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickBestSrcset } from '../src/shared/format.ts';

describe('pickBestSrcset (shared/format.ts)', () => {
  it('selects the widest candidate from w-descriptor srcset', () => {
    const srcset =
      'https://scontent.cdninstagram.com/a_480.jpg?stp=dst-jpg_e35_s480x480 480w, ' +
      'https://scontent.cdninstagram.com/a_1440.jpg?stp=dst-jpg_e35 1440w, ' +
      'https://scontent.cdninstagram.com/a_750.jpg?stp=dst-jpg_e35_s750x750 750w';
    assert.equal(
      pickBestSrcset(srcset, 'https://scontent.cdninstagram.com/a_480.jpg'),
      'https://scontent.cdninstagram.com/a_1440.jpg?stp=dst-jpg_e35',
    );
  });

  it('selects the highest density candidate from x-descriptor srcset', () => {
    const srcset =
      'https://scontent.cdninstagram.com/pic_1x.jpg 1x, https://scontent.cdninstagram.com/pic_3x.jpg 3x, https://scontent.cdninstagram.com/pic_2x.jpg 2x';
    assert.equal(pickBestSrcset(srcset, 'https://scontent.cdninstagram.com/pic_1x.jpg'), 'https://scontent.cdninstagram.com/pic_3x.jpg');
  });

  it('falls back cleanly when srcset is empty or null', () => {
    assert.equal(pickBestSrcset('', 'https://example.com/fb.jpg'), 'https://example.com/fb.jpg');
    assert.equal(pickBestSrcset(null, undefined), undefined);
  });
});
