'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');

test('approving a submitted pack image adds it to the public drug image records', async () => {
  const drugId = '123e4567-e89b-12d3-a456-426614174000';
  let candidate = {
    id: 41,
    drug_id: drugId,
    download_path: 'medicine-reports/123e4567-e89b-12d3-a456-426614174001.jpg',
    status: 'pending',
  };
  let insertedImage = null;
  const store = {
    mode: 'supabase',
    client: {
      from(table) {
        let operation = 'select';
        let payload;
        const query = {
          select() { return this; },
          eq() { return this; },
          insert(row) { operation = 'insert'; payload = row; return this; },
          update(row) { operation = 'update'; payload = row; return this; },
          async maybeSingle() {
            if (table !== 'image_candidates') throw new Error(`Unexpected table: ${table}`);
            if (operation === 'select') return { data: candidate, error: null };
            candidate = { ...candidate, ...payload };
            return { data: candidate, error: null };
          },
          async single() {
            assert.equal(table, 'drug_images');
            insertedImage = payload;
            return { data: { id: 'approved-image-id' }, error: null };
          },
        };
        return query;
      },
    },
  };

  const previousToken = process.env.ADMIN_API_TOKEN;
  process.env.ADMIN_API_TOKEN = 'test-admin-token';
  const storePath = require.resolve('../src/db');
  const authPath = require.resolve('../src/middleware/adminAuth');
  const routePath = require.resolve('../src/routes/admin');
  const previousStore = require.cache[storePath];
  const previousAuth = require.cache[authPath];
  const previousRoute = require.cache[routePath];
  require.cache[storePath] = { id: storePath, filename: storePath, loaded: true, exports: store };
  delete require.cache[authPath];
  delete require.cache[routePath];

  const router = require(routePath);
  const app = express();
  app.use(express.json());
  app.use('/api/admin', router);
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, () => resolve(listeningServer));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/images/candidates/41`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': 'test-admin-token' },
      body: JSON.stringify({ status: 'approved' }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.status, 'approved');
    assert.equal(body.data.approved_image_id, 'approved-image-id');
    assert.equal(insertedImage.drug_id, drugId);
    assert.equal(insertedImage.storage_path, candidate.download_path);
    assert.equal(insertedImage.status, 'approved');
    assert.equal(insertedImage.uploaded_by, 'user');
  } finally {
    await new Promise(resolve => server.close(resolve));
    delete require.cache[routePath];
    delete require.cache[authPath];
    if (previousRoute) require.cache[routePath] = previousRoute;
    if (previousAuth) require.cache[authPath] = previousAuth;
    if (previousStore) require.cache[storePath] = previousStore;
    else delete require.cache[storePath];
    if (previousToken === undefined) delete process.env.ADMIN_API_TOKEN;
    else process.env.ADMIN_API_TOKEN = previousToken;
  }
});
