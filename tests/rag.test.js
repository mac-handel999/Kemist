'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const ragPath = require.resolve('../src/lib/rag');
const fixtureDrug = {
  id: 'drug-1',
  product_name: 'Paracetamol 500 mg',
  nrn: 'A4-7559',
  status: 'Registered',
  active_ingredients: 'Paracetamol',
};
const fixtureLabel = {
  ingredient_key: 'paracetamol',
  ingredient_label: 'Paracetamol',
  indications: 'Pain relief',
};
const fixtureNews = {
  id: 'news-1',
  title: 'Paracetamol medicine safety update',
  snippet: 'A report about a medicine safety update.',
  publisher: 'Example Health News',
  url: 'https://example.test/medicine-safety',
};
const fixtureStore = {
  findByNrn: async () => [],
  searchDrugs: async () => [fixtureDrug],
};
const moduleStubs = new Map([
  ['../db', fixtureStore],
  ['../db/clinical', {
    getByIngredient: async (key) => key === 'paracetamol' ? [fixtureLabel] : [],
  }],
  ['../db/alerts', {
    byNrnKey: async () => [],
    list: async () => [],
  }],
  ['../db/news', {
    list: async () => [fixtureNews],
  }],
]);

const originalLoad = Module._load;
let retrieve;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === ragPath && moduleStubs.has(request)) return moduleStubs.get(request);
  return originalLoad.call(this, request, parent, isMain);
};
try {
  ({ retrieve } = require('../src/lib/rag'));
} finally {
  Module._load = originalLoad;
}

const assistantPath = require.resolve('../src/lib/assistant');
Module._load = function (request, parent, isMain) {
  if (parent?.filename === assistantPath && request === './rag') return { retrieve: async () => ({ sources: [], flags: {} }) };
  return originalLoad.call(this, request, parent, isMain);
};
let assistant;
try {
  assistant = require('../src/lib/assistant');
} finally {
  Module._load = originalLoad;
}

test('retrieves drug, clinical label, and news records with citation links', async () => {
  const { sources } = await retrieve('What is paracetamol?');
  assert.ok(sources.some((source) => source.kind === 'drug' && source.link === '#/drug/drug-1'));
  assert.ok(sources.some((source) => source.kind === 'label' && /Pain relief/.test(source.text)));
  assert.ok(sources.some((source) => source.kind === 'news' && source.link === fixtureNews.url && source.external));
  assert.deepEqual(sources.map((source, i) => source.id), sources.map((_, i) => `S${i + 1}`));
});

test('keeps short medicine abbreviations searchable', () => {
  const { tokens } = require('../src/lib/rag');
  assert.deepEqual(tokens('HIV and TB'), ['hiv', 'tb']);
});

test('surfaces database retrieval failures instead of reporting no matching data', async () => {
  const searchDrugs = fixtureStore.searchDrugs;
  fixtureStore.searchDrugs = async () => { throw new Error('database unavailable'); };
  try {
    await assert.rejects(retrieve('paracetamol'), /database unavailable/);
  } finally {
    fixtureStore.searchDrugs = searchDrugs;
  }
});

test('accepts only model answers that cite retrieved source IDs', async () => {
  const sources = [{ id: 'S1', kind: 'drug', title: 'Paracetamol', link: '#/drug/1', text: 'Product: Paracetamol' }];
  assert.equal(assistant.hasValidCitations('The record lists paracetamol [S1].', sources), true);
  assert.equal(assistant.hasValidCitations('The record lists paracetamol [S2].', sources), false);
  assert.equal(assistant.hasValidCitations('The record lists paracetamol.', sources), false);

  const retrieveFixture = async () => ({ sources, flags: {} });
  const uncited = await assistant.handle({ message: 'Tell me about paracetamol' }, {
    retrieve: retrieveFixture,
    llm: async () => 'It is used for pain.',
  });
  assert.equal(uncited.mode, 'retrieval-only');

  const cited = await assistant.handle({ message: 'Tell me about paracetamol' }, {
    retrieve: retrieveFixture,
    llm: async () => 'The record lists paracetamol [S1].',
  });
  assert.equal(cited.mode, 'ai');
});

test('greeting directs nearby-facility queries to the location-aware page', async () => {
  const greeting = await assistant.handle({ message: 'hello' });
  assert.match(greeting.answer, /KEMIST AI/);
  assert.match(greeting.answer, /Nigerian medicine-information web app/i);
  assert.match(greeting.answer, /NAFDAC registration records/i);
  assert.match(greeting.answer, /cite the records/i);
  assert.match(greeting.answer, /location-based searches/i);
  assert.match(greeting.answer, /FABIAN CODES HQ/);
  assert.ok(assistant.GREETING.test('👋'));
  assert.ok(assistant.GREETING.test('thank you so much 🙏'));
  assert.ok(assistant.GREETING.test('who developed this app?'));
  assert.ok(assistant.GREETING.test('what is Kemist AI?'));
  assert.ok(!assistant.GREETING.test('hello, what is paracetamol used for?'));
});
