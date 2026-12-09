'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

test('overview renders the flat data envelope returned by the admin API', () => {
  const dom = new JSDOM(`
    <div id="statsGrid"></div>
    <table><tbody id="overviewFacilityTypes"></tbody></table>
    <table><tbody id="overviewFacilityLocations"></tbody></table>
    <table id="recentJobsTable"><tbody></tbody></table>
    <canvas id="apiUsageChart"></canvas>
    <canvas id="jobStatusChart"></canvas>
    <div id="apiUsageLegend"></div>
    <div id="jobStatusLegend"></div>
    <input id="decisionApproved">
    <input id="decisionRejected">
    <div id="rejectionReasonDiv"></div>
  `, { url: 'https://kemist.example/admin/', runScripts: 'outside-only' });

  dom.window.localStorage.setItem('admin_token', 'test-token');
  dom.window.Chart = class {
    destroy() {}
  };
  const addEventListener = dom.window.document.addEventListener.bind(dom.window.document);
  dom.window.document.addEventListener = (type, ...args) => {
    if (type !== 'DOMContentLoaded') addEventListener(type, ...args);
  };

  const script = fs.readFileSync(path.join(__dirname, '../public/js/admin.js'), 'utf8');
  dom.window.eval(script);
  dom.window.renderOverview({
    pageVisitsToday: 14,
    pageVisits30d: 61,
    nafdacRecords: 100,
    openfdaRecords: 200,
    facilities: 300,
    medicineImages: 0,
    imageCandidatesPending: 0,
    coverageAreasDone: 0,
    coverageAreasPending: 0,
    coverageAreasFailed: 0,
    facilitiesByType: [],
    facilitiesByLocation: [],
    jobs: { successful: 0, failed: 0, running: 0, queued: 0, recentRuns: [] },
    apiUsage: {},
  });

  assert.equal(dom.window.document.querySelector('#statsGrid .stat-value').textContent, '14');
  assert.match(dom.window.document.querySelector('#statsGrid').textContent, /Visits Today/);
  dom.window.close();
});
