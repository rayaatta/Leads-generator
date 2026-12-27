import { normalizeCandidate, scoreIntent, candidateIdentities } from './candidate.js';
import { classifyCategoryGroup, HIGH_TICKET_GROUPS, isExcludedBusiness } from './lead-score.js';
import { safeFetch } from './urlSafety.js';

// ---------------------------------------------------------------------------
// Google Maps discovery source (public maps search, no API key required).
// ---------------------------------------------------------------------------
// Fetches the public Google Maps search page for an ICP-driven Uganda query,
// then follows the page's own JSON search endpoint to read the business
// listings it returns (name, category, address, phone, website). Businesses
// without a website are the best leads (directory_gap / website missing).
// No headless browser, no paid API, SSRF-safe fetches only.

const MAPS_BASE = 'https://www.google.com';
// Google Maps serves its full listing payload only to a standard browser
// User-Agent; the bot UA gets a reduced layout without contacts/websites.
const MAPS_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};
const DEFAULT_LOCATION = 'Kampala';
// Approved Google Maps query packs (health/professional, hospitality/education/
// events, trades/hardware/auto/home services) and the suburb/area grid.
export const MAPS_QUERY_PACKS = {
  health_professional: [
    'dental clinic', 'medical centre', 'physiotherapy clinic', 'diagnostic laboratory',
    'veterinary clinic', 'pharmacy', 'law firm', 'advocate', 'accounting firm',
    'tax consultant', 'architect', 'quantity surveyor', 'land surveyor', 'engineering consultancy',
  ],
  hospitality_education_events: [
    'guest house in Kampala', 'guest house in Entebbe', 'lodge in Jinja', 'hostel',
    'bed and breakfast', 'hotel in Entebbe', 'event venue', 'garden venue',
    'nursery school', 'primary school', 'secondary school in Wakiso', 'vocational institute',
    'driving school', 'caterer', 'bakery', 'cake shop',
  ],
  trades_hardware_auto_home: [
    'plumber', 'electrician', 'welder', 'carpenter', 'solar installer', 'CCTV installer',
    'borehole drilling', 'painter', 'hardware shop', 'tile shop', 'paint shop', 'plumbing supplies',
    'garage', 'car wash', 'car hire', 'tyre shop', 'spare parts',
    'printing press', 'signage company', 'photographer', 'event planner',
  ],
};

export const MAPS_AREA_GRID = [
  'Kampala CBD', 'Nakasero', 'Kololo', 'Ntinda', 'Kiwatule', 'Najjera', 'Kira',
  'Bugolobi', 'Muyenga', 'Kabalagala', 'Kansanga', 'Makindye', 'Ggaba', 'Munyonyo',
  'Kawempe', 'Bwaise', 'Nansana', 'Wakiso', 'Kasangati', 'Gayaza', 'Seeta', 'Mukono',
  'Entebbe', 'Kajjansi', 'Abayita Ababiri', 'Jinja', 'Njeru', 'Bugembe', 'Walukuba',
];

const AREA_LANDMARKS = {
  'Kampala CBD': 'Kampala Road',
  Nakasero: 'Nakasero Market',
  Kololo: 'Kololo Airstrip',
  Ntinda: 'Ntinda Complex',
  Bugolobi: 'Bugolobi Market',
  Muyenga: 'Tank Hill',
  Kabalagala: 'Kabalagala',
  Kansanga: 'Kansanga Market',
  Makindye: 'Makindye',
  Ggaba: 'Ggaba Beach',
  Munyonyo: 'Speke Resort',
  Entebbe: 'Entebbe Airport',
  Kajjansi: 'Kajjansi',
  Jinja: 'Jinja Town',
  Njeru: 'Njeru',
  Mukono: 'Mukono Town',
  Wakiso: 'Wakiso Town',
  Nansana: 'Nansana',
};

const AREA_GRID_CATEGORIES = [
  'dental clinic', 'medical centre', 'pharmacy', 'veterinary clinic', 'law firm',
  'accounting firm', 'architect', 'engineering consultancy', 'guest house', 'hotel',
  'lodge', 'hostel', 'nursery school', 'primary school', 'secondary school', 'driving school',
  'hardware shop', 'plumber', 'electrician', 'solar installer', 'car wash', 'printing press',
  'bakery', 'event venue', 'caterer', 'salon',
];

export function buildAreaGridQueries() {
  const list = [];
  for (const area of MAPS_AREA_GRID) {
    for (const category of AREA_GRID_CATEGORIES) {
      list.push(`${category} in ${area}`);
    }
    const landmark = AREA_LANDMARKS[area];
    if (landmark) {
      for (const category of ['dental clinic', 'guest house', 'hotel', 'law firm', 'pharmacy', 'school', 'hardware shop', 'clinic']) {
        list.push(`${category} near ${landmark}`);
      }
    }
  }
  return list;
}

export function buildMapsQueryCatalog() {
  return [
    ...MAPS_QUERY_PACKS.health_professional.map((c) => `${c} in Kampala`),
    ...MAPS_QUERY_PACKS.hospitality_education_events,
    ...MAPS_QUERY_PACKS.trades_hardware_auto_home.map((c) => `${c} in Kampala`),
    ...buildAreaGridQueries(),
  ];
}


export function buildMapsSearchUrl(query, { hl = 'en', gl = 'ug' } = {}) {
  const q = String(query || '').trim().replace(/\s+/g, ' ');
  return `${MAPS_BASE}/maps/search/${encodeURIComponent(q)}/?hl=${hl}&gl=${gl}`;
}

export function buildMapsQueries(icp = null, { customQueries = [], maxQueries = 4, rotation = 0 } = {}) {
  const limit = Math.max(1, Math.min(10, Number(maxQueries) || 4));
  const list = [];
  const seen = new Set();
  const add = (q) => {
    const query = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!query) return;
    const key = query.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(query);
  };

  for (const custom of Array.isArray(customQueries) ? customQueries.slice(0, 4) : []) add(custom);

  // Rotate through the full approved catalog across runs so queries are not
  // repeated until the catalog has been exhausted.
  const catalog = buildMapsQueryCatalog();
  const start = ((Math.max(0, Number(rotation) || 0) * limit) % catalog.length + catalog.length) % catalog.length;
  for (let i = 0; i < catalog.length && list.length < limit; i += 1) {
    add(catalog[(start + i) % catalog.length]);
  }

  // ICP-driven fallback queries (appended if room remains).
  const industries = Array.isArray(icp?.industries) ? icp.industries.slice(0, 2) : [];
  const locations = Array.isArray(icp?.locations) && icp.locations.length > 0
    ? icp.locations.slice(0, 1)
    : [DEFAULT_LOCATION];
  for (const loc of locations) {
    for (const ind of industries) {
      if (list.length >= limit) break;
      add(`${ind} in ${loc}`);
    }
  }
  return list.slice(0, limit);
}

/**
 * Pure extractor: pull the Maps JSON search endpoint link out of the HTML shell.
 */
export function extractMapsDataLink(html) {
  const m = String(html || '').match(/<link href="(\/search\?tbm=map[^"]+)"/);
  if (!m) return null;
  return MAPS_BASE + m[1].replace(/&amp;/g, '&');
}

/**
 * Pure parser: turn the Maps JSON payload into place objects.
 * Google returns `)]}'` then a nested array; places are arrays carrying a
 * name (index 11) and address (index 18).
 */
export function parseMapsPlaces(payload) {
  let text = String(payload || '').trim();
  if (text.startsWith(")]}'")) text = text.slice(4).trim();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  const places = [];
  const walk = (node) => {
    if (Array.isArray(node)) {
      if (node.length > 18 && typeof node[11] === 'string' && node[11].trim().length > 1
        && typeof node[18] === 'string' && node[18].trim().length > 1) {
        places.push(node);
        return;
      }
      for (const child of node) walk(child);
    } else if (node && typeof node === 'object') {
      for (const key of Object.keys(node)) walk(node[key]);
    }
  };
  walk(json);
  return places;
}

function placePhone(p) {
  const raw = p?.[178]?.[0]?.[0] || p?.[178]?.[0]?.[3] || p?.[178]?.[0]?.[1]?.[1] || '';
  return String(raw || '').trim();
}

function placeWebsite(p) {
  const raw = p?.[7]?.[0] || '';
  const url = String(raw || '').trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

function placeCategory(p) {
  const cats = Array.isArray(p?.[13]) ? p[13].filter((c) => typeof c === 'string') : [];
  return cats[0] || null;
}

function placeUrl(p) {
  const placeId = typeof p?.[78] === 'string' ? p[78] : '';
  const name = encodeURIComponent(String(p?.[11] || '').trim());
  return placeId
    ? `${MAPS_BASE}/maps/place/${name}/data=!4m2!3m1!1s${placeId}`
    : `${MAPS_BASE}/maps/search/${name}`;
}

function placeRating(p) {
  const n = Number(p?.[4]?.[7]);
  return Number.isFinite(n) ? n : null;
}

function placeReviewCount(p) {
  const direct = Number(p?.[4]?.[8]);
  if (Number.isFinite(direct)) return direct;
  const raw = String(p?.[4]?.[3]?.[1] || '');
  const m = raw.match(/([0-9,]+)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function placeHasHours(p) {
  return Array.isArray(p?.[203]) && p[203].length > 0;
}

function placePhotosCount(p) {
  const arr = p?.[37];
  if (!Array.isArray(arr)) return 0;
  try {
    const s = JSON.stringify(arr);
    const m = s.match(/([0-9,]+)\s*Photos?/i);
    if (m) return Number(m[1].replace(/,/g, '')) || 0;
  } catch { /* ignore */ }
  return Array.isArray(arr[0]) ? arr[0].length : 0;
}

function placeIsClosed(p) {
  try {
    const s = JSON.stringify(p);
    if (/Permanently closed|Temporarily closed/i.test(s)) return /Permanently closed/i.test(s);
  } catch { /* ignore */ }
  return false;
}

export function mapsPlacesToCandidates(places, {
  now = new Date(),
  sourceName = 'Google Maps',
  query = '',
  maxCandidates = 20,
  minReviews = 12,
  allowEmerging = true,
} = {}) {
  const out = [];
  const seen = new Set();
  let filtered = 0;
  for (const p of places) {
    if (out.length >= maxCandidates) break;
    const name = String(p?.[11] || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;

    const website = placeWebsite(p);
    const phone = placePhone(p);
    const address = String(p?.[18] || '').trim();
    const category = placeCategory(p);
    const area = typeof p?.[14] === 'string' ? p[14].trim() : null;
    const rating = placeRating(p);
    const reviewCount = placeReviewCount(p);
    const hasHours = placeHasHours(p);
    const photosCount = placePhotosCount(p);
    const permanentlyClosed = placeIsClosed(p);
    const categoryGroup = classifyCategoryGroup(category, name);
    const exclusion = isExcludedBusiness(name, category, { permanently_closed: permanentlyClosed });
    if (exclusion.excluded) { filtered += 1; continue; }

    const emerging = reviewCount !== null && reviewCount >= 5 && reviewCount < minReviews
      && rating !== null && rating >= 4.0 && HIGH_TICKET_GROUPS.includes(categoryGroup);
    if (reviewCount !== null && reviewCount < minReviews && !(allowEmerging && emerging)) {
      filtered += 1;
      continue;
    }
    seen.add(key);

    const websiteStatus = website ? 'exists' : 'missing';
    const websiteGapStatus = website
      ? (/facebook\.com|instagram\.com|linkedin\.com|wa\.me|whatsapp\.com/i.test(website) ? 'social_only' : 'active')
      : 'none';

    const contact_hints = {
      emails: [],
      phones: phone ? [phone] : [],
      whatsapp_links: [],
      urls: [],
    };

    const scored = scoreIntent({
      text: `${name}\n${category || ''}\n${address}`,
      contact_hints,
      signal_date: now.toISOString(),
      source_type: 'google_places',
      website_status: websiteGapStatus === 'none' ? 'no_website' : (websiteStatus === 'exists' ? 'exists' : 'social_only'),
      now,
    });

    let intent_score = scored.intent_score;
    let signal_strength = scored.signal_strength;
    let why_matched = [...(scored.why_matched || [])];
    if (!website) {
      signal_strength = 'directory_gap';
      intent_score = Math.max(intent_score, phone ? 70 : 55);
      why_matched = [...new Set([...why_matched, 'Google Maps listing has no website'])];
    } else if (phone) {
      intent_score = Math.max(intent_score, 45);
    }

    out.push(normalizeCandidate({
      source_type: 'google_places',
      source_name: sourceName,
      source_url: placeUrl(p),
      title: name,
      business_name: name,
      snippet: [category, address, area].filter(Boolean).join(' · '),
      category,
      category_group: categoryGroup,
      area: area || null,
      address,
      contact_hints,
      website_url: website,
      website_status: websiteStatus,
      website_gap_status: websiteGapStatus,
      rating,
      review_count: reviewCount,
      has_hours: hasHours,
      photos_count: photosCount,
      has_photos: photosCount > 0,
      signal_date: now.toISOString(),
      signal_strength,
      intent_score,
      why_matched,
      source_meta: {
        engine: 'google_maps',
        query,
        rating,
        review_count: reviewCount,
        emerging,
        has_hours: hasHours,
        photos_count: photosCount,
        permanently_closed: permanentlyClosed,
      },
    }, { now }));
  }
  return out;
}

/**
 * Fetch Google Maps search results for one query and return normalized candidates.
 * Never throws: returns { candidates, error }.
 */
export async function fetchGoogleMapsQuery(query, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 12000,
  now = new Date(),
  maxCandidates = 20,
  minReviews = 12,
} = {}) {
  try {
    const page = await safeFetch(buildMapsSearchUrl(query), {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 900 * 1024,
      headers: MAPS_HEADERS,
    });
    if (!page.ok) {
      return { candidates: [], error: `Google Maps returned HTTP ${page.status}.` };
    }
    const dataLink = extractMapsDataLink(page.body);
    if (!dataLink) {
      return { candidates: [], error: 'Google Maps page did not expose a results endpoint.' };
    }
    const data = await safeFetch(dataLink, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 2 * 1024 * 1024,
      maxUrlLength: 12000,
      headers: MAPS_HEADERS,
    });
    if (!data.ok) {
      return { candidates: [], error: `Google Maps results returned HTTP ${data.status}.` };
    }
    const places = parseMapsPlaces(data.body);
    if (places.length === 0) {
      return { candidates: [], error: 'No Google Maps places were parsed for this query.' };
    }
    return {
      candidates: mapsPlacesToCandidates(places, { now, query, maxCandidates, minReviews }),
      error: null,
      total: places.length,
    };
  } catch (err) {
    return { candidates: [], error: `Google Maps fetch failed: ${err.message}` };
  }
}

/**
 * Run several Maps queries and merge/dedupe the candidates, no-website first.
 */
export async function collectGoogleMapsCandidates({
  icp = null,
  queries = null,
  customQueries = [],
  maxQueries = 3,
  maxCandidates = 15,
  rotation = 0,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 12000,
  now = new Date(),
} = {}) {
  const queryList = Array.isArray(queries) ? queries : buildMapsQueries(icp, { customQueries, maxQueries, rotation });
  const errors = [];
  const byName = new Map();
  let queriesRun = 0;

  for (const query of queryList) {
    const result = await fetchGoogleMapsQuery(query, {
      fetchImpl, lookup, timeoutMs, now, maxCandidates: maxCandidates * 2,
    });
    queriesRun += 1;
    if (result.error) { errors.push(result.error); continue; }
    for (const c of result.candidates) {
      const key = candidateIdentities(c).find((id) => id.startsWith('phone:') || id.startsWith('name:'))
        || String(c.business_name || c.title || '').toLowerCase().trim();
      if (!key) continue;
      const existing = byName.get(key);
      if (!existing || (c.lead_score || 0) > (existing.lead_score || 0)) byName.set(key, c);
    }
  }

  const rank = (c) => (c.website_gap_status === 'none' || c.website_gap_status === 'social_only' || c.website_gap_status === 'dead_or_placeholder' ? 2 : 0);
  const candidates = [...byName.values()]
    .sort((a, b) => rank(b) - rank(a) || (b.lead_score || 0) - (a.lead_score || 0) || (b.intent_score || 0) - (a.intent_score || 0))
    .slice(0, Math.max(1, Number(maxCandidates) || 15));

  return { candidates, errors, queries_run: queriesRun, queries: queryList };
}
