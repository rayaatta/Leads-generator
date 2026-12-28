// Central client for the multi-source discovery endpoints (signals inbox,
// quick capture, directory importer, agent runs). Keeping every path here makes
// the UI easy to align with the API contract and to normalise response shapes.
import { api } from './api.js';

function unwrapList(res, keys = []) {
  const data = res?.data;
  if (Array.isArray(data)) return data;
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

export const signalsApi = {
  // --- Signals inbox ---
  async listSignals({ status = 'new', source_type = '', strength = '' } = {}) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (source_type) params.set('source_type', source_type);
    if (strength) params.set('signal_strength', strength);
    const qs = params.toString();
    const res = await api.get(`/signals${qs ? `?${qs}` : ''}`);
    return {
      signals: unwrapList(res, ['signals']),
      counts: res?.data?.counts || null,
      meta: res?.data?.meta || res?.meta || null,
    };
  },

  async dismissSignal(id, reason) {
    const res = await api.post(`/signals/${encodeURIComponent(id)}/dismiss`, { reason, dismiss_reason: reason });
    return res.data;
  },

  async addSignalToCrm(id, overrides = {}) {
    const res = await api.post(`/signals/${encodeURIComponent(id)}/add-to-crm`, overrides);
    const data = res.data || {};
    return {
      lead: data.lead || data,
      signal: data.signal || null,
      duplicates: data.duplicates || null,
    };
  },

  // --- Quick capture ---
  async capture({ mode, url, text, source_url, title }) {
    const payload = { mode };
    if (url) payload.url = url;
    if (text) payload.text = text;
    if (source_url) payload.source_url = source_url;
    if (title) payload.title = title;
    const res = await api.post('/capture', payload);
    // Contract: { data: <signal row>, candidate: {...}, fetch: {...} }
    const data = res.data || {};
    const signal = data.signal || data;
    const candidate = res.candidate || data.candidate || data.lead || signal;
    return {
      signal,
      candidate,
      contact_hints: candidate.contact_hints || signal.contact_hints || data.contact_hints || null,
      duplicate: Boolean(data.duplicate || data.duplicate_of),
      fetch: res.fetch || null,
    };
  },

  // --- Directory URL importer ---
  // POST /api/discovery/directory-import { urls } →
  // { data: { candidates, errors: [{url, code, message}], checked } }
  // Each candidate is the normalized listing merged with its saved signal row
  // (top-level id/signal_id plus `signal`), so Add-to-CRM / Not-a-Fit use id directly.
  async importDirectoryUrls(urls) {
    const res = await api.post('/discovery/directory-import', { urls });
    const data = res.data || {};
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    return {
      candidates,
      errors: Array.isArray(data.errors) ? data.errors : [],
      checked: Number.isFinite(Number(data.checked)) ? Number(data.checked) : urls.length,
    };
  },

  // --- Web search query launcher ---
  // GET /api/discovery/query-links → { data: { queries, icp_applied, total } }
  async getQueryLinks() {
    const res = await api.get('/discovery/query-links?limit=30');
    const data = res.data || {};
    const queries = Array.isArray(data.queries) ? data.queries : [];
    return { queries, icp_applied: Boolean(data.icp_applied), total: queries.length };
  },

  // --- Agent runs ---
  async listRuns() {
    const res = await api.get('/agent-runs');
    const data = res?.data;
    let settings = data?.settings || null;
    if (!settings) {
      try { settings = await signalsApi.getSettings(); } catch { settings = null; }
    }
    return {
      runs: unwrapList(res, ['runs']),
      settings,
    };
  },

  async runNow() {
    const res = await api.post('/agent-runs/run-now', {});
    const data = res.data || {};
    return data.run || data;
  },

  async getSettings() {
    const res = await api.get('/agent-runs/settings');
    return res.data?.settings || res.data || {};
  },

  async updateSettings(settings) {
    const res = await api.patch('/agent-runs/settings', settings);
    return res.data?.settings || res.data || {};
  },
};

// --- Shared domain labels ---------------------------------------------------
export const NOT_A_FIT_REASONS = [
  { id: 'has_good_website', label: 'Has good website' },
  { id: 'too_small_no_budget', label: 'Too small / no budget' },
  { id: 'outside_uganda', label: 'Outside Uganda' },
  { id: 'not_target_industry', label: 'Not target industry' },
  { id: 'already_contacted', label: 'Already contacted' },
];

export const NOT_A_FIT_REASON_LABELS = Object.fromEntries(
  NOT_A_FIT_REASONS.map((r) => [r.id, r.label]),
);

// Accepts either the stored reason id or its exact label and returns the label.
export function notAFitReasonLabel(value) {
  if (!value) return '';
  const raw = String(value).trim();
  if (NOT_A_FIT_REASON_LABELS[raw]) return NOT_A_FIT_REASON_LABELS[raw];
  const found = NOT_A_FIT_REASONS.find((r) => r.label.toLowerCase() === raw.toLowerCase());
  return found ? found.label : raw;
}

export const SOURCE_TYPE_LABELS = {
  web_search: 'Web search',
  uganda_directory: 'Uganda directory',
  rss_intent: 'RSS / intent feed',
  quick_capture: 'Quick-Capture',
  google_places: 'Google Maps',
  find_ug: 'Find.ug directory',
  nhfr_facilities: 'MoH NHFR facilities',
  licensing_lists: 'Licensing / association lists',
  professional_registers: 'Professional registers',
  jiji_ug: 'Jiji classifieds / local news',
  csv: 'CSV import',
  manual: 'Manual',
};

export const WEBSITE_GAP_STATUS_LABELS = {
  none: 'Website not listed',
  social_only: 'Social only',
  dead_or_placeholder: 'Dead / placeholder',
  active: 'Active website',
};

export const LEAD_GRADE_LABELS = { A: 'Grade A', B: 'Grade B', C: 'Grade C', D: 'Grade D' };

export const SOURCE_TYPE_ICONS = {
  web_search: 'search',
  uganda_directory: 'globe',
  rss_intent: 'bell',
  quick_capture: 'sparkles',
  google_places: 'target',
  find_ug: 'globe',
  nhfr_facilities: 'target',
  licensing_lists: 'check',
  professional_registers: 'briefcase',
  jiji_ug: 'search',
  csv: 'upload',
  manual: 'edit',
};

export const SIGNAL_STRENGTH_LABELS = {
  high_intent: 'High intent',
  medium_intent: 'Medium intent',
  directory_gap: 'Directory gap',
  business_prospect: 'Business prospect',
};

export function sourceTypeLabel(type) {
  return SOURCE_TYPE_LABELS[type] || (type ? String(type).replace(/_/g, ' ') : 'Unknown source');
}

export function contactHintsList(hints) {
  if (!hints) return { emails: [], phones: [], whatsapp: [], websites: [], social: [] };
  if (Array.isArray(hints)) {
    const flat = hints.map(String);
    return {
      emails: flat.filter((h) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h)),
      phones: flat.filter((h) => /^\+?[0-9()\-\s]{7,20}$/.test(h)),
      whatsapp: flat.filter((h) => /wa\.me|whatsapp/i.test(h)),
      websites: flat.filter((h) => /^https?:\/\//i.test(h)),
      social: [],
    };
  }
  const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  return {
    emails: arr(hints.emails || hints.email),
    phones: arr(hints.phones || hints.phone || hints.phone_numbers),
    whatsapp: arr(hints.whatsapp || hints.whatsapp_links || hints.whatsapp_url),
    websites: arr(hints.websites || hints.website || hints.website_url || hints.urls),
    social: arr(hints.social_urls || hints.social),
  };
}

export function normalizeSettings(raw) {
  const s = raw || {};
  const rawSources = s.sources ?? s.enabled_sources ?? {};
  let sources;
  if (Array.isArray(rawSources)) {
    sources = Object.fromEntries(rawSources.map((k) => [String(k), true]));
  } else if (rawSources && typeof rawSources === 'object') {
    sources = { ...rawSources };
  } else {
    sources = {};
  }
  return {
    enabled: s.enabled ?? s.daily_enabled ?? s.is_enabled ?? false,
    run_time: s.run_time ?? s.preferred_time ?? s.time ?? '09:00',
    max_candidates: Number(s.max_candidates ?? s.max_candidates_per_run ?? 25) || 25,
    auto_research_limit: Number(s.auto_research_limit ?? 12),
    sources,
    sourcesWasArray: Array.isArray(rawSources),
    raw: s,
  };
}

export const DEFAULT_SOURCE_OPTIONS = [
  ['google_places', 'Google Maps businesses (query packs + area grid)'],
  ['uganda_directory', 'Uganda directory listings'],
  ['find_ug', 'Find.ug category listings'],
  ['nhfr_facilities', 'MoH NHFR private facilities (Google-enriched)'],
  ['licensing_lists', 'Licensing & association lists (UTB, UHOA, MoES, UGAPRIVI)'],
  ['professional_registers', 'Professional registers (ULS, ICPAU, ERB)'],
  ['jiji_ug', 'Jiji classifieds + local-news searches'],
  ['web_search', 'Web search: SearXNG, DuckDuckGo, Bing + optional Exa Free Starter'],
  ['rss_intent', 'Intent keyword feeds'],
];

export function sourceOptionLabel(key) {
  const found = DEFAULT_SOURCE_OPTIONS.find(([k]) => k === key);
  if (found) return found[1];
  return String(key).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
