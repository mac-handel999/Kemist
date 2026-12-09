'use strict';
require('dotenv').config();

const { startJob } = require('../src/lib/jobrun');
const { CATEGORY_ENDPOINTS, extractPage, normalizeRow } = require('../src/lib/hfr');

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const maxPagesArg = args.find((arg) => arg.startsWith('--max-pages='));
const maxPages = maxPagesArg ? Number(maxPagesArg.split('=')[1]) : null;
const perPage = 50;
const baseUrl = (process.env.HFR_BASE_URL || 'https://backend.hfr.fmohconnect.gov.ng/api/v1').replace(/\/$/, '');
const apiKey = process.env.HFR_API_KEY;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchPage(endpoint, page) {
  const url = new URL(`${baseUrl}/${endpoint}`);
  url.searchParams.set('page', String(page));
  url.searchParams.set('per_page', String(perPage));
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(url, {
      headers: {
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(60000),
    });
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('Retry-After')) || (2 ** attempt) * 60;
      if (attempt < 3) {
        console.warn(`HFR rate limit reached; retrying in ${retryAfter} seconds.`);
        await sleep(retryAfter * 1000);
        continue;
      }
      throw new Error(`HFR rate limit exceeded; retry after ${retryAfter} seconds.`);
    }
    if (!response.ok) {
      let detail = '';
      try {
        detail = JSON.stringify(await response.json());
      } catch (_) {
        detail = await response.text();
      }
      throw new Error(`HFR ${endpoint} returned ${response.status}: ${detail.slice(0, 300)}`);
    }
    return response.json();
  }
}

async function main() {
  if (!apiKey) throw new Error('HFR_API_KEY is required. Request it from the HFR API documentation.');

  const store = dry ? null : require('../src/db');
  if (!dry && (!store || store.mode !== 'supabase')) {
    throw new Error('Supabase is required. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }

  const job = dry ? null : await startJob('sync-hfr');
  const rows = new Map();
  let seen = 0;
  let rejected = 0;
  let errors = 0;

  try {
    for (const registry of CATEGORY_ENDPOINTS) {
      for (let page = 1; !maxPages || page <= maxPages; page++) {
        const payload = await fetchPage(registry.endpoint, page);
        const extracted = extractPage(payload);
        seen += extracted.rows.length;
        for (const raw of extracted.rows) {
          const row = normalizeRow(raw, registry.category, registry.prefix);
          if (!row) {
            rejected++;
            continue;
          }
          rows.set(row.hcp_code, row);
        }
        console.log(`Fetched ${registry.endpoint}: page ${page}, ${extracted.rows.length} records`);

        const meta = extracted.meta;
        const lastPage = Number(meta?.last_page);
        if (Number.isFinite(lastPage) && lastPage > 0) {
          if (page >= lastPage) break;
        } else if (extracted.rows.length < perPage) {
          break;
        }
        await sleep(1100);
      }
    }

    const list = [...rows.values()];
    if (dry) {
      console.log(`HFR dry run: ${list.length} unique valid records, ${seen} seen, ${rejected} rejected.`);
      console.log(JSON.stringify(list.slice(0, 3), null, 2));
      return;
    }

    let saved = 0;
    for (let i = 0; i < list.length; i += 500) {
      const chunk = list.slice(i, i + 500);
      const { error } = await store.client
        .from('healthcare_registry')
        .upsert(chunk, { onConflict: 'record_key' });
      if (error) {
        errors++;
        console.error(`HFR batch ${i / 500 + 1} failed: ${error.message}`);
        continue;
      }
      saved += chunk.length;
    }

    const status = errors === 0 ? (rejected ? 'partial' : 'success') : (saved ? 'partial' : 'failed');
    await job.finish(status, {
      records_seen: seen,
      records_saved: saved,
      errors: errors + rejected,
      details: { categories: CATEGORY_ENDPOINTS.map((item) => item.category), rejected },
    });
    console.log(`HFR sync complete: ${status}. Saved ${saved}, rejected ${rejected}, batch errors ${errors}.`);
    if (status === 'failed') process.exitCode = 1;
  } catch (error) {
    if (job) await job.finish('failed', { records_seen: seen, records_saved: 0, errors: errors + 1, details: { rejected } }, error.message);
    throw error;
  }
}

main().catch((error) => {
  console.error(`HFR sync failed: ${error.message}`);
  process.exitCode = 1;
});
