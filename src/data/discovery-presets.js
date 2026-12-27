// Kampala lead-generation search presets and qualification rules.
//
// This module is pure data + deterministic helpers. It contains NO business
// records, NO measured statistics and NO Google Places content. It only
// defines reusable search combinations (category x Kampala neighbourhood) and
// transparent policy rules for flagging a discovery result as a business
// "likely to need a website". Anything derived from a live Places result must
// still be independently verified by a person before it is saved to the CRM.

/**
 * Kampala neighbourhoods used as search locations.
 * `search_location` is appended to the category term to form the Places query.
 */
export const NEIGHBOURHOODS = [
  { id: 'kampala-cbd', label: 'Kampala CBD', search_location: 'Kampala CBD, Kampala, Uganda', aliases: ['city centre', 'central kampala'] },
  { id: 'ntinda', label: 'Ntinda', search_location: 'Ntinda, Kampala, Uganda', aliases: ['ntinda'] },
  { id: 'nakawa', label: 'Nakawa', search_location: 'Nakawa, Kampala, Uganda', aliases: ['nakawa'] },
  { id: 'bugolobi', label: 'Bugolobi', search_location: 'Bugolobi, Kampala, Uganda', aliases: ['bugolobi'] },
  { id: 'kololo', label: 'Kololo', search_location: 'Kololo, Kampala, Uganda', aliases: ['kololo'] },
  { id: 'kisementi', label: 'Kisementi', search_location: 'Kisementi, Kampala, Uganda', aliases: ['kisementi'] },
  { id: 'kabalagala', label: 'Kabalagala', search_location: 'Kabalagala, Kampala, Uganda', aliases: ['kabalagala'] },
  { id: 'makindye', label: 'Makindye', search_location: 'Makindye, Kampala, Uganda', aliases: ['makindye'] },
  { id: 'rubaga', label: 'Rubaga', search_location: 'Rubaga, Kampala, Uganda', aliases: ['rubaga'] },
  { id: 'bukoto', label: 'Bukoto', search_location: 'Bukoto, Kampala, Uganda', aliases: ['bukoto'] },
  { id: 'muyenga', label: 'Muyenga', search_location: 'Muyenga, Kampala, Uganda', aliases: ['muyenga'] },
  { id: 'kisaasi', label: 'Kisaasi', search_location: 'Kisaasi, Kampala, Uganda', aliases: ['kisaasi'] },
];

/**
 * Business categories aligned with DISCOVERY_CATEGORIES in constants.js.
 * `search_term` is the primary Places Text Search term; `alternate_terms` are
 * fallback queries when the primary term returns too few relevant results.
 * `service_fit` maps to TARGET_SERVICES in constants.js.
 */
export const CATEGORY_PRESETS = [
  { id: 'pharmacies', label: 'Pharmacies', search_term: 'pharmacies', alternate_terms: ['pharmacy', 'chemist'], service_fit: 'business_website' },
  { id: 'clinics', label: 'Clinics', search_term: 'clinics', alternate_terms: ['medical clinic', 'health centre'], service_fit: 'business_website' },
  { id: 'restaurants', label: 'Restaurants', search_term: 'restaurants', alternate_terms: ['restaurant', 'eatery'], service_fit: 'business_website' },
  { id: 'hotels', label: 'Hotels', search_term: 'hotels', alternate_terms: ['hotel', 'guest house'], service_fit: 'business_website' },
  { id: 'boutiques', label: 'Boutiques', search_term: 'boutiques', alternate_terms: ['clothing boutique', 'fashion shop'], service_fit: 'ecommerce_catalogue' },
  { id: 'supermarkets', label: 'Supermarkets', search_term: 'supermarkets', alternate_terms: ['supermarket', 'grocery store'], service_fit: 'ecommerce_catalogue' },
  { id: 'hardware-stores', label: 'Hardware stores', search_term: 'hardware stores', alternate_terms: ['hardware shop', 'building materials'], service_fit: 'ecommerce_catalogue' },
  { id: 'real-estate-agencies', label: 'Real estate agencies', search_term: 'real estate agencies', alternate_terms: ['real estate agency', 'property agent'], service_fit: 'landing_page' },
  { id: 'schools', label: 'Schools', search_term: 'schools', alternate_terms: ['school', 'nursery and primary school'], service_fit: 'landing_page' },
  { id: 'salons', label: 'Salons', search_term: 'salons', alternate_terms: ['hair salon', 'beauty salon'], service_fit: 'business_website' },
  { id: 'furniture-shops', label: 'Furniture shops', search_term: 'furniture shops', alternate_terms: ['furniture store', 'furniture workshop'], service_fit: 'ecommerce_catalogue' },
  { id: 'professional-services', label: 'Professional services', search_term: 'professional services', alternate_terms: ['accounting firm', 'law firm', 'consultancy'], service_fit: 'landing_page' },
];

/**
 * Full category x neighbourhood preset matrix.
 * Each entry is a ready-to-use Text Search query for the discovery page.
 */
export const SEARCH_PRESETS = CATEGORY_PRESETS.flatMap((category) => (
  NEIGHBOURHOODS.map((neighbourhood) => ({
    id: `${category.id}--${neighbourhood.id}`,
    category_id: category.id,
    category_label: category.label,
    category: category.label,
    location_id: neighbourhood.id,
    location_label: neighbourhood.label,
    location: neighbourhood.label,
    query: `${category.search_term} in ${neighbourhood.search_location}`,
    alternate_queries: category.alternate_terms.map((term) => `${term} in ${neighbourhood.search_location}`),
    service_fit: category.service_fit,
  }))
));

/**
 * Curated starting presets for the discovery page's quick-pick row.
 * Each points at one entry in SEARCH_PRESETS; the hint is product guidance,
 * not a claim or statistic about any business.
 */
export const QUICK_PRESETS = [
  { id: 'pharmacies-ntinda', preset_id: 'pharmacies--ntinda', label: 'Pharmacies in Ntinda', tag: 'Health', hint: 'Community pharmacies often rely on walk-ins and need a findable web presence.' },
  { id: 'clinics-bugolobi', preset_id: 'clinics--bugolobi', label: 'Clinics in Bugolobi', tag: 'Health', hint: 'Clinics benefit from service lists, directions and enquiry forms.' },
  { id: 'restaurants-kololo', preset_id: 'restaurants--kololo', label: 'Restaurants in Kololo', tag: 'Hospitality', hint: 'Menus, reservations and location details are high-intent searches.' },
  { id: 'hotels-cbd', preset_id: 'hotels--kampala-cbd', label: 'Hotels in Kampala CBD', tag: 'Hospitality', hint: 'Room and booking information is expected online by travellers.' },
  { id: 'boutiques-kisementi', preset_id: 'boutiques--kisementi', label: 'Boutiques in Kisementi', tag: 'Retail', hint: 'Catalogue and WhatsApp ordering pages help small retailers sell online.' },
  { id: 'supermarkets-nakawa', preset_id: 'supermarkets--nakawa', label: 'Supermarkets in Nakawa', tag: 'Retail', hint: 'Stock, delivery and opening hours are useful to publish online.' },
  { id: 'hardware-kabalagala', preset_id: 'hardware-stores--kabalagala', label: 'Hardware stores in Kabalagala', tag: 'Retail', hint: 'Product and quote requests are a strong fit for a simple catalogue site.' },
  { id: 'real-estate-kololo', preset_id: 'real-estate-agencies--kololo', label: 'Real estate agencies in Kololo', tag: 'Professional', hint: 'Listings and lead capture forms support higher-value enquiries.' },
  { id: 'schools-makindye', preset_id: 'schools--makindye', label: 'Schools in Makindye', tag: 'Education', hint: 'Admissions, fees and contact information are commonly searched.' },
  { id: 'salons-ntinda', preset_id: 'salons--ntinda', label: 'Salons in Ntinda', tag: 'Services', hint: 'Service menus, prices and booking links reduce back-and-forth calls.' },
  { id: 'furniture-cbd', preset_id: 'furniture-shops--kampala-cbd', label: 'Furniture shops in Kampala CBD', tag: 'Retail', hint: 'Photo catalogues help customers see products before visiting.' },
  { id: 'professional-services-nakawa', preset_id: 'professional-services--nakawa', label: 'Professional services in Nakawa', tag: 'Professional', hint: 'Credibility pages and enquiry forms build trust for service firms.' },
].map((quick) => {
  const preset = SEARCH_PRESETS.find((item) => item.id === quick.preset_id);
  return {
    ...quick,
    category: preset.category,
    location: preset.location,
    query: preset.query,
  };
});

/**
 * Policy thresholds for "business likely to need a website".
 * These are product rules (not measured statistics) and match the app's
 * standing guideline of 12+ reviews. They are deliberately conservative:
 * qualification is a triage hint, never a verified fact.
 */
export const QUALIFICATION_RULES = {
  min_review_count: 12,
  require_no_website: true,
  excluded_business_statuses: ['CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY'],
  active_business_status: 'OPERATIONAL',
  require_phone_for_qualified: true,
  low_rating_threshold: 3.5,
  review_statuses: ['qualified', 'needs_review', 'excluded'],
  verification_note: 'Google Places data is a starting signal only. Verify the website status and business details independently before saving a lead.',
};

function normalise(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function findCategoryPreset(category) {
  const needle = normalise(category);
  if (!needle) return null;
  return CATEGORY_PRESETS.find((c) => (
    normalise(c.label) === needle
    || c.id === needle
    || normalise(c.search_term) === needle
    || c.alternate_terms.some((term) => normalise(term) === needle)
  )) || null;
}

export function findNeighbourhood(location) {
  const needle = normalise(location);
  if (!needle) return null;
  return NEIGHBOURHOODS.find((n) => (
    normalise(n.label) === needle
    || n.id === needle
    || n.aliases.some((alias) => normalise(alias) === needle)
  )) || null;
}

export function getPresetById(id) {
  return SEARCH_PRESETS.find((preset) => preset.id === id) || null;
}

export function getPresetFor(category, location) {
  const cat = findCategoryPreset(category);
  const hood = findNeighbourhood(location);
  if (!cat || !hood) return null;
  return getPresetById(`${cat.id}--${hood.id}`);
}

/**
 * Build a Text Search query, preferring a known preset term/location and
 * falling back to the user's custom terms.
 */
export function buildSearchQuery({ category, location, custom_category, custom_location } = {}) {
  const effectiveCategory = category === 'Other' ? custom_category : category;
  const effectiveLocation = location === 'Other' ? custom_location : location;
  if (!effectiveCategory || !effectiveLocation) return '';

  const cat = findCategoryPreset(effectiveCategory);
  const hood = findNeighbourhood(effectiveLocation);
  const term = cat ? cat.search_term : String(effectiveCategory).trim();
  const place = hood ? hood.search_location : `${String(effectiveLocation).trim()}, Kampala, Uganda`;
  return `${term} in ${place}`;
}

/**
 * Deterministic triage of one normalized discovery result (the object returned
 * by google-places.js: place_id, name, phone, website_url, rating,
 * user_rating_count, business_status, ...).
 *
 * Returns status:
 *  - 'qualified'    : no website listed, active, 12+ reviews, contactable
 *  - 'needs_review' : promising but one requirement is missing/unclear
 *  - 'excluded'     : a hard disqualifier (website listed, closed, too few reviews)
 */
export function qualifyDiscoveryResult(result, rules = QUALIFICATION_RULES) {
  const r = result && typeof result === 'object' ? result : {};
  const reasons = [];
  const missingVerification = [];
  const signals = [];
  const whyMightNeedWebsite = [];

  const statusRaw = String(r.business_status || '').trim();
  const statusUpper = statusRaw.toUpperCase();
  const hasWebsite = Boolean(String(r.website_url || '').trim());
  const hasPhone = Boolean(String(r.phone || '').trim());
  const reviewCount = typeof r.user_rating_count === 'number' && Number.isFinite(r.user_rating_count)
    ? r.user_rating_count
    : null;
  const rating = typeof r.rating === 'number' && Number.isFinite(r.rating) ? r.rating : null;

  const excludedStatuses = (rules.excluded_business_statuses || []).map((s) => String(s).toUpperCase());
  const isExcludedStatus = statusUpper && excludedStatuses.includes(statusUpper);
  const isActiveStatus = statusUpper === String(rules.active_business_status || 'OPERATIONAL').toUpperCase();
  const meetsReviews = reviewCount !== null && reviewCount >= rules.min_review_count;
  const lowRating = rating !== null && rating < rules.low_rating_threshold;

  let status = 'qualified';

  // Hard disqualifiers
  if (isExcludedStatus) {
    status = 'excluded';
    reasons.push(`Business status is ${statusRaw} — not an active prospect.`);
  }
  if (rules.require_no_website && hasWebsite) {
    status = 'excluded';
    reasons.push('A website is listed in Google Places — exclude from no-website leads (assess for redesign separately if relevant).');
  }
  if (reviewCount !== null && reviewCount < rules.min_review_count) {
    status = 'excluded';
    reasons.push(`Only ${reviewCount} reviews — below the ${rules.min_review_count}-review minimum.`);
  }

  // Missing / uncertain information -> needs_review (unless already excluded)
  if (status !== 'excluded') {
    if (reviewCount === null) {
      status = 'needs_review';
      reasons.push('Review count was not provided — check the listing before qualifying.');
    }
    if (rules.require_phone_for_qualified && !hasPhone) {
      status = 'needs_review';
      reasons.push('No phone number listed — confirm a contact channel before outreach.');
    }
    if (!statusUpper) {
      status = 'needs_review';
      reasons.push('Business status was not provided — confirm the business is still open.');
    } else if (!isActiveStatus && !isExcludedStatus) {
      status = 'needs_review';
      reasons.push(`Business status is ${statusRaw} — confirm whether it is trading.`);
    }
    if (lowRating) {
      status = 'needs_review';
      reasons.push(`Rating is below ${rules.low_rating_threshold} — review the listing before prioritising.`);
    }
  }

  if (status === 'qualified') {
    reasons.push(`No website listed, active, ${reviewCount} reviews and a phone number is available.`);
  }

  // Human-readable signals and "why it might need a website" (facts only).
  if (!hasWebsite) {
    signals.push('no_website_listed');
    whyMightNeedWebsite.push('No website is listed in Google Places.');
  }
  if (isActiveStatus) {
    signals.push('operational');
    whyMightNeedWebsite.push('Listing shows the business as operational.');
  }
  if (meetsReviews) {
    signals.push('meets_review_minimum');
    whyMightNeedWebsite.push(`${reviewCount} Google reviews suggest an established customer base.`);
  }
  if (hasPhone) {
    signals.push('phone_available');
    whyMightNeedWebsite.push('A phone number is listed for outreach.');
  }
  if (lowRating) signals.push('low_rating');

  missingVerification.push('Website status from Google Places is unverified — confirm independently.');
  if (!hasPhone) missingVerification.push('Phone number missing from the discovery result.');
  if (reviewCount === null) missingVerification.push('Review count missing from the discovery result.');

  return {
    status,
    recommended_action: status === 'qualified'
      ? 'verify_and_add'
      : status === 'needs_review'
        ? 'manual_check'
        : 'skip',
    no_website_listed: !hasWebsite,
    meets_review_minimum: meetsReviews,
    review_count: reviewCount,
    min_review_count: rules.min_review_count,
    rating,
    signals,
    reasons,
    why_might_need_website: whyMightNeedWebsite,
    missing_verification: missingVerification,
    rules_version: '2026-12-21',
  };
}

export function qualifyDiscoveryResults(results, rules = QUALIFICATION_RULES) {
  if (!Array.isArray(results)) return [];
  return results.map((result) => ({
    ...result,
    qualification: qualifyDiscoveryResult(result, rules),
  }));
}

/**
 * Payload for the discovery page: presets plus the rules it should display.
 */
export function getDiscoveryPresetPayload() {
  return {
    neighbourhoods: NEIGHBOURHOODS.map(({ id, label, search_location }) => ({ id, label, search_location })),
    categories: CATEGORY_PRESETS.map(({ id, label, search_term, alternate_terms, service_fit }) => ({
      id, label, search_term, alternate_terms, service_fit,
    })),
    presets: SEARCH_PRESETS,
    quick_presets: QUICK_PRESETS,
    qualification_rules: QUALIFICATION_RULES,
    preset_count: SEARCH_PRESETS.length,
    note: 'Preset queries are starting points only; no business records or statistics are stored in this module.',
  };
}
