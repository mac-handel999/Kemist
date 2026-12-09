'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');

test('medicine report uploads are stored as pending review candidates', async () => {
  const uploaded = [];
  const candidates = [];
  const reports = [];
  const store = {
    mode: 'supabase',
    async getDrug(id) { return { id }; },
    async findByNrn() { return []; },
    async insertMedicineReport(report) {
      reports.push(report);
      return { id: 'report-id' };
    },
    client: {
      storage: {
        from(bucket) {
          return {
            async upload(path, buffer, options) {
              uploaded.push({ bucket, path, buffer, options });
              return { error: null };
            },
            getPublicUrl(path) {
              return { data: { publicUrl: `https://storage.example/${bucket}/${path}` } };
            },
            async remove(paths) {
              uploaded.splice(0, uploaded.length, ...uploaded.filter(item => !paths.includes(item.path)));
              return { error: null };
            },
          };
        },
      },
      from(table) {
        return {
          async insert(rows) {
            assert.equal(table, 'image_candidates');
            candidates.push(...rows);
            return { error: null };
          },
        };
      },
    },
  };
  const storePath = require.resolve('../src/db');
  const routePath = require.resolve('../src/routes/medicine-reports');
  const previousStore = require.cache[storePath];
  const previousRoute = require.cache[routePath];
  require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: store };
  delete require.cache[routePath];

  const router = require(routePath);
  const app = express();
  app.use('/api/medicine-reports', router);
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, () => resolve(listeningServer));
  });

  try {
    const form = new FormData();
    form.append('report_type', 'suspected_fake');
    form.append('product_name', 'Sample medicine');
    form.append('drug_id', '123e4567-e89b-12d3-a456-426614174000');
    form.append('details', 'The printing on the pack looks unusual.');
    form.append('image_consent', 'yes');
    form.append('images', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0x00])], { type: 'image/jpeg' }), 'pack.jpg');

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/medicine-reports`, {
      method: 'POST',
      body: form,
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.image_count, 1);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].images.length, 1);
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].drug_id, '123e4567-e89b-12d3-a456-426614174000');
    assert.equal(candidates[0].status, 'pending');
    assert.match(candidates[0].download_path, /^medicine-reports\/[0-9a-f-]+\.jpg$/);
    assert.equal(uploaded[0].bucket, 'drug-images');
  } finally {
    await new Promise(resolve => server.close(resolve));
    delete require.cache[routePath];
    if (previousRoute) require.cache[routePath] = previousRoute;
    if (previousStore) require.cache[storePath] = previousStore;
    else delete require.cache[storePath];
  }
});
