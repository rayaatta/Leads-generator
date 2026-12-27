import { env, isGooglePlacesConfigured } from '../../config/environment.js';
import { ApiError } from '../../utils/http.js';
import { normalizeDiscoveryLocation } from './query-builder.js';

// Google Places API (New) Text Search — called ONLY from the backend.
// Results are returned to the browser as a temporary discovery workspace and
// are never auto-copied into the CRM. Only a place_id reference is stored
// after the user independently verifies and saves a lead.
const ENDPOINT = 'https://places.googleapis.com/v1/places:searchText';
const MAX_PAGE_TOKEN_LENGTH = 2048;

// Field mask keeps the response small and only requests fields we display.
const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.googleMapsUri',
  'places.primaryTypeDisplayName',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'nextPageToken',
].join(',');

export const GOOGLE_ATTRIBUTION = 'Results from Google Places. Verify each business independently before adding it to the CRM.';

function redactDetail(detail) {
  return String(detail || '')
    .replace(/key=[^&\s]+/gi, 'key=[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .slice(0, 300);
}

function errorForGoogleResponse(status, detail) {
  const safeDetail = redactDetail(detail);
  const suffix = safeDetail ? ` Details: ${safeDetail}` : '';

  if (status === 400) {
    if (/page\s*token|pagination/i.test(detail || '')) {
      return new ApiError(
        400,
        'DISCOVERY_PAGE_TOKEN_EXPIRED',
        'This page of results is no longer valid or has expired. Start a new search to load fresh results.'
      );
    }
    return new ApiError(
      400,
      'GOOGLE_PLACES_BAD_REQUEST',
      `Google Places could not understand the search request (HTTP 400). Try a simpler category or location.${suffix}`
    );
  }
  if (status === 401 || status === 403) {
    return new ApiError(
      502,
      'GOOGLE_PLACES_AUTH_ERROR',
      `Google Places rejected the server API key (HTTP ${status}). Check that the Places API (New) is enabled in Google Cloud, that the key is valid, and that it is restricted to this API.${suffix}`
    );
  }
  if (status === 404) {
    return new ApiError(
      502,
      'GOOGLE_PLACES_NOT_ENABLED',
      `Google Places API (New) was not found for this project (HTTP 404). Enable "Places API (New)" in Google Cloud and check the API key.${suffix}`
    );
  }
  if (status === 429) {
    return new ApiError(
      429,
      'GOOGLE_PLACES_RATE_LIMITED',
      `Google Places quota or rate limit reached (HTTP 429). Wait a moment and try again, or check your Google Cloud quota and billing.${suffix}`
    );
  }
  return new ApiError(
    502,
    'GOOGLE_PLACES_ERROR',
    `Google Places request failed (HTTP ${status}). Check that the Places API (New) is enabled and the API key is valid and restricted.${suffix}`
  );
}

function mapPlace(place) {
  return {
    place_id: place.id || '',
    name: place.displayName?.text || '',
    address: place.formattedAddress || '',
    phone: place.nationalPhoneNumber || place.internationalPhoneNumber || '',
    website_url: place.websiteUri || '',
    maps_url: place.googleMapsUri || '',
    category: place.primaryTypeDisplayName?.text || '',
    rating: typeof place.rating === 'number' ? place.rating : null,
    user_rating_count: typeof place.userRatingCount === 'number' ? place.userRatingCount : null,
    business_status: place.businessStatus || '',
  };
}

export async function searchPlacesText({ query, pageToken = null }) {
  if (!isGooglePlacesConfigured()) {
    throw new ApiError(
      503,
      'DISCOVERY_NOT_CONFIGURED',
      'Google Places discovery is not configured. Ask the administrator to set GOOGLE_PLACES_API_KEY on the server. Manual entry and CSV import still work.'
    );
  }
  if (!query || !String(query).trim()) {
    throw new ApiError(400, 'INVALID_QUERY', 'A search category and location are required.');
  }

  let token = null;
  if (pageToken !== null && pageToken !== undefined && pageToken !== '') {
    if (typeof pageToken !== 'string' || pageToken.trim().length > MAX_PAGE_TOKEN_LENGTH) {
      throw new ApiError(400, 'INVALID_PAGE_TOKEN', 'The page token is invalid. Start a new search.');
    }
    token = pageToken.trim() || null;
  }

  const body = {
    textQuery: String(query).trim().slice(0, 300),
    pageSize: 20,
    languageCode: 'en',
    regionCode: 'UG',
  };
  if (token) body.pageToken = token;

  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.googlePlacesApiKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new ApiError(504, 'DISCOVERY_TIMEOUT', 'Google Places did not respond in time. Please try again.');
    }
    throw new ApiError(502, 'DISCOVERY_UNAVAILABLE', 'Could not reach Google Places. Please try again later.');
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || '';
    } catch { /* ignore parse errors */ }
    // Do not echo the API key or raw request headers.
    throw errorForGoogleResponse(response.status, detail);
  }

  const payload = await response.json();

  // Deduplicate within a page (Google can occasionally return the same place
  // twice across overlapping result sets) while preserving API order.
  const seen = new Set();
  const results = [];
  for (const place of payload.places || []) {
    const mapped = mapPlace(place);
    if (mapped.place_id) {
      if (seen.has(mapped.place_id)) continue;
      seen.add(mapped.place_id);
    }
    results.push(mapped);
  }

  const nextPageToken = payload.nextPageToken || null;
  return {
    results,
    next_page_token: nextPageToken,
    has_more: Boolean(nextPageToken),
    attribution: GOOGLE_ATTRIBUTION,
  };
}

// ---------------------------------------------------------------------------
// ICP-based ranking
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set([
  'the', 'and', 'of', 'in', 'for', 'a', 'an', 'to',
  'store', 'stores', 'shop', 'shops', 'service', 'services',
  'agency', 'agencies', 'business', 'businesses', 'company', 'companies',
]);

// Extra terms that should match an ICP industry (helps when Google returns a
// slightly different primary type label than the app's preset category).
const INDUSTRY_SYNONYMS = {
  pharmacies: ['pharmacy', 'chemist', 'drugstore', 'medical', 'health'],
  clinics: ['clinic', 'medical', 'health', 'doctor', 'hospital', 'dental'],
  restaurants: ['restaurant', 'cafe', 'food', 'dining', 'eatery'],
  hotels: ['hotel', 'lodging', 'guesthouse', 'resort', 'accommodation'],
  boutiques: ['boutique', 'clothing', 'fashion', 'apparel'],
  supermarkets: ['supermarket', 'grocery', 'groceries'],
  'hardware stores': ['hardware', 'construction', 'tools', 'building'],
  'real estate agencies': ['real', 'estate', 'property', 'properties', 'realtor'],
  schools: ['school', 'education', 'college', 'academy', 'learning'],
  salons: ['salon', 'beauty', 'hair', 'barber', 'spa'],
  'furniture shops': ['furniture', 'furnishings', 'sofa'],
  'professional services': ['professional', 'consulting', 'accounting', 'law', 'legal', 'architect', 'engineering'],
};

const LOCATION_ALIASES = {
  'kampala cbd': ['kampala', 'central business district', 'cbd'],
};

function singularize(word) {
  if (word.length > 3 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith('ses')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function tokenize(value) {
  return String(value || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map(singularize);
}

function industryTokens(industry) {
  const key = String(industry || '').trim().toLowerCase();
  const terms = new Set(tokenize(key));
  for (const synonym of INDUSTRY_SYNONYMS[key] || []) {
    for (const token of tokenize(synonym)) terms.add(token);
  }
  // Also match the plural-insensitive key as one phrase token set.
  return terms;
}

function matchIndustry(result, industries) {
  if (!Array.isArray(industries) || industries.length === 0) {
    return { matched: false, industry: null, reason: null };
  }
  const resultText = `${result.category || ''} ${result.name || ''}`;
  const resultTokens = new Set(tokenize(resultText));
  const resultLower = resultText.toLowerCase();

  for (const industry of industries) {
    const label = String(industry || '').trim();
    if (!label) continue;
    const labelLower = label.toLowerCase();
    const resultCategory = String(result.category || '').trim().toLowerCase();
    const direct = resultLower.includes(labelLower) || (resultCategory.length > 1 && labelLower.includes(resultCategory));
    if (direct) {
      return { matched: true, industry: label, reason: `category/name matches ICP industry "${label}"` };
    }
    const wanted = industryTokens(label);
    for (const token of resultTokens) {
      if (wanted.has(token)) {
        return { matched: true, industry: label, reason: `category/name matches ICP industry "${label}"` };
      }
    }
  }
  return { matched: false, industry: null, reason: null };
}

function matchLocation(result, locations, requestedLocation) {
  if (!Array.isArray(locations) || locations.length === 0) {
    return { matched: false, location: null, reason: null };
  }
  const address = String(result.address || '').toLowerCase();
  const requested = String(requestedLocation || '').trim().toLowerCase();
  const requestedNorm = normalizeDiscoveryLocation(requestedLocation).toLowerCase();

  for (const location of locations) {
    const label = String(location || '').trim();
    if (!label) continue;
    const lower = label.toLowerCase();
    if (requested && (lower === requested || lower === requestedNorm)) {
      return { matched: true, location: label, reason: `searched location matches ICP location "${label}"` };
    }
    const aliases = LOCATION_ALIASES[lower] || [lower];
    if (aliases.some((alias) => address.includes(alias))) {
      return { matched: true, location: label, reason: `address matches ICP location "${label}"` };
    }
  }
  return { matched: false, location: null, reason: null };
}

/**
 * Label AND rank discovery results against the saved ICP profile.
 * Ranking never hides results: every result is returned, ordered by priority
 * and ICP relevance, then rating/review count as a tie-breaker.
 */
export function prioritizeResults(results, icp, requested = {}) {
  const list = Array.isArray(results) ? results : [];
  const industries = Array.isArray(icp?.industries) ? icp.industries : [];
  const locations = Array.isArray(icp?.locations) ? icp.locations : [];
  const targetConditions = Array.isArray(icp?.target_conditions)
    ? icp.target_conditions.map((v) => String(v).toLowerCase())
    : [];
  const wantsNoWebsite = targetConditions.includes('no_website');
  const icpConfigured = industries.length > 0 || locations.length > 0 || wantsNoWebsite;

  const scored = list.map((result, index) => {
    const industry = matchIndustry(result, industries);
    const location = matchLocation(result, locations, requested.location);
    const websiteGap = wantsNoWebsite && !result.website_url;
    const reasons = [];
    if (industry.reason) reasons.push(industry.reason);
    if (location.reason) reasons.push(location.reason);
    if (websiteGap) reasons.push('no website listed in Google Places (verify independently)');

    const icpScore = (industry.matched ? 60 : 0) + (location.matched ? 25 : 0) + (websiteGap ? 15 : 0);
    let priority = 'unprioritized';
    if (icpConfigured) {
      if (icpScore >= 60) priority = 'high';
      else if (icpScore >= 25) priority = 'medium';
      else priority = 'low';
    }

    return {
      ...result,
      icp_match: {
        industry: industry.matched,
        location: location.matched,
        website_gap: websiteGap,
        matched_industry: industry.industry,
        matched_location: location.location,
        reasons,
      },
      icp_score: icpConfigured ? icpScore : 0,
      priority,
      _index: index,
    };
  });

  const priorityRank = { high: 3, medium: 2, low: 1, unprioritized: 0 };
  scored.sort((a, b) => {
    const p = (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
    if (p !== 0) return p;
    const s = b.icp_score - a.icp_score;
    if (s !== 0) return s;
    const rating = (b.rating ?? -1) - (a.rating ?? -1);
    if (rating !== 0) return rating;
    const reviews = (b.user_rating_count ?? -1) - (a.user_rating_count ?? -1);
    if (reviews !== 0) return reviews;
    return a._index - b._index;
  });

  return scored.map(({ _index, ...rest }, rankIndex) => ({ ...rest, rank: rankIndex + 1 }));
}
