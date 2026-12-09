'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePlace, parseDataset } = require('../src/lib/apify-facilities');

test('Apify Maps entries become unverified, location-aware facility rows', () => {
  const place = normalizePlace({
    title: 'Central Medical Laboratory',
    categoryName: 'Medical laboratory',
    categories: ['Diagnostic center'],
    address: 'Hospital Road, Owerri, Imo, Nigeria',
    city: 'Owerri',
    state: 'Imo',
    countryCode: 'NG',
    placeId: 'maps-place-1',
    location: { lat: 5.48, lng: 7.03 },
    openingHours: [{ day: 'Monday', hours: '8 AM to 5 PM' }],
  });

  assert.equal(place.type, 'laboratory');
  assert.equal(place.osm_id, 'apify:maps-place-1');
  assert.equal(place.city, 'Owerri');
  assert.equal(place.state, 'Imo');
  assert.equal(place.is_verified, false);
  assert.match(place.opening_hours, /Monday: 8 AM to 5 PM/);
});

test('dataset import skips closed and non-health listings', () => {
  const result = parseDataset([
    { title: 'Open Pharmacy', categoryName: 'Pharmacy', countryCode: 'NG', placeId: 'open', location: { lat: 5, lng: 7 } },
    { title: 'Closed Pharmacy', categoryName: 'Pharmacy', countryCode: 'NG', placeId: 'closed', permanentlyClosed: true, location: { lat: 5, lng: 7 } },
    { title: 'Corner Shop', categoryName: 'Convenience store', countryCode: 'NG', placeId: 'shop', location: { lat: 5, lng: 7 } },
  ]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.skipped, 2);
});

test('dataset parser rejects non-array input', () => {
  assert.throws(() => parseDataset({}), /JSON array/);
});
