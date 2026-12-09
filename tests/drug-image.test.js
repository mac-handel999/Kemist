'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { detectDrugImage } = require('../src/lib/drug-image');

test('detects supported drug image formats by their file signatures', () => {
  assert.deepEqual(detectDrugImage(Buffer.from([0xff, 0xd8, 0xff, 0x00])), {
    extension: 'jpg',
    mimeType: 'image/jpeg',
  });
  assert.deepEqual(detectDrugImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), {
    extension: 'png',
    mimeType: 'image/png',
  });
  assert.deepEqual(detectDrugImage(Buffer.from('RIFF0000WEBP')), {
    extension: 'webp',
    mimeType: 'image/webp',
  });
  assert.equal(detectDrugImage(Buffer.from('<svg></svg>')), null);
  assert.equal(detectDrugImage(null), null);
});
