'use strict';

const TYPE_RULES = [
  ['pharmacy', /\b(pharmacy|pharmacies|chemist|drug\s*store|drugstore)\b/i],
  ['laboratory', /\b(lab|laborator|diagnostic|x-ray|imaging|radiolog|pathology)\b/i],
  ['hospital', /\b(hospital|maternity)\b/i],
  ['clinic', /\b(clinics?|medical cent(?:er|re)|health cent(?:er|re)|health\s*care|doctor|physician|community health|medical practice|medical group|eye care|dental|optometrist|dentist)\b/i],
];

function classifyPlace(place) {
  const categories = [
    place.categoryName,
    ...(Array.isArray(place.categories) ? place.categories : []),
    place.title,
  ].filter(Boolean);

  for (const [type, pattern] of TYPE_RULES) {
    if (categories.some((category) => pattern.test(category))) return type;
  }
  return null;
}

function formatOpeningHours(hours) {
  if (!Array.isArray(hours)) return null;
  const summary = hours
    .filter((entry) => entry && entry.day && entry.hours)
    .map((entry) => `${entry.day}: ${entry.hours}`)
    .join('; ');
  return summary ? summary.slice(0, 500) : null;
}

function normalizePlace(place) {
  if (!place || typeof place !== 'object' || !place.title) return null;
  if (place.countryCode && place.countryCode.toUpperCase() !== 'NG') return null;
  if (place.permanentlyClosed || place.temporarilyClosed) return null;

  const lat = Number(place.location?.lat);
  const lng = Number(place.location?.lng);
  const id = place.placeId || place.cid || place.fid;
  const type = classifyPlace(place);
  if (!id || !type || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;

  return {
    osm_id: `apify:${id}`,
    name: String(place.title).slice(0, 200),
    type,
    address: place.address ? String(place.address).slice(0, 500) : null,
    phone: place.phone || place.phoneUnformatted ? String(place.phone || place.phoneUnformatted).slice(0, 60) : null,
    opening_hours: formatOpeningHours(place.openingHours),
    emergency: false,
    is_verified: false,
    lat,
    lng,
    source: 'Google Maps (Apify)',
    city: place.city ? String(place.city).slice(0, 120) : null,
    state: place.state ? String(place.state).slice(0, 120) : null,
  };
}

function parseDataset(dataset) {
  if (!Array.isArray(dataset)) throw new TypeError('Expected the Apify dataset to be a JSON array.');
  const rows = dataset.map(normalizePlace).filter(Boolean);
  return { rows, skipped: dataset.length - rows.length };
}

module.exports = { classifyPlace, formatOpeningHours, normalizePlace, parseDataset };
