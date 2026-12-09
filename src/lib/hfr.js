'use strict';

const CATEGORY_ENDPOINTS = [
  { category: 'hospital_clinic', endpoint: 'facilities', prefix: 'hosp' },
  { category: 'pharmacy', endpoint: 'pharmacies', prefix: 'pharm' },
  { category: 'laboratory', endpoint: 'laboratories', prefix: 'lab' },
  { category: 'imaging', endpoint: 'imaging', prefix: 'img' },
];

function first(record, ...keys) {
  for (const key of keys) {
    const value = record?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function nestedName(record, key) {
  const value = first(record, key);
  if (typeof value === 'object' && value !== null) return first(value, 'name', 'title', 'label');
  return value ? String(value) : null;
}

function normalizeText(value, max = 500) {
  return value == null ? null : String(value).trim().slice(0, max) || null;
}

function normalizeRow(record, category, prefix) {
  if (!record || typeof record !== 'object') return null;
  const id = first(record, 'id', 'facility_id', 'premises_id', 'uuid');
  const name = normalizeText(first(record, 'name', 'facility_name', 'premises_name', 'title'), 200);
  if (!id || !name) return null;

  const state = nestedName(record, 'state') || nestedName(record, 'state_info');
  const lga = nestedName(record, 'lga') || nestedName(record, 'local_government_area') ||
    nestedName(record, 'lga_info');
  const ward = nestedName(record, 'ward') || nestedName(record, 'ward_info');
  const address = normalizeText(first(record, 'address', 'physical_address', 'full_address', 'address_text'), 500);
  const latValue = first(record, 'lat', 'latitude') ??
    record.location?.coordinates?.[1] ?? record.location?.latitude;
  const lngValue = first(record, 'lng', 'longitude') ??
    record.location?.coordinates?.[0] ?? record.location?.longitude;
  const lat = Number(latValue);
  const lng = Number(lngValue);

  const servicesRaw = first(record, 'services', 'health_services');
  const services = Array.isArray(servicesRaw)
    ? servicesRaw.map((service) => typeof service === 'object'
      ? normalizeText(first(service, 'name', 'title', 'service_name'), 120)
      : normalizeText(service, 120)).filter(Boolean)
    : [];

  return {
    record_key: `hfr-${prefix}-${id}`,
    hcp_code: `HFR-${prefix}-${id}`,
    hfr_id: `hfr-${prefix}-${id}`,
    name,
    address,
    state: normalizeText(state, 120),
    lga: normalizeText(lga, 120),
    ward: normalizeText(ward, 120),
    service_level: normalizeText(nestedName(record, 'facility_level') || nestedName(record, 'level_of_care'), 120),
    facility_category: category,
    ownership: normalizeText(nestedName(record, 'ownership') || nestedName(record, 'ownership_type'), 120),
    operational_status: normalizeText(nestedName(record, 'operational_status'), 120),
    registration_status: normalizeText(nestedName(record, 'registration_status'), 120),
    license_status: normalizeText(nestedName(record, 'license_status'), 120),
    accreditation_status: normalizeText(nestedName(record, 'accreditation_status'), 120),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    services: [...new Set(services)],
    verification_source: 'National Health Facility Registry (NHFR)',
    source_year: null,
    fetched_at: new Date().toISOString(),
  };
}

function extractPage(payload) {
  if (Array.isArray(payload)) return { rows: payload, meta: null };
  for (const key of ['data', 'items', 'results', 'records', 'facilities', 'pharmacies', 'laboratories', 'imaging']) {
    if (Array.isArray(payload?.[key])) return { rows: payload[key], meta: payload.meta || payload.pagination || null };
  }
  if (Array.isArray(payload?.data?.data)) return { rows: payload.data.data, meta: payload.data.meta || payload.meta || null };
  throw new TypeError('HFR returned an unexpected JSON shape.');
}

function pageComplete(meta, page, rowsLength) {
  if (!meta) return rowsLength > 0;
  const total = Number(meta.total ?? meta.count);
  const perPage = Number(meta.per_page ?? meta.limit);
  const lastPage = Number(meta.last_page);
  if (Number.isFinite(lastPage) && lastPage > 0) return page >= lastPage;
  if (Number.isFinite(perPage) && perPage > 0) return rowsLength >= perPage;
  if (Number.isFinite(total)) {
    const offset = page * perPage;
    return offset >= total;
  }
  return false;
}

module.exports = { CATEGORY_ENDPOINTS, extractPage, normalizeRow, pageComplete };
