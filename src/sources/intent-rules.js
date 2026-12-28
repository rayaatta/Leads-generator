// Intent-score rules for multi-source Uganda lead candidates.
//
// Deterministic, explainable scoring (0-100). Pure functions, no I/O.
// Documented in docs/INTENT_SCORING_RULES.md for Backend and Frontend.
//
// Design goals:
// - Boost signals that show a real, current need for a website/web service.
// - Never award points for facts we do not have (missing date = 0, etc.).
// - Always return "why it matched" reasons so the UI can explain the score.
// - Keep the existing 0-100 Website Gap Score (scoring-service.js) untouched.

import {
  detectUgandaLocation,
  matchIntentKeywords,
} from './uganda-queries.js';

export const INTENT_SOURCE_TYPES = [
  'web_search',
  'uganda_directory',
  'find_ug',
  'nhfr_facilities',
  'licensing_lists',
  'professional_registers',
  'jiji_ug',
  'rss_intent',
  'quick_capture',
  'google_places',
  'csv',
  'manual',
];

export const SIGNAL_STRENGTHS = ['high_intent', 'medium_intent', 'directory_gap', 'business_prospect'];

// Directory/registry records prove that a business exists, not that it recently
// expressed a need. Their crawl/import timestamp must never be treated as a
// fresh buying signal. Only dated public requests or manually captured source
// events can earn recency points.
export const DIRECTORY_SOURCE_TYPES = new Set([
  'uganda_directory', 'find_ug', 'nhfr_facilities', 'licensing_lists',
  'professional_registers', 'jiji_ug', 'google_places',
]);

/**
 * Maximum points per component. Total = 100.
 * Keyword component is a tier (best matching tier wins, not summed).
 */
export const INTENT_SCORE_WEIGHTS = {
  keyword: {
    explicit_need: 35,
    service_terms: 20,
    gap_terms: 10,
    directory_gap: 15,
    none: 0,
  },
  recency: {
    within_7_days: 25,
    within_30_days: 18,
    within_90_days: 10,
    older: 0,
    unknown: 0,
  },
  uganda_location: {
    uganda_or_location: 20,
    ugandan_phone_only: 12,
    none: 0,
  },
  contact: {
    phone_or_whatsapp: 20,
    email_only: 12,
    social_or_website_only: 5,
    none: 0,
  },
};

/**
 * Badges shown in the UI. Website opportunity is scored separately; these
 * badges describe the strength of evidence that a business wants web work.
 */
export const INTENT_BADGES = {
  high_intent: 'High Intent',
  medium_intent: 'Medium Intent',
  directory_gap: 'Directory Lead',
  business_prospect: 'Business Prospect',
};

/**
 * Quick "Not a Fit" reasons. Exact labels match the spec and the frontend
 * dismissal buttons. Stored in lead_signals.dismiss_reason / leads.not_a_fit_reason.
 */
export const NOT_A_FIT_REASONS = [
  { id: 'has_good_website', label: 'Has good website' },
  { id: 'too_small_no_budget', label: 'Too small / no budget' },
  { id: 'outside_uganda', label: 'Outside Uganda' },
  { id: 'not_target_industry', label: 'Not target industry' },
  { id: 'already_contacted', label: 'Already contacted' },
];

export const NOT_A_FIT_REASON_LABELS = Object.fromEntries(
  NOT_A_FIT_REASONS.map((reason) => [reason.id, reason.label]),
);

/** Map a stored reason label back to its slug (accepts either). */
export function normalizeNotAFitReason(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (NOT_A_FIT_REASON_LABELS[raw]) return raw;
  const found = NOT_A_FIT_REASONS.find(
    (reason) => reason.label.toLowerCase() === raw.toLowerCase(),
  );
  return found ? found.id : null;
}

function daysBetween(later, earlier) {
  return Math.floor((later.getTime() - earlier.getTime()) / (24 * 60 * 60 * 1000));
}

function parseDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function collectContact(input) {
  const hints = input.contact_hints && typeof input.contact_hints === 'object'
    ? input.contact_hints
    : {};
  const phones = []
    .concat(hints.phones || [], hints.phone || [], input.phone || [])
    .filter(Boolean);
  const emails = []
    .concat(hints.emails || [], hints.email || [], input.email || [])
    .filter(Boolean);
  const whatsapp = []
    .concat(hints.whatsapp || [], hints.whatsapp_links || [], input.whatsapp || [])
    .filter(Boolean);
  const social = []
    .concat(hints.social || [], hints.social_links || [])
    .filter(Boolean);
  const website = input.website_url || hints.website || hints.website_url || null;
  return {
    phones,
    emails,
    whatsapp,
    social,
    website,
    has_phone_or_whatsapp: phones.length > 0 || whatsapp.length > 0,
    has_email: emails.length > 0,
    has_social_or_website: Boolean(website) || social.length > 0,
  };
}

/**
 * Compute the 0-100 intent score for a candidate or signal.
 *
 * @param {object} input
 * @param {string} [input.text] combined title + snippet + post body
 * @param {string} [input.title]
 * @param {string} [input.snippet]
 * @param {string} [input.source_type] one of INTENT_SOURCE_TYPES
 * @param {string|Date} [input.signal_date] observed publication/request date, never crawl time
 * @param {boolean} [input.signal_date_is_observed] explicit confirmation that the date came from the source
 * @param {object} [input.contact_hints] { phones, emails, whatsapp, social }
 * @param {string} [input.website_url]
 * @param {string} [input.website_status] no_website|exists|needs_improvement|unavailable|not_verified
 * @param {Date} [input.now] injectable clock for deterministic tests
 * @returns {{
 *   score: number,
 *   signal_strength: 'high_intent'|'medium_intent'|'directory_gap'|'business_prospect',
 *   badge: string,
 *   matched_keywords: object,
 *   reasons: Array<{key:string,label:string,points:number,evidence:string}>,
 *   flags: object
 * }}
 */
export function computeIntentScore(input = {}) {
  const now = input.now instanceof Date ? input.now : new Date(input.now || Date.now());
  const combined = [input.title, input.snippet, input.text]
    .filter(Boolean)
    .join(' \n ');

  const sourceType = INTENT_SOURCE_TYPES.includes(input.source_type)
    ? input.source_type
    : 'manual';
  const keywords = matchIntentKeywords(combined);
  const location = detectUgandaLocation(combined);
  const contact = collectContact(input);
  // Directory/registry descriptions are business facts, not the business
  // owner's buying-intent statement. Keep their website gap classification,
  // but never treat directory copy as a request for web services.
  const hasObservableIntentSource = !DIRECTORY_SOURCE_TYPES.has(sourceType);
  const intentKeywords = hasObservableIntentSource ? keywords : {
    explicit_need: [], service_terms: [], gap_terms: [],
  };

  const websiteStatus = input.website_status || null;
  const websiteMissingOrBroken = websiteStatus === 'no_website'
    || websiteStatus === 'unavailable'
    || websiteStatus === 'none'
    || websiteStatus === 'social_only'
    || websiteStatus === 'dead_or_placeholder'
    || (!['missing', 'broken', 'exists', 'active'].includes(websiteStatus)
      && (sourceType === 'uganda_directory' || sourceType === 'find_ug' || sourceType === 'nhfr_facilities' || sourceType === 'licensing_lists' || sourceType === 'professional_registers' || sourceType === 'jiji_ug')
      && !contact.website);
  const isDirectoryGap = (sourceType === 'uganda_directory' || sourceType === 'google_places' || sourceType === 'find_ug' || sourceType === 'nhfr_facilities' || sourceType === 'licensing_lists' || sourceType === 'professional_registers' || sourceType === 'jiji_ug')
    && websiteMissingOrBroken;

  const reasons = [];
  const add = (key, label, points, evidence) => {
    if (points <= 0) return;
    reasons.push({ key, label, points, evidence });
  };

  // 1. Web/design keywords (best tier wins, max 35)
  let keywordPoints = 0;
  let keywordTier = 'none';
  if (intentKeywords.explicit_need.length > 0) {
    keywordTier = 'explicit_need';
    keywordPoints = INTENT_SCORE_WEIGHTS.keyword.explicit_need;
    add('explicit_web_keyword', 'Explicitly asking for a website / web developer', keywordPoints,
      `Matched: "${intentKeywords.explicit_need[0]}"`);
  } else if (intentKeywords.service_terms.length > 0) {
    keywordTier = 'service_terms';
    keywordPoints = INTENT_SCORE_WEIGHTS.keyword.service_terms;
    add('web_service_keyword', 'Mentions website / design services', keywordPoints,
      `Matched: "${intentKeywords.service_terms[0]}"`);
  } else if (intentKeywords.gap_terms.length > 0) {
    keywordTier = 'gap_terms';
    keywordPoints = INTENT_SCORE_WEIGHTS.keyword.gap_terms;
    add('web_gap_keyword', 'Shows a WhatsApp/Facebook-only web gap', keywordPoints,
      `Matched: "${intentKeywords.gap_terms[0]}"`);
  } else if (isDirectoryGap) {
    keywordTier = 'directory_gap';
    keywordPoints = INTENT_SCORE_WEIGHTS.keyword.directory_gap;
    add('directory_website_gap', 'Directory listing without a working website', keywordPoints,
      `Source ${sourceType} with website status "${websiteStatus || 'missing'}".`);
  }

  // 2. Recency (max 25)
  const signalDateIsUsable = input.signal_date_is_observed !== false && !DIRECTORY_SOURCE_TYPES.has(sourceType);
  const signalDate = signalDateIsUsable ? parseDate(input.signal_date) : null;
  let ageDays = null;
  let recencyPoints = 0;
  if (signalDate) {
    ageDays = Math.max(0, daysBetween(now, signalDate));
    if (ageDays <= 7) recencyPoints = INTENT_SCORE_WEIGHTS.recency.within_7_days;
    else if (ageDays <= 30) recencyPoints = INTENT_SCORE_WEIGHTS.recency.within_30_days;
    else if (ageDays <= 90) recencyPoints = INTENT_SCORE_WEIGHTS.recency.within_90_days;
    if (recencyPoints > 0) {
      add('recency', 'Recent signal', recencyPoints, `${ageDays} day(s) old.`);
    }
  }

  // 3. Uganda location match (max 20)
  let locationPoints = 0;
  if (location.uganda) {
    locationPoints = INTENT_SCORE_WEIGHTS.uganda_location.uganda_or_location;
    const evidence = location.locations.length > 0
      ? `Location: ${location.locations.slice(0, 3).join(', ')}`
      : location.evidence.ugandan_phone
        ? 'Ugandan phone number format detected'
        : 'Uganda country term detected';
    add('uganda_location', 'Uganda location match', locationPoints, evidence);
  } else if (location.evidence.ugandan_phone) {
    locationPoints = INTENT_SCORE_WEIGHTS.uganda_location.ugandan_phone_only;
    add('uganda_phone', 'Ugandan phone format', locationPoints, 'Phone number uses +256 / 07x format.');
  }

  // 4. Direct contact availability (max 20)
  let contactPoints = 0;
  let contactTier = 'none';
  if (contact.has_phone_or_whatsapp) {
    contactTier = 'phone_or_whatsapp';
    contactPoints = INTENT_SCORE_WEIGHTS.contact.phone_or_whatsapp;
    add('direct_contact', 'Direct phone / WhatsApp available', contactPoints,
      contact.phones.length > 0 ? `Phone: ${contact.phones[0]}` : `WhatsApp: ${contact.whatsapp[0]}`);
  } else if (contact.has_email) {
    contactTier = 'email_only';
    contactPoints = INTENT_SCORE_WEIGHTS.contact.email_only;
    add('email_contact', 'Email contact available', contactPoints, `Email: ${contact.emails[0]}`);
  } else if (contact.has_social_or_website) {
    contactTier = 'social_or_website_only';
    contactPoints = INTENT_SCORE_WEIGHTS.contact.social_or_website_only;
    add('social_contact', 'Social / website link available', contactPoints,
      contact.website ? `Website: ${contact.website}` : `Social: ${contact.social[0]}`);
  }

  const rawScore = keywordPoints + recencyPoints + locationPoints + contactPoints;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  // High Intent is reserved for an explicit request for web work. A fresh
  // directory crawl, Ugandan location and public phone number only establish
  // that this is a reachable business prospect, not that it wants to buy.
  let signalStrength;
  if (keywordTier === 'explicit_need') {
    signalStrength = 'high_intent';
  } else if (isDirectoryGap && keywordTier !== 'service_terms') {
    signalStrength = 'directory_gap';
  } else if (keywordTier === 'service_terms' || keywordTier === 'gap_terms') {
    signalStrength = 'medium_intent';
  } else {
    signalStrength = 'business_prospect';
  }

  return {
    score,
    signal_strength: signalStrength,
    badge: INTENT_BADGES[signalStrength],
    matched_keywords: intentKeywords,
    reasons,
    flags: {
      source_type: sourceType,
      keyword_tier: keywordTier,
      website_missing_or_broken: websiteMissingOrBroken,
      is_directory_gap: isDirectoryGap,
      uganda_match: location.uganda,
      locations: location.locations,
      age_days: ageDays,
      recency_eligible: signalDateIsUsable,
      contact_tier: contactTier,
    },
  };
}

/**
 * Convenience: derive the display badge for a lead/signal.
 * Priority is evidence-based; "Website Gap" is
 * reserved for the verified Website Gap Score and is not returned here.
 */
export function intentBadgeFor(signalStrength) {
  return INTENT_BADGES[signalStrength] || null;
}

/** True when a lead/signal matches a valid Not-a-Fit reason. */
export function isValidNotAFitReason(value) {
  return normalizeNotAFitReason(value) !== null;
}
