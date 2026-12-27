import { Router } from 'express';
import { getConfigStatus } from '../config/environment.js';
import { validateDiscoveryInput } from '../middleware/validate.js';
import { searchPlacesText, prioritizeResults } from '../services/discovery/google-places.js';
import { qualifyDiscoveryResults } from '../data/discovery-presets.js';
import { getLatestIcp } from '../services/leads/lead-service.js';
import { getAgentSettings } from '../services/agentRunner.js';
import { importDirectoryUrls } from '../sources/ugandaDirectoryAdapter.js';
import { buildQueries } from '../sources/webSearchAdapter.js';
import { candidateToSignalRow } from '../sources/candidate.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

// Discovery results are TEMPORARY: nothing is written to the database here.
// The user must verify a business independently and then create a lead
// (which only stores a place_id reference in google_place_refs).
router.post('/search', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateDiscoveryInput(req.body);
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the search fields.', { fields: errors });

  const icp = await getLatestIcp(req.supabase, req.user.id);
  const { results, next_page_token, has_more, attribution } = await searchPlacesText({
    query: value.query,
    pageToken: value.page_token,
  });
  const prioritized = prioritizeResults(results, icp, value);
  // Attach deterministic triage metadata (never stored here) and a source
  // label; Google Places results remain a temporary workspace only.
  const enriched = qualifyDiscoveryResults(prioritized).map((r) => ({
    ...r,
    source_label: 'Google Places',
  }));

  return ok(res, {
    results: enriched,
    result_count: enriched.length,
    next_page_token,
    has_more,
    attribution,
    query: value.query,
    category: value.category,
    location: value.location,
    icp_applied: Boolean(icp),
    temporary: true,
  });
}));

router.get('/status', asyncHandler(async (_req, res) => {
  return ok(res, getConfigStatus().googlePlaces);
}));

// ---------------------------------------------------------------------------
// Directory URL Importer: fetch public listing URLs, extract normalized
// candidates and persist each as a 'new' signal in the Signals Inbox.
// Body: { urls: string[] }  →  { data: { candidates, errors, checked } }
// ---------------------------------------------------------------------------
router.post('/directory-import', asyncHandler(async (req, res) => {
  const rawUrls = req.body?.urls;
  const list = Array.isArray(rawUrls)
    ? rawUrls
    : (typeof rawUrls === 'string' ? rawUrls.split(/\s+/).filter(Boolean) : null);
  if (!list) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Paste at least one listing URL.', { fields: { urls: 'urls must be an array of http(s) URLs.' } });
  }
  const urls = [...new Set(list.map((u) => String(u || '').trim()).filter(Boolean))];
  if (urls.length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Paste at least one listing URL.', { fields: { urls: 'At least one URL is required.' } });
  }
  if (urls.length > 20) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Import up to 20 URLs at a time.', { fields: { urls: 'Maximum 20 URLs per request.' } });
  }
  for (const url of urls) {
    let parsed;
    try { parsed = new URL(url); } catch { parsed = null; }
    if (!parsed || !/^https?:$/.test(parsed.protocol)) {
      throw new ApiError(400, 'VALIDATION_ERROR', `Not a valid URL: ${url}. Use full http:// or https:// links.`, { fields: { urls: 'Every entry must be a full http(s) URL.' } });
    }
  }

  const result = await importDirectoryUrls(urls, { timeoutMs: 8000, checkWebsite: true });
  const errors = [...result.errors];

  // Reuse an existing signal for the same listing URL so repeated imports do
  // not duplicate rows in the inbox.
  const existingByUrl = new Map();
  const { data: existingSignals, error: existingError } = await req.supabase
    .from('lead_signals')
    .select('*')
    .eq('owner_id', req.user.id)
    .in('source_url', urls);
  if (!existingError && Array.isArray(existingSignals)) {
    for (const row of existingSignals) {
      if (row.source_url && !existingByUrl.has(row.source_url)) existingByUrl.set(row.source_url, row);
    }
  }

  const candidates = [];
  for (const candidate of result.candidates) {
    const sourceUrl = candidate.source_url || null;
    const existing = sourceUrl ? existingByUrl.get(sourceUrl) : null;
    if (existing) {
      candidates.push(mergeCandidateWithSignal(candidate, existing));
      continue;
    }
    const row = candidateToSignalRow({
      ...candidate,
      source_type: 'uganda_directory',
      source_name: candidate.source_name || 'Uganda directory',
      title: candidate.title || candidate.business_name || 'Directory listing',
      signal_date: candidate.signal_date || new Date().toISOString(),
      signal_strength: candidate.signal_strength || 'directory_gap',
    }, req.user.id, {
      website_status: candidate.website_gap_status || candidate.website_status || (candidate.website_url ? 'active' : 'none'),
    });
    const { data: saved, error } = await req.supabase
      .from('lead_signals')
      .insert(row)
      .select('*')
      .single();
    if (error || !saved) {
      errors.push({ url: sourceUrl || '', code: 'SAVE_FAILED', message: 'Could not save imported candidate.' });
      continue;
    }
    candidates.push(mergeCandidateWithSignal(candidate, saved));
  }

  return ok(res, {
    candidates,
    errors,
    checked: result.checked ?? urls.length,
  });
}));

function mergeCandidateWithSignal(candidate, signal) {
  const websiteStatus = candidate.website_status || (signal.website_url ? 'exists' : 'missing');
  return {
    ...candidate,
    ...signal,
    id: signal.id,
    signal_id: signal.id,
    signal,
    contact_hints: candidate.contact_hints || signal.contact_hints || null,
    intent_score: candidate.intent_score ?? null,
    intent_label: candidate.intent_label ?? null,
    why_matched: candidate.why_matched || [],
    website_status: websiteStatus,
    website_missing: websiteStatus === 'missing',
    website_broken: websiteStatus === 'broken',
  };
}

// ---------------------------------------------------------------------------
// Uganda query launcher: ICP-tailored + curated public search queries with
// one-click Google / DuckDuckGo / Bing launch links (no paid search API).
// ---------------------------------------------------------------------------
router.get('/query-links', asyncHandler(async (req, res) => {
  const icp = await getLatestIcp(req.supabase, req.user.id).catch(() => null);
  let customQueries = [];
  try {
    const settings = await getAgentSettings(req.supabase, req.user.id);
    if (Array.isArray(settings?.custom_queries)) customQueries = settings.custom_queries;
  } catch {
    customQueries = [];
  }
  const maxQueries = Math.min(60, Math.max(1, parseInt(req.query.limit, 10) || 30));
  const queries = buildQueries(icp, { customQueries, maxQueries });
  return ok(res, { queries, icp_applied: Boolean(icp), total: queries.length });
}));

export default router;
