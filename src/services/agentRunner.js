import { AGENT_DEFAULT_SETTINGS } from '../config/constants.js';
import { throwDbError } from '../database/db-errors.js';
import { ApiError } from '../utils/http.js';
import { getLatestIcp, normalizeName, normalizePhone, normalizeDomain } from './leads/lead-service.js';
import { candidateIdentities, normalizeCandidate } from '../sources/candidate.js';
import { collectWebSearchCandidates, lookupBusinessWebsite } from '../sources/webSearchAdapter.js';
import { runHomepageAudit } from './leads/website-audit-service.js';
import { importDirectoryUrls, discoverYellowUgCandidates } from '../sources/ugandaDirectoryAdapter.js';
import { collectGoogleMapsCandidates } from '../sources/googleMapsAdapter.js';
import { collectFindUgCandidates } from '../sources/findUgAdapter.js';
import { collectNhfrCandidates } from '../sources/nhfrAdapter.js';
import { collectLicensingCandidates } from '../sources/licensingAdapter.js';
import { collectProfessionalRegisterCandidates } from '../sources/professionalRegistersAdapter.js';
import { collectJijiAndNewsCandidates } from '../sources/jijiAdapter.js';
import { isExcludedBusiness, normalizeWebsiteGapStatus } from '../sources/lead-score.js';

// ---------------------------------------------------------------------------
// Daily Agent Run engine (in-process scheduler, no cron/Redis/paid APIs).
// ---------------------------------------------------------------------------
// Every run is logged to `agent_runs`. Candidates come from the pluggable
// source adapters in src/sources/, are deduplicated against existing leads and
// signals (including dismissed signals) and saved to `lead_signals` for review.

const EAT_TIMEZONE = 'Africa/Nairobi';
const EAT_OFFSET_MINUTES = 3 * 60; // Uganda has no DST (UTC+3 all year).

export function defaultAgentSettings(ownerId = null) {
  return {
    ...AGENT_DEFAULT_SETTINGS,
    sources: [...AGENT_DEFAULT_SETTINGS.sources],
    owner_id: ownerId,
  };
}

const SETTINGS_FIELDS = [
  'enabled', 'run_time', 'timezone', 'max_candidates', 'sources',
  'rss_feeds', 'custom_queries', 'directory_urls', 'max_queries_per_run',
];

function pickSettingsFields(value) {
  const out = {};
  for (const field of SETTINGS_FIELDS) {
    if (value && value[field] !== undefined) out[field] = value[field];
  }
  return out;
}

export async function getAgentSettings(supabase, ownerId) {
  const { data, error } = await supabase
    .from('agent_settings')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throwDbError(error, 'Could not load agent settings.');
  if (!data) return defaultAgentSettings(ownerId);
  return {
    ...defaultAgentSettings(ownerId),
    ...data,
    sources: Array.isArray(data.sources) ? data.sources : [...AGENT_DEFAULT_SETTINGS.sources],
  };
}

export async function updateAgentSettings(supabase, ownerId, value) {
  const existing = await supabase
    .from('agent_settings')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (existing.error) throwDbError(existing.error, 'Could not load agent settings.');
  const now = new Date().toISOString();
  const clean = pickSettingsFields(value);

  if (existing.data) {
    const { data, error } = await supabase
      .from('agent_settings')
      .update({ ...clean, updated_at: now })
      .eq('id', existing.data.id)
      .eq('owner_id', ownerId)
      .select('*')
      .single();
    if (error) throwDbError(error, 'Could not update agent settings.');
    return data;
  }

  const insertRow = {
    owner_id: ownerId,
    ...defaultAgentSettings(ownerId),
    ...clean,
  };
  delete insertRow.owner_id;
  const { data, error } = await supabase
    .from('agent_settings')
    .insert({ owner_id: ownerId, ...insertRow })
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save agent settings.');
  return data;
}

export async function listAgentRuns(supabase, ownerId, { limit = 100 } = {}) {
  const n = Math.min(200, Math.max(1, Number(limit) || 100));
  const { data, error } = await supabase
    .from('agent_runs')
    .select('*')
    .eq('owner_id', ownerId)
    .order('started_at', { ascending: false })
    .limit(n);
  if (error) throwDbError(error, 'Could not load agent runs.');
  return data || [];
}

// ---------------------------------------------------------------------------
// Deduplication
// ---------------------------------------------------------------------------

function existingLeadIdentities(lead) {
  return candidateIdentities({
    business_name: lead.business_name,
    title: lead.business_name,
    source_type: lead.source_type,
    address: lead.address,
    phone_normalized: lead.phone_normalized,
    website_url: lead.website_url,
    source_url: lead.source_url,
    contact_hints: {
      phones: lead.phone ? [lead.phone] : [],
      emails: lead.email ? [lead.email] : [],
    },
  });
}

function existingSignalIdentities(signal) {
  return candidateIdentities({
    business_name: signal.title,
    title: signal.title,
    source_type: signal.source_type,
    address: signal.address,
    phone_normalized: signal.phone_normalized,
    website_url: signal.website_url,
    source_url: signal.source_url,
    contact_hints: signal.contact_hints && typeof signal.contact_hints === 'object' ? signal.contact_hints : {},
  });
}

// ---------------------------------------------------------------------------
// Default source handlers (wrap the source adapters)
// ---------------------------------------------------------------------------

function isTestRuntime() {
  return Boolean(process.env.NODE_TEST_CONTEXT)
    || process.argv.includes('--test')
    || process.execArgv.includes('--test');
}

function listFromSetting(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item || '').trim()).filter(Boolean);
}

function buildDefaultSourceHandlers({ icp, settings, fetchImpl, lookup, now, rotation = 0 }) {
  const feeds = listFromSetting(settings?.rss_feeds);
  const customQueries = listFromSetting(settings?.custom_queries);
  const directoryUrls = listFromSetting(settings?.directory_urls);
  const skipNetwork = isTestRuntime() && !fetchImpl;
  const maxQueries = Number(settings?.max_queries_per_run) || 2;

  return {
    async web_search() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      return collectWebSearchCandidates({
        icp,
        feeds: [],
        customQueries,
        enableDuckDuckGo: true,
        maxQueriesToFetch: maxQueries,
        maxCandidates: Number(settings?.max_candidates) || 20,
        fetchImpl,
        lookup,
        timeoutMs: 6000,
        now,
      });
    },

    async rss_intent() {
      if (feeds.length === 0) return { candidates: [], error: null };
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      return collectWebSearchCandidates({
        icp,
        feeds,
        enableDuckDuckGo: false,
        maxCandidates: Number(settings?.max_candidates) || 20,
        fetchImpl,
        lookup,
        timeoutMs: 6000,
        now,
      });
    },

    async google_places() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectGoogleMapsCandidates({
        icp,
        customQueries,
        maxQueries: Math.max(1, Math.min(Number(settings?.max_queries_per_run) || 2, 6)),
        maxCandidates: Math.min(Number(settings?.max_candidates) || 15, 25),
        rotation,
        fetchImpl,
        lookup,
        timeoutMs: 12000,
        now,
      });
      return {
        candidates: result.candidates,
        error: result.errors.length > 0 ? result.errors.slice(0, 3).join('; ') : null,
      };
    },

    async find_ug() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectFindUgCandidates({
        maxCandidates: Math.min(Number(settings?.max_candidates) || 15, 20),
        fetchImpl,
        lookup,
        timeoutMs: 10000,
        now,
      });
      return {
        candidates: result.candidates,
        errors: result.errors.slice(0, 3),
      };
    },

    async nhfr_facilities() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectNhfrCandidates({
        maxCandidates: Math.min(Number(settings?.max_candidates) || 12, 15),
        maxEnrichQueries: Math.max(1, Math.min(Number(settings?.max_queries_per_run) || 2, 4)),
        fetchImpl,
        lookup,
        timeoutMs: 12000,
        now,
      });
      return {
        candidates: result.candidates,
        errors: result.errors.slice(0, 3),
      };
    },

    async licensing_lists() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectLicensingCandidates({
        maxCandidates: Math.min(Number(settings?.max_candidates) || 20, 25),
        maxUtbPages: 3,
        fetchImpl,
        lookup,
        timeoutMs: 12000,
        now,
      });
      return {
        candidates: result.candidates,
        errors: result.errors.slice(0, 3),
      };
    },

    async professional_registers() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectProfessionalRegisterCandidates({
        maxCandidates: Math.min(Number(settings?.max_candidates) || 15, 20),
        maxEnrich: 2,
        maxIcpauDetails: 3,
        fetchImpl,
        lookup,
        timeoutMs: 15000,
        now,
      });
      return {
        candidates: result.candidates,
        errors: result.errors.slice(0, 3),
      };
    },

    async jiji_ug() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      const result = await collectJijiAndNewsCandidates({
        maxCandidates: Math.min(Number(settings?.max_candidates) || 15, 20),
        maxNewsQueries: Math.max(1, Math.min(Number(settings?.max_queries_per_run) || 2, 3)),
        fetchImpl,
        lookup,
        timeoutMs: 9000,
        now,
      });
      return {
        candidates: result.candidates,
        errors: result.errors.slice(0, 3),
      };
    },

    async uganda_directory() {
      if (skipNetwork) return { candidates: [], error: null, skipped: 'live network disabled in tests' };
      if (directoryUrls.length === 0) {
        // No specific listings configured: discover from public yellow.ug category pages.
        const result = await discoverYellowUgCandidates({
          maxCandidates: Math.min(Number(settings?.max_candidates) || 10, 10),
          fetchImpl,
          lookup,
          timeoutMs: 8000,
          now,
        });
        return {
          candidates: result.candidates,
          error: result.errors.length > 0 ? result.errors.slice(0, 3).join('; ') : null,
        };
      }
      const result = await importDirectoryUrls(directoryUrls.slice(0, 10), {
        fetchImpl,
        lookup,
        timeoutMs: 7000,
        now,
        checkWebsite: true,
      });
      return {
        candidates: result.candidates,
        error: result.errors.length > 0
          ? result.errors.map((e) => `${e.url}: ${e.message}`).join('; ')
          : null,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Run engine
// ---------------------------------------------------------------------------

/**
 * Execute one discovery agent run and persist a row in agent_runs.
 * `sourceHandlers` (optional) overrides/extends the built-in adapters; this
 * keeps tests and future sources pluggable.
 */
export async function runAgent(supabase, ownerId, {
  trigger = 'manual',
  settings = null,
  sourceHandlers = {},
  fetchImpl,
  lookup,
  now = new Date(),
  enableAutoResearch = !isTestRuntime(),
} = {}) {
  const effectiveSettings = settings || await getAgentSettings(supabase, ownerId);
  const startedAt = (now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()).toISOString();

  const { data: run, error: createError } = await supabase
    .from('agent_runs')
    .insert({
      owner_id: ownerId,
      trigger: trigger === 'scheduled' ? 'scheduled' : 'manual',
      sources_checked: 0,
      candidates_found: 0,
      duplicates_skipped: 0,
      errors: [],
      started_at: startedAt,
      finished_at: null,
      status: 'running',
    })
    .select('*')
    .single();
  if (createError) throwDbError(createError, 'Could not start agent run.');

  let rotation = 0;
  try {
    const prior = await supabase.from('agent_runs').select('id').eq('owner_id', ownerId);
    const count = Array.isArray(prior?.data) ? prior.data.length : 1;
    rotation = Math.max(0, count - 1);
  } catch { rotation = 0; }

  let sourcesChecked = 0;
  let candidatesFound = 0;
  let duplicatesSkipped = 0;
  const errors = [];
  let autoResearchUsed = 0;
  const configuredResearchLimit = effectiveSettings.auto_research_limit === undefined
    || effectiveSettings.auto_research_limit === null
    ? 4 : Number(effectiveSettings.auto_research_limit);
  const autoResearchLimit = Math.max(0, Math.min(4, Number.isFinite(configuredResearchLimit) ? configuredResearchLimit : 4));

  try {
    const [leadsRes, signalsRes, icp] = await Promise.all([
      supabase.from('leads')
        .select('business_name, phone, phone_normalized, email, website_url, source_url, address, source_type')
        .eq('owner_id', ownerId),
      supabase.from('lead_signals')
        .select('title, source_type, source_url, website_url, contact_hints, status, dismiss_reason, address, phone_normalized')
        .eq('owner_id', ownerId),
      getLatestIcp(supabase, ownerId).catch(() => null),
    ]);
    if (leadsRes.error) throwDbError(leadsRes.error, 'Could not load leads for deduplication.');
    if (signalsRes.error) throwDbError(signalsRes.error, 'Could not load signals for deduplication.');

    const existingIdentities = new Set();
    for (const lead of leadsRes.data || []) {
      for (const id of existingLeadIdentities(lead)) existingIdentities.add(id);
    }
    // Includes saved and dismissed signals: dismissed signals must never be
    // resurfaced by later runs.
    for (const signal of signalsRes.data || []) {
      for (const id of existingSignalIdentities(signal)) existingIdentities.add(id);
    }

    const sources = Array.isArray(effectiveSettings.sources) && effectiveSettings.sources.length > 0
      ? effectiveSettings.sources
      : AGENT_DEFAULT_SETTINGS.sources;
    const maxCandidates = Math.max(1, Number(effectiveSettings.max_candidates) || AGENT_DEFAULT_SETTINGS.max_candidates);

    const defaults = buildDefaultSourceHandlers({ icp, settings: effectiveSettings, fetchImpl, lookup, now, rotation });
    const handlers = { ...defaults, ...(sourceHandlers || {}) };

    for (const source of sources) {
      sourcesChecked += 1;
      const handler = handlers[source];
      if (typeof handler !== 'function') continue;
      let result;
      try {
        result = await handler({
          ownerId,
          settings: effectiveSettings,
          source,
          icp,
          supabase,
          fetchImpl,
          lookup,
          now,
        });
      } catch (err) {
        errors.push(`${source}: ${err?.message || 'Source check failed.'}`);
        continue;
      }
      if (result?.error) errors.push(`${source}: ${result.error}`);
      if (Array.isArray(result?.errors)) {
        for (const message of result.errors) {
          if (message) errors.push(`${source}: ${message}`);
        }
      }
      const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
      for (const rawCandidate of candidates) {
        if (candidatesFound >= maxCandidates) break;
        if (!rawCandidate || typeof rawCandidate !== 'object') continue;
        let candidate = normalizeCandidate(rawCandidate, { now });
        if (isExcludedBusiness(candidate.business_name || candidate.title, candidate.category, candidate.source_meta).excluded) {
          continue;
        }

        // Small, bounded enrichment pass: look for a likely official site when
        // Maps/directories omit it, or audit an existing public URL. Results
        // stay inferred until a human confirms the business/domain match.
        if (enableAutoResearch && autoResearchUsed < autoResearchLimit) {
          const candidateName = candidate.business_name || candidate.title;
          const institution = /\b(hospital|university|ministry|bank|corporation)\b/i.test(`${candidateName} ${candidate.category || ''}`);
          const hasWebsite = Boolean(candidate.website_url)
            && !/facebook\.com|instagram\.com|linkedin\.com|tiktok\.com|wa\.me|whatsapp\.com/i.test(candidate.website_url);
          const hasPhone = Boolean(candidate.phone_normalized || candidate.contact_hints?.phones?.length);
          const shouldLookup = !hasWebsite && candidateName.length >= 3 && (hasPhone || institution);
          const shouldAudit = hasWebsite && !candidate.website_audit && (Number(candidate.lead_score) >= 50 || institution);
          if (shouldLookup || shouldAudit) {
            autoResearchUsed += 1;
            const requestFetch = fetchImpl || globalThis.fetch;
            if (shouldLookup) {
              const lookupResult = await lookupBusinessWebsite(candidateName, {
                area: candidate.area || 'Kampala', fetchImpl: requestFetch, lookup, timeoutMs: 1800, now,
              });
              const sourceMeta = { ...(rawCandidate.source_meta || {}), website_lookup: lookupResult };
              if (lookupResult.status === 'candidate_found' && lookupResult.website_url) {
                let websiteAudit = null;
                try {
                  websiteAudit = await runHomepageAudit(lookupResult.website_url, {
                    fetchImpl: requestFetch, lookup, timeoutMs: 2600,
                  });
                } catch { /* keep the likely URL; manual review is still required */ }
                const lookupEvidence = 'Search found a possible official website; ownership and relevance still need manual confirmation.';
                candidate = normalizeCandidate({
                  ...rawCandidate,
                  website_url: lookupResult.website_url,
                  website_status: 'exists',
                  website_lookup: lookupResult,
                  website_audit: websiteAudit,
                  source_meta: sourceMeta,
                  why_matched: [...(Array.isArray(candidate.why_matched) ? candidate.why_matched : []), lookupEvidence,
                    ...(websiteAudit?.rayaatta_sales_hooks?.signals || [])],
                }, { now });
              } else {
                candidate = normalizeCandidate({
                  ...rawCandidate,
                  website_lookup: lookupResult,
                  source_meta: sourceMeta,
                }, { now });
              }
            } else if (shouldAudit) {
              try {
                const websiteAudit = await runHomepageAudit(candidate.website_url, {
                  fetchImpl: requestFetch, lookup, timeoutMs: 2600,
                });
                candidate = normalizeCandidate({
                  ...rawCandidate,
                  website_audit: websiteAudit,
                  why_matched: [...(Array.isArray(candidate.why_matched) ? candidate.why_matched : []),
                    ...(websiteAudit.rayaatta_sales_hooks?.signals || [])],
                }, { now });
              } catch { /* source URL remains available for a manual check */ }
            }
          }
        }

        const identities = candidateIdentities(candidate);
        if (identities.some((id) => existingIdentities.has(id))) {
          duplicatesSkipped += 1;
          continue;
        }
        const row = {
          owner_id: ownerId,
          lead_id: null,
          source_type: candidate.source_type || source,
          source_name: candidate.source_name || source,
          source_url: candidate.source_url || null,
          title: candidate.title || 'Untitled signal',
          snippet: candidate.snippet || null,
          contact_hints: candidate.contact_hints || { emails: [], phones: [], whatsapp_links: [], urls: [] },
          website_url: candidate.website_url || null,
          website_lookup: candidate.website_lookup || candidate.source_meta?.website_lookup || null,
          website_audit: candidate.website_audit || null,
          website_status: candidate.website_gap_status || normalizeWebsiteGapStatus({
            website_url: candidate.website_url,
            website_status: candidate.website_status,
            social_urls: candidate.contact_hints?.social_urls,
          }),
          category: candidate.category || null,
          category_group: candidate.category_group || null,
          area: candidate.area || null,
          address: candidate.address || null,
          phone_normalized: candidate.phone_normalized || null,
          has_whatsapp: Boolean(candidate.has_whatsapp),
          last_review_date: candidate.last_review_date || null,
          source: candidate.source || candidate.source_name || source,
          license_status: candidate.license_status || null,
          rating: candidate.rating ?? null,
          review_count: candidate.review_count ?? null,
          lead_score: candidate.lead_score ?? null,
          lead_grade: candidate.lead_grade || null,
          score_reason_codes: candidate.score_reason_codes || [],
          score_reasons: candidate.score_reasons || [],
          signal_date: candidate.signal_date || now.toISOString(),
          signal_strength: candidate.signal_strength || 'medium_intent',
          intent_score: candidate.intent_score ?? null,
          why_matched: candidate.why_matched || [],
          status: 'new',
          dismiss_reason: null,
        };
        const { error: insertError } = await supabase
          .from('lead_signals')
          .insert(row)
          .select('*')
          .single();
        if (insertError) {
          errors.push(`${source}: could not save candidate.`);
          continue;
        }
        for (const id of identities) existingIdentities.add(id);
        candidatesFound += 1;
      }
    }

    const finishedAt = new Date().toISOString();
    const status = errors.length > 0 ? 'partial' : 'completed';
    const { data: updated, error: updateError } = await supabase
      .from('agent_runs')
      .update({
        sources_checked: sourcesChecked,
        candidates_found: candidatesFound,
        duplicates_skipped: duplicatesSkipped,
        errors,
        finished_at: finishedAt,
        status,
        updated_at: finishedAt,
      })
      .eq('id', run.id)
      .eq('owner_id', ownerId)
      .select('*')
      .single();
    if (updateError) throwDbError(updateError, 'Could not finish agent run.');
    return updated;
  } catch (err) {
    const finishedAt = new Date().toISOString();
    const message = err instanceof ApiError ? err.message : (err?.message || 'Agent run failed.');
    const failureErrors = errors.length > 0 ? [...errors, message] : [message];
    await supabase
      .from('agent_runs')
      .update({
        sources_checked: sourcesChecked,
        candidates_found: candidatesFound,
        duplicates_skipped: duplicatesSkipped,
        errors: failureErrors,
        finished_at: finishedAt,
        status: 'failed',
        updated_at: finishedAt,
      })
      .eq('id', run.id)
      .eq('owner_id', ownerId);
    throw err;
  }
}

/** "Run Agent Now" trigger used by the API route. */
export async function runAgentNow(supabase, ownerId, options = {}) {
  const settings = options.settings || await getAgentSettings(supabase, ownerId);
  return runAgent(supabase, ownerId, { ...options, trigger: 'manual', settings });
}

// ---------------------------------------------------------------------------
// In-process scheduler (EAT / UTC+3, no cron daemon or Redis)
// ---------------------------------------------------------------------------

function eatParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: EAT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute,
    minutes: hour * 60 + minute,
  };
}

export function parseRunTime(runTime) {
  const match = String(runTime || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]), minutes: Number(match[1]) * 60 + Number(match[2]) };
}

/**
 * True when the daily run is enabled, the preferred EAT time has passed today
 * and no scheduled run has completed for today's slot yet.
 */
export function isRunDue(settings, runs = [], now = new Date()) {
  if (!settings || !settings.enabled) return false;
  const time = parseRunTime(settings.run_time);
  if (!time) return false;
  const current = eatParts(now);
  if (current.minutes < time.minutes) return false;

  const alreadyRan = (runs || []).some((run) => {
    if (!run || run.trigger !== 'scheduled' || !run.started_at) return false;
    const started = new Date(run.started_at);
    if (Number.isNaN(started.getTime())) return false;
    const parts = eatParts(started);
    return parts.dateKey === current.dateKey && parts.minutes >= time.minutes;
  });
  return !alreadyRan;
}

/** Next scheduled run time in EAT as a Date (for Settings / status display). */
export function computeNextRun(settings, now = new Date()) {
  if (!settings || !settings.enabled) return null;
  const time = parseRunTime(settings.run_time);
  if (!time) return null;
  const current = eatParts(now);
  let candidateMs = Date.UTC(current.year, current.month - 1, current.day, time.hour, time.minute) - EAT_OFFSET_MINUTES * 60 * 1000;
  if (candidateMs <= now.getTime()) candidateMs += 24 * 60 * 60 * 1000;
  return new Date(candidateMs);
}

/**
 * Check all owners' settings and run any due scheduled agents. Never throws
 * for one owner's failure; returns a per-owner result list.
 */
export async function runDueAgents({
  store,
  now = new Date(),
  logger = console,
  fetchImpl,
  lookup,
} = {}) {
  if (!store) return [];
  const { data: settingsRows, error } = await store
    .from('agent_settings')
    .select('*');
  if (error) {
    logger?.warn?.(`Agent scheduler could not load settings: ${error.message}`);
    return [];
  }
  const results = [];
  for (const row of settingsRows || []) {
    if (!row?.enabled) continue;
    try {
      const runs = await listAgentRuns(store, row.owner_id, { limit: 20 });
      if (!isRunDue(row, runs, now)) continue;
      const run = await runAgent(store, row.owner_id, {
        trigger: 'scheduled',
        settings: row,
        fetchImpl,
        lookup,
        now,
      });
      results.push({ owner_id: row.owner_id, run });
    } catch (err) {
      logger?.warn?.(`Scheduled agent run failed for owner ${row.owner_id}: ${err?.message || err}`);
      results.push({ owner_id: row.owner_id, error: err?.message || 'Agent run failed.' });
    }
  }
  return results;
}

let schedulerHandle = null;
let schedulerRunning = false;

/**
 * Start the in-process scheduler. Call once from server startup. The interval
 * is unref'd so it never keeps CLI scripts/tests alive.
 */
export function startAgentScheduler({
  store,
  intervalMs = 60 * 1000,
  logger = console,
  runOnStart = true,
  fetchImpl,
  lookup,
} = {}) {
  if (schedulerHandle) return schedulerHandle;
  if (!store) throw new Error('startAgentScheduler requires a store.');

  const tick = async () => {
    if (schedulerRunning) return [];
    schedulerRunning = true;
    try {
      return await runDueAgents({ store, now: new Date(), logger, fetchImpl, lookup });
    } catch (err) {
      logger?.warn?.(`Agent scheduler tick failed: ${err?.message || err}`);
      return [];
    } finally {
      schedulerRunning = false;
    }
  };

  const timer = setInterval(tick, Math.max(1000, Number(intervalMs) || 60000));
  timer.unref?.();
  schedulerHandle = { timer, tick, store };
  if (runOnStart) {
    // Run asynchronously so server startup is not blocked.
    Promise.resolve().then(tick);
  }
  return schedulerHandle;
}

export function stopAgentScheduler() {
  if (!schedulerHandle) return;
  clearInterval(schedulerHandle.timer);
  schedulerHandle = null;
  schedulerRunning = false;
}
