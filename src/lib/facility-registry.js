'use strict';

const { createHash } = require('node:crypto');

const STATE_CODES = {
  AB: 'Abia', AD: 'Adamawa', AK: 'Akwa Ibom', AN: 'Anambra', BA: 'Bauchi',
  BY: 'Bayelsa', BN: 'Benue', BO: 'Borno', CR: 'Cross River', DT: 'Delta',
  EB: 'Ebonyi', ED: 'Edo', EK: 'Ekiti', EN: 'Enugu', GM: 'Gombe', IM: 'Imo',
  JG: 'Jigawa', KD: 'Kaduna', KG: 'Kogi', KN: 'Kano', KT: 'Katsina',
  KW: 'Kwara', LA: 'Lagos', NG: 'Niger', NW: 'Nasarawa', OD: 'Ondo',
  OG: 'Ogun', OS: 'Osun', OY: 'Oyo', PL: 'Plateau', RV: 'Rivers',
  KB: 'Kebbi', SO: 'Sokoto', TR: 'Taraba', YB: 'Yobe', ZF: 'Zamfara',
  FCT: 'Federal Capital Territory',
};

const ROW_START = /^\s*\d+\s+([A-Z]{2,3}\/\d{4}\/P)\s{2,}/;

function hasSecondaryLevel(line) {
  return line.split(/\s{2,}/).some((field) => /^Secondary$/i.test(field.trim()));
}

function addRecordKeys(rows) {
  const occurrenceCount = new Map();
  const seenRecords = new Set();
  const keyedRows = new Map();
  for (const row of rows) {
    const signature = JSON.stringify(row);
    if (seenRecords.has(signature)) continue;
    seenRecords.add(signature);

    const occurrence = occurrenceCount.get(row.hcp_code) || 0;
    occurrenceCount.set(row.hcp_code, occurrence + 1);
    const key = occurrence === 0
      ? `2024:${row.hcp_code}`
      : `2024:${row.hcp_code}:${createHash('sha256').update(signature).digest('hex')}`;
    keyedRows.set(key, { ...row, record_key: key });
  }
  return [...keyedRows.values()];
}

function parseRegistryText(text) {
  const rows = [];
  let current = null;

  for (const line of text.split(/\r?\n/)) {
    const match = line.match(ROW_START);
    if (match) {
      const code = match[1];
      const prefix = code.split('/')[0];
      const remainder = line.slice(match.index + match[0].length);
      const levelMatches = [...remainder.matchAll(/\bPrimary(?:\s+and\s+Secondary)?\b/gi)];
      const levelMatch = levelMatches.at(-1);
      const fields = (levelMatch ? remainder.slice(0, levelMatch.index) : remainder)
        .trim().split(/\s{2,}/).map((field) => field.trim()).filter(Boolean);
      const level = levelMatch?.[0] || null;
      current = {
        hcp_code: code,
        name: fields[0] || '',
        address: fields.length > 1 ? fields.slice(1).join(' ').slice(0, 500) : null,
        state: STATE_CODES[prefix] || null,
        service_level: level?.toLowerCase().includes('and') ? 'Primary and Secondary' : level ? 'Primary' : null,
        source_year: 2024,
      };
      if (current.service_level && hasSecondaryLevel(line)) current.service_level = 'Primary and Secondary';
      rows.push(current);
      continue;
    }

    if (current && line.trim()) {
      if (current.service_level && hasSecondaryLevel(line)) current.service_level = 'Primary and Secondary';
      const continuation = line.trim().split(/\s{2,}/)[0];
      if (continuation && !/^(?:S\/NO\.|HCPCODE|HCPNAME|ACTIVE\s+PRIMARY|Page\s+\d+)/i.test(continuation)) {
        current.address = [current.address, continuation].filter(Boolean).join(' ').slice(0, 500);
      }
    }
  }

  return rows.filter((row) => row.name);
}

module.exports = { STATE_CODES, addRecordKeys, parseRegistryText };
