import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTargetDimensions,
  isSupportedImageMime,
  parseImageDataUrl,
} from './imageUtils.ts';

describe('imageUtils pure helpers', () => {
  it('validates supported image MIME types strictly', () => {
    assert.equal(isSupportedImageMime('image/jpeg'), true);
    assert.equal(isSupportedImageMime('image/png'), true);
    assert.equal(isSupportedImageMime('image/webp'), true);
    assert.equal(isSupportedImageMime('image/gif'), true);
    assert.equal(isSupportedImageMime('image/svg+xml'), false);
    assert.equal(isSupportedImageMime('application/pdf'), false);
  });

  it('preserves dimensions when already within maxDimension', () => {
    assert.deepEqual(computeTargetDimensions(800, 600, 1280), {
      width: 800,
      height: 600,
    });
  });

  it('scales down large landscape and portrait phone photos while keeping aspect ratio', () => {
    const landscape = computeTargetDimensions(4032, 3024, 1280);
    assert.equal(landscape.width, 1280);
    assert.equal(landscape.height, 960);

    const portrait = computeTargetDimensions(3024, 4032, 1280);
    assert.equal(portrait.width, 960);
    assert.equal(portrait.height, 1280);
  });

  it('parses valid base64 data URLs and rejects invalid or non-image URLs', () => {
    const parsed = parseImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    assert.deepEqual(parsed, {
      mimeType: 'image/jpeg',
      base64: '/9j/4AAQSkZJRg==',
    });

    assert.equal(parseImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), null);
    assert.equal(parseImageDataUrl('not-a-data-url'), null);
    assert.equal(parseImageDataUrl('data:image/png;base64,abc'), null);
  });
});
