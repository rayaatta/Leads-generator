// Uganda / Kampala ICP-driven search queries and intent keywords.
//
// Pure data + deterministic helpers for the multi-source lead engine.
// There are NO business records and NO statistics in this file. Every query is
// a search-engine query string or a launch link; the app never scrapes gated
// social platforms (Facebook, LinkedIn, Instagram, X). Social/community queries
// are meant to be opened in Google / DuckDuckGo / Bing by the user, or read
// through public search results where the search provider allows it.

/**
 * Uganda locations used to build location-targeted queries and to detect a
 * location match in captured text. `type` distinguishes Kampala divisions /
 * suburbs from other Ugandan towns.
 */
export const UGANDAN_LOCATIONS = [
  { id: 'kampala', label: 'Kampala', type: 'city', aliases: ['kampala', 'kla', 'central division', 'kcca'] },
  { id: 'ntinda', label: 'Ntinda', type: 'suburb', aliases: ['ntinda'] },
  { id: 'nakawa', label: 'Nakawa', type: 'suburb', aliases: ['nakawa'] },
  { id: 'bugolobi', label: 'Bugolobi', type: 'suburb', aliases: ['bugolobi'] },
  { id: 'kololo', label: 'Kololo', type: 'suburb', aliases: ['kololo'] },
  { id: 'kisementi', label: 'Kisementi', type: 'suburb', aliases: ['kisementi'] },
  { id: 'kabalagala', label: 'Kabalagala', type: 'suburb', aliases: ['kabalagala'] },
  { id: 'makindye', label: 'Makindye', type: 'suburb', aliases: ['makindye'] },
  { id: 'rubaga', label: 'Rubaga', type: 'suburb', aliases: ['rubaga', 'lubaga'] },
  { id: 'bukoto', label: 'Bukoto', type: 'suburb', aliases: ['bukoto'] },
  { id: 'muyenga', label: 'Muyenga', type: 'suburb', aliases: ['muyenga'] },
  { id: 'kisaasi', label: 'Kisaasi', type: 'suburb', aliases: ['kisaasi'] },
  { id: 'entebbe', label: 'Entebbe', type: 'town', aliases: ['entebbe'] },
  { id: 'jinja', label: 'Jinja', type: 'town', aliases: ['jinja'] },
  { id: 'mbarara', label: 'Mbarara', type: 'town', aliases: ['mbarara'] },
  { id: 'wakiso', label: 'Wakiso', type: 'town', aliases: ['wakiso'] },
  { id: 'mukono', label: 'Mukono', type: 'town', aliases: ['mukono'] },
  { id: 'gulu', label: 'Gulu', type: 'town', aliases: ['gulu'] },
  { id: 'mbale', label: 'Mbale', type: 'town', aliases: ['mbale'] },
  { id: 'masaka', label: 'Masaka', type: 'town', aliases: ['masaka'] },
  { id: 'fort-portal', label: 'Fort Portal', type: 'town', aliases: ['fort portal', 'fortportal'] },
  { id: 'kira', label: 'Kira', type: 'town', aliases: ['kira'] },
  { id: 'nansana', label: 'Nansana', type: 'town', aliases: ['nansana'] },
];

/** Broad country terms that count as a Uganda location match. */
export const UGANDA_COUNTRY_ALIASES = ['uganda', 'ugandan', '+256', '256', 'ug'];

/**
 * Intent keywords grouped by signal quality.
 * - `explicit_need`: the author is openly asking for a website / developer.
 * - `service_terms`: mentions the service or deliverable (weaker on its own).
 * - `gap_terms`: business presence that hints at an unmet web need.
 * All matching is case-insensitive substring/word matching in intent-rules.js.
 */
export const INTENT_KEYWORDS = {
  explicit_need: [
    'looking for a web developer',
    'looking for a web designer',
    'looking for a website developer',
    'looking for a website designer',
    'need a website',
    'need a web developer',
    'need a website developer',
    'need someone to build',
    'want a website',
    'need a website built',
    'website needed',
    'looking for someone to build my website',
    'looking for someone to build a website',
    'can anyone recommend a web',
    'recommend a web developer',
    'recommend a website designer',
    'who knows a good web developer',
    'where can i get a website',
    'how much to build a website',
    'website quotation',
    'website quote',
    'request a quote',
  ],
  service_terms: [
    'web developer',
    'website developer',
    'web designer',
    'website designer',
    'web design',
    'website design',
    'website development',
    'build a website',
    'build my website',
    'website redesign',
    'redesign my website',
    'redesign website',
    'landing page',
    'ecommerce website',
    'e-commerce website',
    'online shop',
    'online store',
    'booking system',
    'booking website',
    'company website',
    'business website',
    'website',
    'domain name',
    'hosting',
  ],
  gap_terms: [
    'no website',
    'not online',
    'only on whatsapp',
    'whatsapp only',
    'facebook only',
    'instagram only',
    'dm to order',
    'dm for orders',
    'call or whatsapp',
    'call for bookings',
    'for bookings call',
    'order via whatsapp',
    'menu on whatsapp',
    'catalogue on whatsapp',
    'price list on whatsapp',
  ],
};

/** Category terms for business-gap queries (aligned with discovery categories). */
export const BUSINESS_GAP_CATEGORIES = [
  { id: 'health', label: 'Health', terms: ['clinic', 'pharmacy', 'chemist', 'health centre'] },
  { id: 'hospitality', label: 'Hospitality', terms: ['hotel', 'restaurant', 'guest house', 'cafe'] },
  { id: 'retail', label: 'Retail', terms: ['boutique', 'supermarket', 'hardware', 'furniture shop'] },
  { id: 'education', label: 'Education', terms: ['school', 'nursery', 'academy'] },
  { id: 'services', label: 'Services', terms: ['salon', 'spa', 'laundry', 'car wash'] },
  { id: 'professional', label: 'Professional', terms: ['real estate', 'accountant', 'law firm', 'consultancy'] },
];

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Query groups. Each template uses `{location}`. Every query is assigned a
 * `signal_strength` hint used by the UI / agent runner to pre-sort signals.
 * These are product heuristics, not measured statistics.
 */
export const QUERY_GROUPS = [
  {
    id: 'explicit_intent',
    label: 'Explicit "I need a website" searches',
    description: 'People openly asking for a website, web developer or quote.',
    source_type: 'web_search',
    default_signal_strength: 'high_intent',
    templates: [
      { id: 'looking-web-developer', template: '"looking for a web developer" {location}', signal_strength: 'high_intent' },
      { id: 'looking-website-designer', template: '"looking for a website designer" {location}', signal_strength: 'high_intent' },
      { id: 'need-website', template: '"need a website" {location}', signal_strength: 'high_intent' },
      { id: 'need-website-built', template: '"need a website built" {location}', signal_strength: 'high_intent' },
      { id: 'want-website', template: '"want a website" {location}', signal_strength: 'high_intent' },
      { id: 'need-web-developer', template: '"need a web developer" {location}', signal_strength: 'high_intent' },
      { id: 'recommend-web-designer', template: '"can anyone recommend a web designer" {location}', signal_strength: 'high_intent' },
      { id: 'recommend-web-developer', template: '"recommend a web developer" {location}', signal_strength: 'high_intent' },
      { id: 'where-get-website', template: '"where can I get a website made" {location}', signal_strength: 'high_intent' },
      { id: 'website-quote', template: '"website quote" OR "website quotation" {location}', signal_strength: 'high_intent' },
      { id: 'how-much-website', template: '"how much to build a website" {location}', signal_strength: 'high_intent' },
      { id: 'website-redesign', template: '"redesign my website" {location}', signal_strength: 'high_intent' },
      { id: 'ecommerce-website', template: '"need an online shop" OR "need an ecommerce website" {location}', signal_strength: 'high_intent' },
      { id: 'booking-system', template: '"need a booking system" {location}', signal_strength: 'high_intent' },
    ],
  },
  {
    id: 'community_social',
    label: 'Community / group searches (public search links only)',
    description: 'Search-engine queries scoped to public community posts. Open the link or paste the post; never scrape gated platforms.',
    source_type: 'web_search',
    default_signal_strength: 'high_intent',
    templates: [
      { id: 'fb-groups-website', template: 'site:facebook.com/groups "website" {location}', signal_strength: 'high_intent' },
      { id: 'fb-groups-web-developer', template: 'site:facebook.com/groups "web developer" {location}', signal_strength: 'high_intent' },
      { id: 'fb-groups-need-website', template: 'site:facebook.com/groups "need a website" Uganda', signal_strength: 'high_intent' },
      { id: 'fb-groups-online-shop', template: 'site:facebook.com/groups "online shop" {location}', signal_strength: 'medium_intent' },
      { id: 'reddit-uganda-website', template: 'site:reddit.com/r/Uganda "website" developer', signal_strength: 'high_intent' },
      { id: 'reddit-uganda-webdesign', template: 'site:reddit.com "website" {location} developer', signal_strength: 'high_intent' },
      { id: 'reddit-uganda-business', template: 'site:reddit.com/r/Uganda "website" business', signal_strength: 'medium_intent' },
      { id: 'fb-groups-recommend', template: 'site:facebook.com/groups "recommend" "web designer" {location}', signal_strength: 'high_intent' },
      { id: 'x-website-request', template: 'site:x.com "need a website" {location}', signal_strength: 'high_intent' },
    ],
  },
  {
    id: 'business_gap',
    label: 'Business-gap searches (local businesses with no obvious website)',
    description: 'Find local businesses whose public presence looks WhatsApp/Facebook-only or lacks an HTTPS site.',
    source_type: 'web_search',
    default_signal_strength: 'directory_gap',
    templates: [
      { id: 'gap-broad', template: '"{location}" clinic OR hotel OR restaurant OR school -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-retail', template: '"{location}" pharmacy OR boutique OR salon OR "hardware" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-health', template: '"{location}" clinic OR pharmacy "call" OR "WhatsApp" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-hospitality', template: '"{location}" restaurant OR hotel "menu" OR "bookings" "WhatsApp" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-education', template: '"{location}" school OR nursery "admissions" "call" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-services', template: '"{location}" salon OR spa OR laundry "bookings" "WhatsApp" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-retail-catalogue', template: '"{location}" boutique OR "furniture shop" "DM to order" OR "order via WhatsApp" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-professional', template: '"{location}" "real estate" OR "accounting firm" "call us" -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-contact-only', template: '"{location}" "located at" "call or WhatsApp" -site:facebook.com -"https"', signal_strength: 'directory_gap' },
      { id: 'gap-directory-yellow', template: 'site:yellow.ug {location} pharmacy OR clinic OR restaurant', signal_strength: 'directory_gap' },
      { id: 'gap-directory-findug', template: 'site:find.ug {location} clinic OR salon OR school', signal_strength: 'directory_gap' },
      { id: 'gap-directory-jiji', template: 'site:jiji.ug {location} "business services" OR "repair" OR "salon"', signal_strength: 'directory_gap' },
      { id: 'gap-directory-africalistings', template: 'site:africalistings.com {location} services OR hotel OR real-estate', signal_strength: 'directory_gap' },
    ],
  },
  {
    id: 'upgrade_redesign',
    label: 'Redesign / upgrade searches',
    description: 'Businesses with a dated web presence or asking about improvements.',
    source_type: 'web_search',
    default_signal_strength: 'medium_intent',
    templates: [
      { id: 'redesign-ask', template: '"website redesign" OR "update my website" {location}', signal_strength: 'medium_intent' },
      { id: 'outdated-site', template: '"Kampala" business website "under construction" OR "coming soon"', signal_strength: 'medium_intent' },
      { id: 'web-designer-jobs', template: '"web designer" OR "website" "Kampala" "looking for" -jobs', signal_strength: 'medium_intent' },
      { id: 'digital-agency-request', template: '"digital agency" OR "web design" "Kampala" "quote"', signal_strength: 'medium_intent' },
    ],
  },
];

function locationSlug(location) {
  return location ? slug(location) : 'uganda';
}

/**
 * Return the query groups expanded for a location.
 * @param {string} location default 'Kampala'
 * @returns {Array<{id:string, group_id:string, group_label:string, query:string, location:string, source_type:string, signal_strength:string}>}
 */
export function getUgandaSearchQueries(location = 'Kampala') {
  const loc = String(location || 'Kampala').trim() || 'Kampala';
  const locSlug = locationSlug(loc);
  const results = [];
  for (const group of QUERY_GROUPS) {
    for (const item of group.templates) {
      const query = item.template.replaceAll('{location}', loc);
      results.push({
        id: `${group.id}--${item.id}--${locSlug}`,
        group_id: group.id,
        group_label: group.label,
        query,
        location: loc,
        source_type: group.source_type,
        signal_strength: item.signal_strength || group.default_signal_strength,
      });
    }
  }
  return results;
}

/**
 * Flat list of all query sets for all default Kampala queries (convenience for
 * webSearchAdapter / UI quick picks).
 */
export const DEFAULT_LOCATION = 'Kampala';

export const UGANDAN_SEARCH_QUERIES = getUgandaSearchQueries(DEFAULT_LOCATION);

/** One-click launch links for a query string. No API key required. */
export function buildLaunchLinks(query) {
  const q = String(query || '').trim();
  const encoded = encodeURIComponent(q);
  return {
    google: `https://www.google.com/search?q=${encoded}`,
    duckduckgo: `https://duckduckgo.com/?q=${encoded}`,
    bing: `https://www.bing.com/search?q=${encoded}`,
    searxng: `https://searxng.website/search?q=${encoded}`,
  };
}

/** Attach launch links to every query in a list. */
export function withLaunchLinks(queries = UGANDAN_SEARCH_QUERIES) {
  return queries.map((item) => ({
    ...item,
    launch_links: buildLaunchLinks(item.query),
  }));
}

/**
 * Detect whether text mentions Uganda / a Ugandan location or phone format.
 * @param {string} text
 */
export function detectUgandaLocation(text) {
  const value = String(text || '').toLowerCase();
  const locations = [];
  for (const loc of UGANDAN_LOCATIONS) {
    if (loc.aliases.some((alias) => new RegExp(`(^|[^a-z0-9])${escapeRegex(alias)}([^a-z0-9]|$)`).test(value))) {
      locations.push(loc.label);
    }
  }
  const countryMatch = UGANDA_COUNTRY_ALIASES.some((alias) => {
    // Phone prefixes are detected separately as ugandan_phone evidence so a
    // phone number alone does not count as a location match.
    if (alias === '+256' || alias === '256') return false;
    if (alias === 'ug') return /(^|[^a-z0-9])ug([^a-z0-9]|$)/.test(value);
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(alias)}([^a-z0-9]|$)`).test(value);
  });
  const ugandanPhone = /(?:\+?256[0-9]{9}|(?<![0-9])0[347][0-9]{8})(?![0-9])/.test(value);
  return {
    uganda: countryMatch || locations.length > 0,
    locations,
    evidence: {
      country_term: countryMatch,
      location_terms: locations,
      ugandan_phone: ugandanPhone,
    },
  };
}

/**
 * Match intent keywords in a piece of text. Returns grouped matches.
 * @param {string} text
 */
export function matchIntentKeywords(text) {
  const value = String(text || '').toLowerCase();
  const matches = { explicit_need: [], service_terms: [], gap_terms: [] };
  for (const group of Object.keys(INTENT_KEYWORDS)) {
    for (const keyword of INTENT_KEYWORDS[group]) {
      if (value.includes(keyword.toLowerCase())) {
        matches[group].push(keyword);
      }
    }
  }
  return matches;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
