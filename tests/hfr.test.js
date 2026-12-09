'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractPage, normalizeRow } = require('../src/lib/hfr');

test('HFR rows normalize nested state, LGA and coordinates', () => {
  const row = normalizeRow({
    id: 42,
    facility_name: 'Owerri General Hospital',
    address: '1 Hospital Road',
    state: { name: 'Imo' },
    lga: { name: 'Owerri Municipal' },
    ward: { name: 'Ward 1' },
    facility_level: { name: 'Secondary' },
    ownership: { name: 'Government' },
    operational_status: { name: 'Operational' },
    latitude: 5.485,
    longitude: 7.035,
    services: [{ name: 'Surgery' }, { service_name: 'Laboratory' }],
  }, 'hospital_clinic', 'hosp');

  assert.equal(row.hcp_code, 'HFR-hosp-42');
  assert.equal(row.hfr_id, 'hfr-hosp-42');
  assert.equal(row.record_key, 'hfr-hosp-42');
  assert.equal(row.name, 'Owerri General Hospital');
  assert.equal(row.state, 'Imo');
  assert.equal(row.lga, 'Owerri Municipal');
  assert.equal(row.service_level, 'Secondary');
  assert.deepEqual(row.services, ['Surgery', 'Laboratory']);
  assert.equal(row.lat, 5.485);
  assert.equal(row.lng, 7.035);
  assert.equal(row.source_year, null);
});

test('HFR page extraction supports data and direct arrays', () => {
  assert.deepEqual(extractPage({ data: [{ id: 1 }], meta: { total: 1 } }), {
    rows: [{ id: 1 }],
    meta: { total: 1 },
  });
  assert.deepEqual(extractPage([{ id: 1 }]), { rows: [{ id: 1 }], meta: null });
});

test('HFR normalization rejects incomplete records', () => {
  assert.equal(normalizeRow({ id: 1 }, 'hospital_clinic', 'hosp'), null);
  assert.equal(normalizeRow({ name: 'No ID' }, 'hospital_clinic', 'hosp'), null);
});
