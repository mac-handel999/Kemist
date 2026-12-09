'use strict';

const express = require('express');
const store = require('../db');
const { STATE_CODES } = require('../lib/facility-registry');

const router = express.Router();
const STATES = [...new Set(Object.values(STATE_CODES))].sort((a, b) => a.localeCompare(b));

router.get('/healthcare', async (req, res, next) => {
  try {
    if (store.mode !== 'supabase') {
      return res.json({ success: true, data: { records: [], total: 0, page: 1, limit: 25, states: STATES } });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
    const queryText = String(req.query.q || '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().slice(0, 100);
    const state = String(req.query.state || '').trim();
    const lga = String(req.query.lga || '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().slice(0, 100);
    const serviceLevel = String(req.query.service_level || '').trim();
    const source = String(req.query.source || '').trim();
    const serviceLevels = ['Primary', 'Secondary', 'Tertiary'];
    if (state && !STATES.includes(state)) return res.status(400).json({ error: 'Unknown state.' });
    if (serviceLevel && !serviceLevels.includes(serviceLevel)) {
      return res.status(400).json({ error: 'Unknown facility level.' });
    }

    let query = store.client
      .from('healthcare_registry')
      .select('hcp_code,hfr_id,name,address,state,lga,ward,service_level,facility_category,operational_status,registration_status,license_status,accreditation_status,lat,lng,verification_source,source_year,fetched_at', { count: 'exact' })
      .order('state', { ascending: true })
      .order('name', { ascending: true })
      .range((page - 1) * limit, page * limit - 1);
    if (state) query = query.eq('state', state);
    if (lga) query = query.ilike('lga', `%${lga}%`);
    if (source === 'hfr') query = query.not('hfr_id', 'is', null);
    if (source === '2024') query = query.is('hfr_id', null);
    if (serviceLevel === 'Primary') query = query.in('service_level', ['Primary', 'Primary and Secondary']);
    else if (serviceLevel === 'Secondary') query = query.in('service_level', ['Secondary', 'Primary and Secondary']);
    else if (serviceLevel) query = query.eq('service_level', serviceLevel);
    if (queryText) query = query.or(`name.ilike.%${queryText}%,address.ilike.%${queryText}%,hcp_code.ilike.%${queryText}%`);

    const { data, count, error } = await query;
    if (error) throw error;
    res.json({
      success: true,
      data: { records: data || [], total: count || 0, page, limit, states: STATES, sourceYear: 2024 },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
