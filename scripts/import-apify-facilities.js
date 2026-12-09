'use strict';
require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { parseDataset } = require('../src/lib/apify-facilities');

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith('--')) || 'dataset_crawler-google-places_2026-12-07_11-56-39-838.json';
  const dryRun = args.includes('--dry');
  const dataset = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const { rows, skipped } = parseDataset(dataset);
  console.log(`Parsed ${rows.length} health facilities; skipped ${skipped} non-health, closed, or invalid listings.`);
  console.log(`Facility types: ${JSON.stringify(rows.reduce((counts, row) => {
    counts[row.type] = (counts[row.type] || 0) + 1;
    return counts;
  }, {}))}`);

  if (dryRun) return;
  if (!process.env.SUPABASE_URL || !(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to import facility data.');
  }
  const store = require('../src/db');
  const { startJob } = require('../src/lib/jobrun');
  if (store.mode !== 'supabase') throw new Error('Supabase is required to persist facility data.');

  const job = await startJob('import-apify-facilities');
  try {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await store.client
        .from('facilities')
        .upsert(rows.slice(i, i + 500), { onConflict: 'osm_id' });
      if (error) throw new Error(`Facility import failed: ${error.message}`);
    }
    await job.finish('success', {
      records_seen: dataset.length,
      records_saved: rows.length,
      errors: skipped,
      details: { skipped },
    });
    console.log(`Imported ${rows.length} facilities into Supabase.`);
  } catch (error) {
    await job.finish('failed', { records_seen: dataset.length, records_saved: 0, errors: 1 }, error.message);
    throw error;
  }
}

main().catch((error) => {
  console.error(`Apify facility import failed: ${error.message}`);
  process.exitCode = 1;
});
