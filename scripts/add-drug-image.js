'use strict';
/**
 * Upload drug pack images to Kemist.
 *
 * Usage:
 *   npm run images:add -- --nrn A4-7559 --file ./pack.jpg --kind pack --licence owner-supplied --by manufacturer --credit "Emzor"
 *   npm run images:add -- --folder ./images                          # each file named <NRN>.jpg (e.g. A4-7559.jpg)
 *
 * If several records share the NRN, add --id <drug uuid> to pick one.
 */
require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');
const { nrnKey } = require('../src/lib/helpers');
const { MAX_DRUG_IMAGE_SIZE, detectDrugImage } = require('../src/lib/drug-image');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env'); process.exitCode = 1; process.exit(); }
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const BUCKET = 'drug-images';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opts = (n) => args.flatMap((a, i) => (a === `--${n}` && args[i + 1] ? [args[i + 1]] : []));
const opt = (n, d = null) => opts(n)[0] ?? d;

async function uploadOne(filePath, drugId, kind, licence, by, credit) {
  const buf = fs.readFileSync(filePath);
  if (buf.length > MAX_DRUG_IMAGE_SIZE) throw new Error(`File too large: ${buf.length} bytes (max ${MAX_DRUG_IMAGE_SIZE})`);
  const image = detectDrugImage(buf);
  if (!image) throw new Error('Unsupported file type (only JPEG, PNG, WebP)');
  const { extension: ext, mimeType: mime } = image;

  const storagePath = `${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await db.storage.from(BUCKET).upload(storagePath, buf, { contentType: mime, upsert: false });
  if (upErr) throw new Error(`Storage upload failed: ${upErr.message}`);

  const { error: insErr } = await db.from('drug_images').insert({
    drug_id: drugId,
    storage_path: storagePath,
    kind,
    licence,
    uploaded_by: by,
    credit,
    status: 'approved',
  });
  if (insErr) {
    await db.storage.from(BUCKET).remove([storagePath]);
    throw new Error(`DB insert failed: ${insErr.message}`);
  }
  const { data } = db.storage.from(BUCKET).getPublicUrl(storagePath);
  console.log(`  ✓ Uploaded ${path.basename(filePath)} -> ${data.publicUrl}`);
  return data.publicUrl;
}

async function findDrugByNrn(nrn, explicitId) {
  const key = nrnKey(nrn);
  const { data: rows, error } = await db.from('drugs').select('id, name, nrn').eq('nrn_key', key);
  if (error) throw new Error(`findByNrn: ${error.message}`);
  if (!rows.length) throw new Error(`No drug found with NRN ${nrn}`);
  if (rows.length > 1 && !explicitId) {
    console.error(`Multiple drugs share NRN ${nrn}:`);
    rows.forEach(r => console.error(`  ${r.id}  ${r.name}  (NRN: ${r.nrn})`));
    throw new Error('Use --id <uuid> to pick one');
  }
  if (explicitId) {
    const match = rows.find(r => r.id === explicitId);
    if (!match) throw new Error(`No drug with id ${explicitId} for NRN ${nrn}`);
    return match;
  }
  return rows[0];
}

async function main() {
  const folder = opt('folder');
  const nrn = opt('nrn');
  const file = opt('file');
  const id = opt('id');
  const kind = opt('kind', 'pack');
  const licence = opt('licence', 'owner-supplied');
  const by = opt('by', 'owner');
  const credit = opt('credit', '');

  if (folder) {
    if (!fs.existsSync(folder)) { console.error(`Folder not found: ${folder}`); process.exitCode = 1; return; }
    const files = fs.readdirSync(folder).filter(f => /\.(jpe?g|png|webp)$/i.test(f));
    if (!files.length) { console.error('No image files found in folder'); process.exitCode = 1; return; }
    console.log(`Found ${files.length} image(s) in ${folder}`);
    let ok = 0, fail = 0;
    for (const f of files) {
      const nrnFromFile = path.parse(f).name;
      try {
        const drug = await findDrugByNrn(nrnFromFile);
        await uploadOne(path.join(folder, f), drug.id, kind, licence, by, credit || drug.name);
        ok++;
      } catch (e) {
        console.error(`  ✗ ${f}: ${e.message}`);
        fail++;
      }
    }
    console.log(`\nDone. Uploaded: ${ok}. Failed: ${fail}.`);
    return;
  }

  if (!nrn || !file) { console.error('Usage: --nrn <NRN> --file <path> [--kind pack|front|back|blister|label] [--licence owner-supplied] [--by owner|manufacturer|pharmacy|user] [--credit "text"] [--id <uuid>]'); process.exitCode = 1; return; }
  if (!fs.existsSync(file)) { console.error(`File not found: ${file}`); process.exitCode = 1; return; }

  try {
    const drug = await findDrugByNrn(nrn, id);
    console.log(`Drug: ${drug.name} (${drug.nrn})`);
    await uploadOne(file, drug.id, kind, licence, by, credit);
    console.log('Done.');
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
  }
}

main().catch(e => { console.error('Fatal:', e.message); process.exitCode = 1; });