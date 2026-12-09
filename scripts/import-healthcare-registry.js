'use strict';
require('dotenv').config();

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { addRecordKeys, parseRegistryText } = require('../src/lib/facility-registry');

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith('--')) || 'ACTIVE-HEALTHCARE-FACILITIES-JANUARY-2024.pdf';
  const dryRun = args.includes('--dry');
  const pdfPath = path.resolve(file);
  if (!fs.existsSync(pdfPath)) throw new Error(`PDF not found: ${pdfPath}`);

  const text = execFileSync('pdftotext', ['-layout', '-nopgbrk', pdfPath, '-'], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const parsedRows = parseRegistryText(text);
  const rows = addRecordKeys(parsedRows);
  if (!rows.length) throw new Error('No facility rows were parsed from the PDF.');
  console.log(`Parsed ${rows.length} unique registry entries from the 2024 PDF (${parsedRows.length - rows.length} exact duplicates removed; repeated HCP codes are retained).`);

  if (dryRun) return;
  if (!process.env.SUPABASE_URL || !(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to import registry data.');
  }
  const store = require('../src/db');
  const { startJob } = require('../src/lib/jobrun');
  if (store.mode !== 'supabase') throw new Error('Supabase is required to persist registry data.');

  const job = await startJob('import-healthcare-registry');
  try {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await store.client
        .from('healthcare_registry')
        .upsert(rows.slice(i, i + 500), { onConflict: 'record_key' });
      if (error) throw new Error(`Registry import failed: ${error.message}`);
    }
    await job.finish('success', { records_seen: rows.length, records_saved: rows.length });
    console.log(`Imported ${rows.length} registry entries into Supabase.`);
  } catch (error) {
    await job.finish('failed', { records_seen: rows.length, records_saved: 0, errors: 1 }, error.message);
    throw error;
  }
}

main().catch((error) => {
  console.error(`Healthcare registry import failed: ${error.message}`);
  process.exitCode = 1;
});
