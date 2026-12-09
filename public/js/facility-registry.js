'use strict';

const queryInput = document.querySelector('#query');
const stateSelect = document.querySelector('#state');
const lgaInput = document.querySelector('#lga');
const serviceLevelSelect = document.querySelector('#serviceLevel');
const recordsBody = document.querySelector('#records');
const summary = document.querySelector('#summary');
const pageLabel = document.querySelector('#pageLabel');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const themeToggle = document.querySelector('#themeToggle');
const limit = 25;
let page = 1;
let total = 0;
let statesLoaded = false;
let requestController = null;
let searchTimer = null;
let source = 'hfr';

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
}

function initTheme() {
  const savedTheme = localStorage.getItem('kemist-theme');
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  setTheme(savedTheme || systemTheme);
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = value || '';
  return element.innerHTML;
}

async function loadRegistry() {
  requestController?.abort();
  requestController = new AbortController();
  summary.textContent = 'Loading registry…';
  recordsBody.innerHTML = '<tr><td colspan="7">Loading…</td></tr>';
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (queryInput.value.trim()) params.set('q', queryInput.value.trim());
  if (stateSelect.value) params.set('state', stateSelect.value);
  if (lgaInput.value.trim()) params.set('lga', lgaInput.value.trim());
  if (serviceLevelSelect.value) params.set('service_level', serviceLevelSelect.value);
  params.set('source', source);

  try {
    const response = await fetch(`/api/registry/healthcare?${params}`, { signal: requestController.signal });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    const data = payload.data;
    total = data.total;
    if (!statesLoaded) {
      for (const state of data.states) {
        const option = document.createElement('option');
        option.value = state;
        option.textContent = state;
        stateSelect.append(option);
      }
      statesLoaded = true;
    }

    recordsBody.innerHTML = data.records.map((record) => `
      <tr>
        <td>${escapeHtml(record.name)}</td>
        <td><code>${escapeHtml(record.hcp_code)}</code></td>
        <td>${escapeHtml(record.state || '—')}</td>
        <td>${escapeHtml(record.lga || '—')}</td>
        <td>${escapeHtml(record.address || '—')}</td>
        <td>${escapeHtml(record.service_level || '—')}</td>
        <td>${escapeHtml(record.operational_status || record.registration_status || '—')}</td>
      </tr>
    `).join('') || '<tr><td colspan="7">No facilities match these filters.</td></tr>';

    const start = total ? (page - 1) * limit + 1 : 0;
    const end = Math.min(page * limit, total);
    summary.textContent = `${start.toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()} registry entries · ${source === 'hfr' ? 'current HFR source' : '2024 snapshot'}`;
    pageLabel.textContent = `Page ${page} of ${Math.max(1, Math.ceil(total / limit))}`;
    previous.disabled = page <= 1;
    next.disabled = page * limit >= total;
  } catch (error) {
    if (error.name === 'AbortError') return;
    summary.textContent = `Could not load the registry: ${error.message}`;
    recordsBody.innerHTML = '<tr><td colspan="7">Registry data is temporarily unavailable.</td></tr>';
    previous.disabled = true;
    next.disabled = true;
  }
}

function searchNow() {
  clearTimeout(searchTimer);
  page = 1;
  loadRegistry();
}

function searchAsYouType() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchNow, 300);
}

document.querySelector('#searchButton').addEventListener('click', searchNow);
themeToggle.addEventListener('click', () => {
  const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('kemist-theme', nextTheme);
  setTheme(nextTheme);
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  if (!localStorage.getItem('kemist-theme')) setTheme(event.matches ? 'dark' : 'light');
});
queryInput.addEventListener('input', searchAsYouType);
lgaInput.addEventListener('input', searchAsYouType);
queryInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') searchNow(); });
lgaInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') searchNow(); });
stateSelect.addEventListener('change', searchNow);
serviceLevelSelect.addEventListener('change', searchNow);
for (const button of document.querySelectorAll('[data-source]')) {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-source]').forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    source = button.dataset.source;
    searchNow();
  });
}
previous.addEventListener('click', () => { page--; loadRegistry(); });
next.addEventListener('click', () => { page++; loadRegistry(); });

initTheme();
loadRegistry();
