import { extractContactHints } from './contact-parser.js';
import { computeIntentScore, NOT_A_FIT_REASONS as INTENT_NOT_A_FIT_REASONS } from './intent-rules.js';
import { normalizeDomain, normalizeName, normalizePhone } from '../services/leads/lead-service.js';
import { computeLeadScore, classifyCategoryGroup, normalizeWebsiteGapStatus } from './lead-score.js';

// ---------------------------------------------------------------------------
// Normalized candidate interface shared by every discovery source adapter.
// ---------------------------------------------------------------------------
// A candidate is a PROPOSED signal. Nothing is added to the CRM until a person
// reviews it in the Signals Inbox (or the route explicitly promotes it).

export const CANDIDATE_SOURCE_TYPES = [
  'web_search',
  'uganda_directory',
  'rss_intent',
  'quick_capture',
  'google_places',
  'find_ug',
  'nhfr_facilities',
  'licensing_lists',
  'professional_registers',
  'jiji_ug',
  'csv',
  'manual',
];

export const SIGNAL_STRENGTHS = ['high_intent', 'medium_intent', 'directory_gap', 'business_prospect'];

const DIRECTORY_SOURCE_TYPES = new Set([
  'uganda_directory', 'find_ug', 'nhfr_facilities', 'licensing_lists',
  'professional_registers', 'jiji_ug', 'google_places',
]);

export const NOT_A_FIT_REASONS = INTENT_NOT_A_FIT_REASONS.map((reason) => reason.label);

export const UGANDA_LOCATION_RE = /\b(uganda|kampala|entebbe|jinja|mbarara|wakiso|gulu|mukono|kasese|masaka|mbale|lira|arua|fort portal|hoima|soroti|ntinda|bugolobi|kololo|nakawa|makindye|rubaga|kabalagala|kisementi|bukoto|muyenga|kisaasi)\b/i;

const STRONG_INTENT_RES = [
  /\b(?:need|needs|needed|looking for|searching for|want|wants|require|requires|hiring|recommend|recommendation)\b[^.!?\n]{0,60}\b(?:website|web developer|web designer|web design|landing page|online shop|e-?commerce|booking system|redesign|web presence|website developer)\b/i,
  /\b(?:build|create|design|develop|make|redo|revamp)\b[^.!?\n]{0,30}\b(?:a\s+|my\s+|our\s+)?(?:website|web ?site|online shop|landing page|booking system)\b/i,
  /\bwebsite (?:redesign|developer|designer|design|development)\b/i,
  /\bwho (?:can|does) (?:build|design|develop|make)\b[^.!?\n]{0,40}\b(?:website|site|shop)\b/i,
  /\b(?:my|our) (?:business|shop|clinic|hotel|restaurant|school|salon) (?:has no|doesn't have|lacks) (?:a )?website\b/i,
];

const GENERAL_INTENT_RE = /\b(?:website|web ?site|web developer|web designer|web design|landing page|online shop|e-?commerce|booking system|web hosting|domain name|seo|digital marketing)\b/i;

export function daysBetween(isoDate, now = new Date()) {
  const then = new Date(isoDate);
  if (Number.isNaN(then.getTime())) return null;
  const diff = now.getTime() - then.getTime();
  return Math.floor(diff / (24 * 60 * 60 * 1000));
}

/**
 * Deterministic 0-100 intent score + explainable "Why it matched" reasons.
 * Rules are documented in README and in the Local Website Leads data module.
 */
export function scoreIntent({
  text = '',
  title = '',
  snippet = '',
  contact_hints = {},
  signal_date = null,
  source_type = 'web_search',
  website_status = null,
  website_url = null,
  now = new Date(),
} = {}) {
  const hints = contact_hints && typeof contact_hints === 'object' ? contact_hints : {};
  const result = computeIntentScore({
    text: String(text || ''),
    title: String(title || ''),
    snippet: String(snippet || ''),
    signal_date,
    contact_hints: hints,
    source_type,
    website_status,
    website_url: website_url || hints.website_url || null,
    now,
  });
  return {
    intent_score: result.score,
    signal_strength: result.signal_strength,
    why_matched: result.reasons.map((r) => (r.evidence ? `${r.label}: ${r.evidence}` : r.label)),
  };
}

function uniqueStrings(list, max = 20) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  for (const item of list) {
    const value = String(item || '').trim();
    if (value) seen.add(value);
  }
  return [...seen].slice(0, max);
}

function normalizeHints(raw) {
  const hints = raw && typeof raw === 'object' ? raw : {};
  const whatsapp = uniqueStrings([...(hints.whatsapp || []), ...(hints.whatsapp_links || [])]);
  return {
    phones: uniqueStrings(hints.phones),
    emails: uniqueStrings(hints.emails),
    whatsapp,
    whatsapp_links: whatsapp,
    urls: uniqueStrings(hints.urls, 50),
    social_urls: uniqueStrings(hints.social_urls, 20),
    website_url: hints.website_url || null,
  };
}

/**
 * Coerce any adapter output into the single normalized candidate shape.
 */
export function normalizeCandidate(input = {}, { now = new Date() } = {}) {
  const sourceType = CANDIDATE_SOURCE_TYPES.includes(input.source_type) ? input.source_type : 'web_search';
  const textForHints = [input.title, input.snippet, input.raw_text].filter(Boolean).join('\n');
  const extracted = extractContactHints(textForHints, {
    baseUrl: input.source_url || null,
    websiteCandidates: input.website_url ? [input.website_url] : [],
  });
  const providedHints = normalizeHints(input.contact_hints);
  const whatsapp = uniqueStrings([...(providedHints.whatsapp || []), ...extracted.whatsapp]);
  const contact_hints = {
    phones: uniqueStrings([...(providedHints.phones || []), ...extracted.phones]),
    emails: uniqueStrings([...(providedHints.emails || []), ...extracted.emails]),
    whatsapp,
    whatsapp_links: whatsapp,
    urls: uniqueStrings([...(providedHints.urls || []), ...extracted.urls], 50),
    social_urls: uniqueStrings([...(providedHints.social_urls || []), ...extracted.social_urls], 20),
  };
  const website_url = input.website_url || providedHints.website_url || extracted.website_url || null;
  contact_hints.website_url = website_url;
  // Never substitute discovery/crawl time for the publication date of a buying
  // signal. Directory adapters often run today even when the business listing
  // is years old, so their dates are ignored unless explicitly source-verified.
  const signal_date = input.signal_date && (input.signal_date_is_observed === true || !DIRECTORY_SOURCE_TYPES.has(sourceType))
    ? input.signal_date : null;
  const title = String(input.title || input.business_name || '').trim().slice(0, 300);
  const business_name = String(input.business_name || title || '').trim().slice(0, 200);
  const snippet = String(input.snippet || input.raw_text || '').trim().slice(0, 1500);

  const scored = scoreIntent({
    text: `${title}\n${snippet}`,
    title,
    snippet,
    contact_hints,
    signal_date,
    source_type: sourceType,
    website_status: input.website_status || null,
    website_url,
    now,
  });

  const category = input.category ? String(input.category).slice(0, 120) : null;
  const area = input.area ? String(input.area).slice(0, 120) : null;
  const address = input.address ? String(input.address).slice(0, 300) : null;
  const category_group = input.category_group || classifyCategoryGroup(category, title || business_name);
  const website_gap_status = normalizeWebsiteGapStatus({
    website_url,
    website_status: input.website_status || null,
    website_gap_status: input.website_gap_status || null,
    social_urls: contact_hints.social_urls,
  });
  const phone_normalized = normalizePhone(contact_hints.phones[0] || '') || null;
  const has_whatsapp = Boolean(input.has_whatsapp) || (contact_hints.whatsapp?.length || 0) > 0;
  const leadScore = computeLeadScore({
    website_url,
    website_status: input.website_status || null,
    website_gap_status,
    category,
    title: title || business_name,
    category_group,
    rating: input.rating ?? input.source_meta?.rating ?? null,
    review_count: input.review_count ?? input.source_meta?.review_count ?? null,
    last_review_date: input.last_review_date ?? null,
    has_hours: Boolean(input.has_hours ?? input.source_meta?.has_hours),
    has_photos: Boolean(input.has_photos ?? input.source_meta?.has_photos),
    photos_count: input.photos_count ?? input.source_meta?.photos_count ?? null,
    address,
    contact_hints,
    has_whatsapp,
    website_verified: Boolean(input.website_verified),
    verified_at: input.verified_at || null,
    source_meta: input.source_meta || {},
    website_audit: input.website_audit || null,
    business_name,
  }, { now });

  return {
    source_type: sourceType,
    source_name: String(input.source_name || '').trim().slice(0, 200) || 'Unknown source',
    source_url: input.source_url ? String(input.source_url).slice(0, 1000) : null,
    title,
    business_name,
    snippet,
    category,
    category_group,
    area,
    address,
    website_url: website_url ? String(website_url).slice(0, 1000) : null,
    website_status: input.website_status || (website_url ? 'exists' : 'unknown'),
    website_gap_status,
    contact_hints,
    signal_date,
    signal_strength: input.signal_strength || scored.signal_strength,
    intent_score: input.intent_score ?? scored.intent_score,
    why_matched: Array.isArray(input.why_matched) && input.why_matched.length > 0 ? input.why_matched : scored.why_matched,
    phone_normalized,
    has_whatsapp,
    last_review_date: input.last_review_date || null,
    source: input.source || input.source_name || null,
    license_status: input.license_status || null,
    rating: input.rating ?? input.source_meta?.rating ?? null,
    review_count: input.review_count ?? input.source_meta?.review_count ?? null,
    has_hours: Boolean(input.has_hours ?? input.source_meta?.has_hours),
    has_photos: Boolean(input.has_photos ?? input.source_meta?.has_photos),
    photos_count: input.photos_count ?? input.source_meta?.photos_count ?? null,
    lead_score: leadScore.score,
    lead_grade: leadScore.grade,
    score_reason_codes: [...leadScore.reason_codes, ...(leadScore.deductions || []).map((item) => item.code), ...(leadScore.observations || []).map((item) => item.code)],
    score_reasons: [...leadScore.reasons, ...(leadScore.deductions || []), ...(leadScore.observations || [])],
    lead_score_flags: leadScore.flags,
    source_meta: input.source_meta && typeof input.source_meta === 'object' ? input.source_meta : {},
    website_lookup: input.website_lookup || input.source_meta?.website_lookup || null,
    website_audit: input.website_audit && typeof input.website_audit === 'object' ? input.website_audit : null,
  };
}

/**
 * Convert a candidate to the `lead_signals` table row shape.
 */
export function candidateToSignalRow(candidate, ownerId, extra = {}) {
  return {
    owner_id: ownerId,
    lead_id: null,
    source_type: candidate.source_type,
    source_name: candidate.source_name,
    source_url: candidate.source_url,
    title: candidate.title,
    snippet: candidate.snippet,
    contact_hints: candidate.contact_hints,
    website_url: candidate.website_url,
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
    source: candidate.source || candidate.source_name || null,
    license_status: candidate.license_status || null,
    rating: candidate.rating ?? null,
    review_count: candidate.review_count ?? null,
    lead_score: candidate.lead_score ?? null,
    lead_grade: candidate.lead_grade || null,
    score_reason_codes: candidate.score_reason_codes || [],
    score_reasons: candidate.score_reasons || [],
    signal_date: candidate.signal_date,
    signal_strength: candidate.signal_strength,
    status: 'new',
    dismiss_reason: null,
    intent_score: candidate.intent_score,
    why_matched: candidate.why_matched,
    website_lookup: candidate.website_lookup || null,
    website_audit: candidate.website_audit || null,
    ...extra,
  };
}

/**
 * Identity keys used to dedupe candidates against leads, dismissed signals and
 * other candidates in the same batch.
 */
export function candidateIdentities(candidate) {
  const identities = [];
  const name = normalizeName(candidate.business_name || candidate.title);
  if (name && name.length >= 3) identities.push(`name:${name}`);
  const phone = normalizePhone(candidate.phone_normalized || (candidate.contact_hints?.phones || [])[0] || '');
  if (phone) identities.push(`phone:${phone}`);
  const rawAddress = String(candidate.address || '').toLowerCase();
  const address = rawAddress.replace(/[^a-z0-9]+/g, ' ').trim();
  // Only use an address identity when it is specific enough (street/plot/etc.)
  // so a bare city/district name never collapses distinct businesses.
  const specificAddress = address.length >= 10
    && (/\d/.test(rawAddress) || /\b(plot|floor|suite|building|road|street|avenue|close|lane|drive|chambers?|plaza|mall|tower|complex|arcade)\b/.test(rawAddress));
  if (specificAddress) identities.push(`address:${address}`);
  const email = (candidate.contact_hints?.emails || [])[0];
  if (email) identities.push(`email:${String(email).toLowerCase()}`);
  const domain = normalizeDomain(candidate.website_url || '');
  if (domain) identities.push(`domain:${domain}`);
  // A source_url is only a business identity for single-listing sources. For
  // dataset/list sources (NHFR CSV, licensing/register PDFs) every row shares
  // the same dataset URL, so name/phone/address identities are used instead.
  const urlIdentityTypes = new Set([
    'web_search', 'uganda_directory', 'find_ug', 'jiji_ug', 'quick_capture', 'rss_intent', 'google_places',
  ]);
  const sourceUrl = String(candidate.source_url || '').trim().toLowerCase().replace(/\/$/, '');
  if (sourceUrl && urlIdentityTypes.has(candidate.source_type)) identities.push(`url:${sourceUrl}`);
  return identities;
}

export function candidateDedupeKey(candidate) {
  return candidateIdentities(candidate)[0] || '';
}
