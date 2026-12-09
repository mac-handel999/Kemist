'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getWorkflowRuns } = require('../src/lib/github-actions');

test('GitHub Actions runs include failed step names for the dashboard', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/actions/runs?per_page=20')) {
      return { ok: true, json: async () => ({ workflow_runs: [{
        id: 12, run_number: 4, name: 'Sync', status: 'completed', conclusion: 'failure',
        event: 'schedule', head_branch: 'main', created_at: '2026-01-01', updated_at: '2026-01-01',
        html_url: 'https://github.com/mac-handel999/Kemist/actions/runs/12',
      }] }) };
    }
    return { ok: true, json: async () => ({ jobs: [{
      name: 'sync-news', status: 'completed', conclusion: 'failure',
      html_url: 'https://github.com/mac-handel999/Kemist/actions/runs/12/job/5',
      steps: [{ name: 'Sync news', conclusion: 'failure' }],
    }] }) };
  };

  const result = await getWorkflowRuns({ repository: 'mac-handel999/Kemist', token: 'read-token', fetchImpl });
  assert.equal(result.runs[0].jobs[0].failedSteps[0], 'Sync news');
  assert.equal(result.authenticated, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer read-token');
});

test('GitHub API errors are surfaced rather than shown as empty results', async () => {
  await assert.rejects(
    getWorkflowRuns({ repository: 'mac-handel999/Kemist', fetchImpl: async () => ({ ok: false, status: 403 }) }),
    /returned 403/,
  );
});
