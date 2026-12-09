'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { addRecordKeys, parseRegistryText } = require('../src/lib/facility-registry');

test('registry parser reads facilities, locations, and two service levels', () => {
  const lines = [
    ' 1    DT/0609/P      GENERAL HOSPITAL OGWASHIUKU-DT/0609/P                             NEPA Road Ogwashi-uku OBOMKPA          Primary                                                            1',
    ' 2    KB/0137/P   GENERAL HOSPITAL KOKO-KB/0137/P                      YAURI ROAD KOKO                     Primary and Secondary             KB/0137/S/S1/    3',
    ' 3    AB/0027/P   EBEMMA HOSPITAL- AB/0027/P                            3RD AVENUE, UBANI ESTATE OGBOR HILL, Primary                                                              1',
    '                                                                          WARD 3',
    ' 4    FCT/1126/P   Health Clone Medical Center-FCT/1126/P                 No. 1 Ali Amodu Close, Karu          Primary and Secondary',
    ' 5    AN/0302/P    GODS FOUNDATION SPECIALIST HOSPITAL-AN/0302/P          STREET ADDRESS                        Primary     1',
    '                                                                                                                   Secondary     General Surgery',
  ];
  const records = parseRegistryText(lines.join('\n'));

  assert.equal(records.length, 5);
  assert.deepEqual(records[0], {
    hcp_code: 'DT/0609/P',
    name: 'GENERAL HOSPITAL OGWASHIUKU-DT/0609/P',
    address: 'NEPA Road Ogwashi-uku OBOMKPA',
    state: 'Delta',
    service_level: 'Primary',
    source_year: 2024,
  });

  test('duplicate HCP codes are retained with repeat-safe record keys', () => {
    const rows = [
      { hcp_code: 'DT/0601/P', name: 'Hospital A', address: 'Street A', source_year: 2024 },
      { hcp_code: 'DT/0601/P', name: 'Hospital B', address: 'Street B', source_year: 2024 },
      { hcp_code: 'DT/0601/P', name: 'Hospital A', address: 'Street A', source_year: 2024 },
      { hcp_code: 'EB/0265/P', name: 'Clinic C', address: 'Street C', source_year: 2024 },
    ];

    const firstImport = addRecordKeys(rows);
    const repeatedImport = addRecordKeys(rows);
    assert.equal(firstImport.length, 3);
    assert.equal(new Set(firstImport.map((row) => row.record_key)).size, 3);
    assert.deepEqual(firstImport.map((row) => row.record_key), repeatedImport.map((row) => row.record_key));
  });
  assert.equal(records[1].name, 'GENERAL HOSPITAL KOKO-KB/0137/P');
  assert.equal(records[1].address, 'YAURI ROAD KOKO');
  assert.equal(records[1].state, 'Kebbi');
  assert.equal(records[1].service_level, 'Primary and Secondary');
  assert.equal(records[2].address, '3RD AVENUE, UBANI ESTATE OGBOR HILL, WARD 3');
  assert.equal(records[2].service_level, 'Primary');
  assert.equal(records[3].state, 'Federal Capital Territory');
  assert.equal(records[3].service_level, 'Primary and Secondary');
  assert.equal(records[4].service_level, 'Primary and Secondary');
});
