'use strict';
/**
 * Admin API routes for dashboard monitoring.
 * All routes require admin authentication.
 */

const express = require('express');
const { requireAdmin } = require('../middleware/adminAuth');
const store = require('../db');
const { getUsage } = require('../db/external');
const { getWorkflowRuns } = require('../lib/github-actions');

const router = express.Router();

// Apply admin auth to all routes
router.use(requireAdmin);

/**
 * GET /api/admin/overview
 * System overview statistics for dashboard cards
 */
router.get('/overview', async (req, res) => {
  try {
    const stats = {};
    
    if (store.mode === 'supabase') {
      const { data: medicineStats, error: medicineErr } = await store.client.rpc('admin_medicine_stats');
      if (medicineErr) throw medicineErr;
      const { data: facilityStats, error: facilityErr } = await store.client.rpc('admin_facility_stats');
      if (facilityErr) throw facilityErr;
      
      // Page visits (last 30 days)
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { count: visitCount, error: visitErr } = await store.client
        .from('analytics_events')
        .select('*', { count: 'exact', head: true })
        .gte('created_at', thirtyDaysAgo)
        .eq('event', 'page_view');
      // Today's visits
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const { count: todayVisits, error: todayErr } = await store.client
        .from('analytics_events')
        .select('*', { count: 'exact', head: true })
        .gte('created_at', today.toISOString())
        .eq('event', 'page_view');
      if (visitErr) throw visitErr;
      if (todayErr) throw todayErr;
      stats.pageVisits30d = visitCount || 0;
      stats.pageVisitsToday = todayVisits || 0;
      stats.totalUsers = null;
      stats.nafdacRecords = medicineStats.nafdac.total;
      stats.openfdaRecords = medicineStats.clinical.usFdaLabels;
      stats.facilities = facilityStats.total;
      stats.facilitiesByType = facilityStats.byType;
      stats.facilitiesByState = facilityStats.byState;
      stats.facilitiesByLocation = facilityStats.byLocation;
      
      const { count: imageCount, error: imgErr } = await store.client
        .from('drug_images')
        .select('*', { count: 'exact', head: true });
      if (imgErr) throw imgErr;
      stats.medicineImages = imageCount || 0;
      
      // Image candidates awaiting review
      const { count: candidateCount, error: candErr } = await store.client
        .from('image_candidates')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (candErr) throw candErr;
      stats.imageCandidatesPending = candidateCount || 0;
      
      // Coverage areas
      const { count: coverageTotal, error: covErr } = await store.client
        .from('coverage_areas')
        .select('*', { count: 'exact', head: true });
      if (covErr) throw covErr;
      stats.coverageAreasTotal = coverageTotal || 0;
      
      const { count: coverageDone, error: covDoneErr } = await store.client
        .from('coverage_areas')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'done');
      if (covDoneErr) throw covDoneErr;
      stats.coverageAreasDone = coverageDone || 0;
      
      const { count: coveragePending, error: covPendErr } = await store.client
        .from('coverage_areas')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (covPendErr) throw covPendErr;
      stats.coverageAreasPending = coveragePending || 0;
      
      const { count: coverageFailed, error: covFailErr } = await store.client
        .from('coverage_areas')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'failed');
      if (covFailErr) throw covFailErr;
      stats.coverageAreasFailed = coverageFailed || 0;
    } else {
      stats.totalUsers = null;
      stats.pageVisits30d = 0;
      stats.pageVisitsToday = 0;
      stats.nafdacRecords = 0;
      stats.openfdaRecords = 0;
      stats.facilities = 0;
      stats.facilitiesByType = [];
      stats.facilitiesByState = [];
      stats.facilitiesByLocation = [];
      stats.medicineImages = 0;
      stats.imageCandidatesPending = 0;
      stats.coverageAreasTotal = 0;
      stats.coverageAreasDone = 0;
      stats.coverageAreasPending = 0;
      stats.coverageAreasFailed = 0;
    }
    
    // Job statistics
    const jobStats = await getJobStats();
    stats.jobs = jobStats;
    
    // API usage
    const usage = await getUsageStats();
    stats.apiUsage = usage;
    
    res.json({ success: true, data: stats });
  } catch (e) {
    console.error('Admin overview error:', e);
    res.status(500).json({ error: 'Failed to fetch overview', details: e.message });
  }
});

async function getJobStats() {
  if (store.mode !== 'supabase') return { successful: 0, failed: 0, running: 0, queued: 0 };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: runs, error } = await store.client
    .from('job_runs')
    .select('id,job,status,started_at,finished_at,records_seen,records_saved,errors,error_message')
    .gte('started_at', since)
    .order('started_at', { ascending: false });
  if (error) throw error;

  const recentRuns = (runs || []).map((run) => ({
    ...run,
    job_type: run.job,
    records_found: run.records_seen,
    records_inserted: run.records_saved,
    records_updated: 0,
    records_skipped: 0,
  }));
  return {
    successful: recentRuns.filter((run) => run.status === 'success').length,
    failed: recentRuns.filter((run) => run.status === 'failed').length,
    running: recentRuns.filter((run) => run.status === 'running').length,
    queued: 0,
    recentRuns: recentRuns.slice(0, 10),
  };
}

async function getUsageStats() {
  if (store.mode !== 'supabase') return {};
  
  const providers = ['serpapi', 'geocodio', 'geoapify', 'groq'];
  const month = new Date().toISOString().slice(0, 7);
  const usage = {};
  
  for (const p of providers) {
    try {
      const used = await getUsage(p, month);
      usage[p] = used;
    } catch (_) {
      usage[p] = 0;
    }
  }
  
  return usage;
}

/**
 * GET /api/admin/jobs
 * Job run history with pagination and filters
 */
router.get('/jobs', async (req, res) => {
  try {
    if (store.mode !== 'supabase') {
      return res.json({ success: true, data: { runs: [], total: 0 } });
    }
    
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const status = req.query.status;
    const jobType = req.query.job_type;
    const offset = (page - 1) * limit;
    
    let query = store.client
      .from('job_runs')
      .select('*', { count: 'exact' })
      .order('started_at', { ascending: false })
      .range(offset, offset + limit - 1);
    
    if (status) query = query.eq('status', status);
    if (jobType) query = query.eq('job', jobType);
    
    const { data: runs, error, count } = await query;
    
    if (error) throw error;
    
    const mappedRuns = (runs || []).map((run) => ({
      ...run,
      job_type: run.job,
      source: 'Kemist job',
      records_found: run.records_seen,
      records_inserted: run.records_saved,
      records_updated: 0,
      records_skipped: 0,
    }));
    res.json({ success: true, data: { runs: mappedRuns, total: count || 0, page, limit } });
  } catch (e) {
    console.error('Admin jobs error:', e);
    res.status(500).json({ error: 'Failed to fetch jobs', details: e.message });
  }
});

/**
 * GET /api/admin/github/actions
 * Recent GitHub Actions workflow runs and failed job steps.
 */
router.get('/github/actions', async (req, res) => {
  try {
    const data = await getWorkflowRuns();
    res.json({ success: true, data });
  } catch (error) {
    console.error('Admin GitHub Actions error:', error);
    res.status(502).json({ error: 'Failed to fetch GitHub Actions runs', details: error.message });
  }
});

/**
 * POST /api/admin/jobs/:id/retry
 * Retry a failed job
 */
router.post('/jobs/:id/retry', async (req, res) => {
  res.status(501).json({ error: 'Job retry is unavailable: this app has no background worker queue. Rerun the corresponding GitHub Actions workflow.' });
});

/**
 * GET /api/admin/images/candidates
 * Paginated image candidates with optional status and text filters.
 */
router.get('/images/candidates', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const status = String(req.query.status || '');
    const allowedStatuses = ['pending', 'approved', 'rejected', 'downloaded'];
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid image candidate status' });
    }

    if (store.mode !== 'supabase') {
      return res.json({ success: true, data: { candidates: [], total: 0, page, limit } });
    }

    const offset = (page - 1) * limit;
    let query = store.client
      .from('image_candidates')
      .select(
        'id,drug_id,nrn,search_query,image_url,thumbnail_url,source_page_url,source_domain,image_width,image_height,status,created_at,rejection_reason,drug:drugs(product_name)',
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status) query = query.eq('status', status);
    const search = String(req.query.search || '')
      .trim()
      .replace(/[,.()%_*\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 100);
    if (search) query = query.or(`nrn.ilike.%${search}%,search_query.ilike.%${search}%`);

    const { data: rows, error, count } = await query;
    if (error) throw error;

    const candidates = (rows || []).map((row) => ({
      ...row,
      drug_name: row.drug?.product_name || null,
    }));
    res.json({ success: true, data: { candidates, total: count || 0, page, limit } });
  } catch (error) {
    console.error('Admin image candidates error:', error);
    res.status(500).json({ error: 'Failed to fetch image candidates', details: error.message });
  }
});

/**
 * PATCH /api/admin/images/candidates/:id
 * Record an admin's approval or rejection of a pending candidate.
 */
router.patch('/images/candidates/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid image candidate ID' });
    }

    const { status, rejection_reason: rejectionReason } = req.body || {};
    const reasons = ['wrong_brand', 'wrong_strength', 'wrong_form', 'low_quality', 'copyright_concern', 'other'];
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Status must be approved or rejected' });
    }
    if (status === 'rejected' && !reasons.includes(rejectionReason)) {
      return res.status(400).json({ error: 'A valid rejection reason is required' });
    }
    if (store.mode !== 'supabase') {
      return res.status(503).json({ error: 'Image candidate review requires the Supabase database' });
    }

    const { data: pendingCandidate, error: candidateErr } = await store.client
      .from('image_candidates')
      .select('id,drug_id,download_path')
      .eq('id', id)
      .eq('status', 'pending')
      .maybeSingle();
    if (candidateErr) throw candidateErr;
    if (!pendingCandidate) return res.status(404).json({ error: 'Pending image candidate not found' });

    const publishUploadedImage = status === 'approved' &&
      typeof pendingCandidate.download_path === 'string' &&
      pendingCandidate.download_path.startsWith('medicine-reports/');
    if (publishUploadedImage && !pendingCandidate.drug_id) {
      return res.status(409).json({ error: 'Link this image to a medicine record before approving it for the Check page.' });
    }

    let approvedImageId = null;
    if (publishUploadedImage) {
      const { data: image, error: imageErr } = await store.client
        .from('drug_images')
        .insert({
          drug_id: pendingCandidate.drug_id,
          storage_path: pendingCandidate.download_path,
          kind: 'pack',
          uploaded_by: 'user',
          licence: 'user-submitted-with-permission',
          credit: 'Community submission',
          status: 'approved',
        })
        .select('id')
        .single();
      if (imageErr) throw imageErr;
      approvedImageId = image.id;
    }

    const { data: candidate, error: updateErr } = await store.client
      .from('image_candidates')
      .update({
        status,
        rejection_reason: status === 'rejected' ? rejectionReason : null,
        reviewed_at: new Date().toISOString(),
        approved_image_id: approvedImageId,
      })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id,status,rejection_reason,reviewed_at,approved_image_id')
      .maybeSingle();
    if (updateErr || !candidate) {
      if (approvedImageId) {
        const { error: cleanupErr } = await store.client.from('drug_images').delete().eq('id', approvedImageId);
        if (cleanupErr) console.error('Failed to roll back approved user image:', cleanupErr);
      }
      if (updateErr) throw updateErr;
      return res.status(409).json({ error: 'This image candidate has already been reviewed.' });
    }

    res.json({ success: true, data: candidate });
  } catch (error) {
    console.error('Admin image candidate review error:', error);
    res.status(500).json({ error: 'Failed to review image candidate', details: error.message });
  }
});

/**
 * GET /api/admin/analytics
 * Analytics summary - visits by day, top pages, top searches
 */
router.get('/analytics', async (req, res) => {
  try {
    if (store.mode !== 'supabase') {
      return res.json({ success: true, data: { dailyVisits: [], topPages: [], topSearches: [] } });
    }
    
    const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 30));
    const today = new Date();
    const todayStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const startDate = new Date(todayStart);
    startDate.setUTCDate(startDate.getUTCDate() - days + 1);
    const endDate = new Date(todayStart);
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const since = startDate.toISOString();
    const until = endDate.toISOString();

    const dailyViewsQuery = store.client
      .from('analytics_events')
      .select('created_at, page')
      .gte('created_at', since)
      .eq('event', 'page_view');

    const topPagesQuery = store.client
      .from('analytics_events')
      .select('page')
      .gte('created_at', since)
      .eq('event', 'page_view');

    const topSearchesQuery = store.client
      .from('analytics_events')
      .select('medicine_name, query')
      .gte('created_at', since)
      .in('event', ['medicine_search', 'nafdac_verify']);
    const [dailyViews, topPages, topSearches] = await Promise.all([
      fetchAnalyticsRows(dailyViewsQuery, until),
      fetchAnalyticsRows(topPagesQuery, until),
      fetchAnalyticsRows(topSearchesQuery, until),
    ]);

    const dailyMap = {};
    for (const view of dailyViews) {
      const day = new Date(view.created_at).toISOString().slice(0, 10);
      dailyMap[day] = (dailyMap[day] || 0) + 1;
    }

    const dailyVisits = [];
    for (const day = new Date(startDate); day <= todayStart; day.setUTCDate(day.getUTCDate() + 1)) {
      const date = day.toISOString().slice(0, 10);
      dailyVisits.push({ date, count: dailyMap[date] || 0 });
    }

    const pageMap = {};
    for (const pageView of topPages) {
      const page = pageView.page || '/';
      pageMap[page] = (pageMap[page] || 0) + 1;
    }
    const topPagesList = Object.entries(pageMap)
      .map(([page, count]) => ({ page, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);
    
    // Aggregate top searches
    const searchMap = {};
    for (const search of topSearches) {
      const term = search.medicine_name || search.query || 'unknown';
      searchMap[term] = (searchMap[term] || 0) + 1;
    }
    const topSearchesList = Object.entries(searchMap)
      .map(([term, count]) => ({ term, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);
    
    res.json({ success: true, data: { dailyVisits, topPages: topPagesList, topSearches: topSearchesList } });
  } catch (e) {
    console.error('Admin analytics error:', e);
    res.status(500).json({ error: 'Failed to fetch analytics', details: e.message });
  }
});

async function fetchAnalyticsRows(query, until) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await query
      .lt('created_at', until)
      .range(offset, offset + 999);
    if (error) throw error;
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < 1000) return rows;
  }
}

/**
 * GET /api/admin/medicines/stats
 * Medicine database statistics
 */
router.get('/medicines/stats', async (req, res) => {
  try {
    if (store.mode !== 'supabase') {
      return res.json({ success: true, data: {} });
    }
    
    const { data: stats, error } = await store.client.rpc('admin_medicine_stats');
    if (error) throw error;
    
    res.json({ success: true, data: stats });
  } catch (e) {
    console.error('Admin medicines stats error:', e);
    res.status(500).json({ error: 'Failed to fetch medicine stats', details: e.message });
  }
});

function aggregateCounts(arr, field) {
  if (!arr) return [];
  const map = {};
  for (const item of arr) {
    const val = item[field] || 'Unknown';
    map[val] = (map[val] || 0) + 1;
  }
  return Object.entries(map)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count);
}

/**
 * GET /api/admin/coverage
 * Map coverage statistics
 */
router.get('/coverage', async (req, res) => {
  try {
    if (store.mode !== 'supabase') {
      return res.json({
        success: true,
        data: {
          byState: [], byStatus: [], bySource: [], facilitiesByType: [],
          facilitiesByState: [], facilitiesByLocation: [], facilitiesTotal: 0, areas: [],
        },
      });
    }
    
    const db = store.client;
    
    // Areas by state (extract from name or key)
    const { data: areas, error: aErr } = await db
      .from('coverage_areas')
      .select('key, name, lat, lng, r, status, places_found, last_run');
    if (aErr) throw aErr;
    const { data: facilityStats, error: facilityErr } = await db.rpc('admin_facility_stats');
    if (facilityErr) throw facilityErr;
    
    const byStatus = aggregateCounts(areas, 'status');
    
    // Group by state (simple extraction from name)
    const stateMap = {};
    if (areas) {
      for (const a of areas) {
        // Try to extract state from name
        const state = extractState(a.name) || 'Unknown';
        if (!stateMap[state]) stateMap[state] = { total: 0, done: 0, pending: 0, failed: 0, places: 0 };
        stateMap[state].total++;
        stateMap[state][a.status] = (stateMap[state][a.status] || 0) + 1;
        stateMap[state].places += a.places_found || 0;
      }
    }
    const byState = Object.entries(stateMap)
      .map(([state, data]) => ({ state, ...data }))
      .sort((a, b) => b.total - a.total);
    
    res.json({
      success: true,
      data: {
        byState,
        byStatus,
        bySource: facilityStats.byType.map((item) => ({ value: item.value, count: item.count })),
        facilitiesByType: facilityStats.byType,
        facilitiesByState: facilityStats.byState,
        facilitiesByLocation: facilityStats.byLocation,
        facilitiesTotal: facilityStats.total,
        areas: areas || [],
      },
    });
  } catch (e) {
    console.error('Admin coverage error:', e);
    res.status(500).json({ error: 'Failed to fetch coverage', details: e.message });
  }
});

function extractState(name) {
  if (!name) return null;
  // Nigerian states list
  const states = [
    'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
    'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe',
    'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara',
    'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau',
    'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'
  ];
  for (const s of states) {
    if (name.toLowerCase().includes(s.toLowerCase())) return s;
  }
  return null;
}

/**
 * POST /api/admin/trigger/:jobType
 * Manually trigger a job
 */
router.post('/trigger/:jobType', async (req, res) => {
  const allowedJobs = [
    'sync-drugs', 'import-clinical', 'sync-dailymed', 'sync-news',
    'import-alerts', 'import-news', 'import-serpapi',
    'build-places', 'prefill-facilities', 'enrich-images',
  ];
  if (!allowedJobs.includes(req.params.jobType)) return res.status(400).json({ error: 'Invalid job type' });
  res.status(503).json({ error: 'No server-side job queue is configured. Start runs from the GitHub Actions page.' });
});

/**
 * GET /api/admin/system/health
 * System health check
 */
router.get('/system/health', async (req, res) => {
  try {
    const checks = {
      database: 'unknown',
      supabase: 'unknown',
      storage: 'unknown',
      api: 'ok',
      timestamp: new Date().toISOString(),
    };
    
    if (store.mode === 'supabase') {
      try {
        const { error } = await store.client.from('drugs').select('id').limit(1);
        checks.database = error ? 'error' : 'ok';
        checks.supabase = 'connected';
      } catch (e) {
        checks.database = 'error';
        checks.supabase = 'error';
      }
      
      // Check storage
      try {
        const { data, error } = await store.client.storage.listBuckets();
        checks.storage = error ? 'error' : 'ok';
      } catch (e) {
        checks.storage = 'error';
      }
    } else {
      checks.database = 'memory';
      checks.supabase = 'not_configured';
      checks.storage = 'not_configured';
    }
    
    const healthy = checks.database === 'ok' || checks.database === 'memory';
    
    res.status(healthy ? 200 : 503).json({ success: healthy, data: checks });
  } catch (e) {
    res.status(503).json({ success: false, data: { error: e.message } });
  }
});

module.exports = router;