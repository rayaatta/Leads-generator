import { normalizeCandidate } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { safeFetch } from './urlSafety.js';

// Free search backends used as resilient complements to Google, DuckDuckGo and
// Bing. No browser automation, CAPTCHA solving, or paid SERP APIs are used.
// SearXNG is an open-source metasearch engine; its public instances are
// community-operated and may be unavailable or disable machine-readable output.
export const DEFAULT_SEARXNG_INSTANCES = [
  'https://searxng.website',
  'https://searxng.jaydenha.uk',
];

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)));
}

function stripTags(value) {
  return decodeHtml(String(value || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function validResultUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function mapResultToCandidate(result, { query, provider, now, sourceName }) {
  const url = validResultUrl(result?.url || result?.link);
  const title = String(result?.title || '').trim().slice(0, 300);
  if (!url || !title) return null;
  const highlights = asArray(result?.highlights).join(' ');
  const snippet = String(result?.content || result?.snippet || highlights || result?.text || '')
    .replace(/\s+/g, ' ').trim().slice(0, 1400);
  const published = result?.publishedDate || result?.published_date || result?.published || null;
  const signalDate = published && !Number.isNaN(new Date(published).getTime())
    ? new Date(published).toISOString()
    : null;
  return normalizeCandidate({
    source_type: 'web_search',
    source_name: sourceName,
    source_url: url,
    title,
    business_name: title,
    snippet,
    signal_date: signalDate,
    signal_date_is_observed: Boolean(signalDate),
    contact_hints: extractContactHints(`${title}\n${snippet}`, { baseUrl: url }),
    source_meta: {
      search_provider: provider,
      search_query: query,
      publication_date_basis: signalDate ? 'provider_published_date' : null,
    },
  }, { now });
}

/** Parse Exa's documented Search API response into normalized candidates. */
export function parseExaSearchResponse(payload, { query = '', now = new Date() } = {}) {
  const results = asArray(payload?.results);
  return results
    .map((item) => mapResultToCandidate(item, {
      query,
      provider: 'exa_free_starter',
      now,
      sourceName: 'Exa Search (Free Starter)',
    }))
    .filter(Boolean);
}

/**
 * Exa Free Starter adapter. The application makes at most one Lite request per
 * web-search run. The Starter plan advertises monthly free credits and no
 * payment method requirement; no paid plan is selected or activated here.
 */
export async function fetchExaQuery(query, {
  apiKey = process.env.EXA_API_KEY,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 7000,
  now = new Date(),
} = {}) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, skipped: true, error: null, candidates: [] };
  try {
    const response = await safeFetch('https://api.exa.ai/search', {
      fetchImpl,
      lookup,
      timeoutMs,
      method: 'POST',
      body: JSON.stringify({
        query: String(query || '').slice(0, 500),
        type: 'lite',
        numResults: 6,
        contents: { highlights: true },
      }),
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      accept: 'application/json',
      maxBytes: 700 * 1024,
    });
    if (!response.ok) {
      return { ok: false, skipped: false, error: `Exa Free Starter returned HTTP ${response.status}.`, candidates: [] };
    }
    let payload;
    try { payload = JSON.parse(response.body); } catch {
      return { ok: false, skipped: false, error: 'Exa returned an unreadable JSON response.', candidates: [] };
    }
    if (!Array.isArray(payload?.results)) {
      return { ok: false, skipped: false, error: 'Exa response did not include a results array.', candidates: [] };
    }
    return {
      ok: true,
      skipped: false,
      error: null,
      candidates: parseExaSearchResponse(payload, { query, now }).slice(0, 6),
    };
  } catch (error) {
    return { ok: false, skipped: false, error: `Exa Free Starter search failed: ${error.message}`, candidates: [] };
  }
}

/** Parse SearXNG JSON results. */
export function parseSearXNGJson(payload, { query = '', now = new Date() } = {}) {
  return asArray(payload?.results)
    .map((item) => mapResultToCandidate({
      ...item,
      content: item?.content || item?.snippet || '',
      publishedDate: item?.publishedDate || item?.published_date || null,
    }, {
      query,
      provider: 'searxng',
      now,
      sourceName: 'SearXNG public search',
    }))
    .filter(Boolean);
}

/**
 * Parse SearXNG's default HTML result cards for instances with JSON disabled.
 * This intentionally parses only public result markup; it does not attempt to
 * defeat access controls, rate limits or challenges.
 */
export function parseSearXNGHtml(html, { query = '', now = new Date() } = {}) {
  const source = String(html || '');
  const blocks = [...source.matchAll(/<article\b[^>]*class=["'][^"']*result[^"']*["'][^>]*>[\s\S]*?<\/article>/gi)]
    .map((match) => match[0]);
  const results = [];
  for (const block of blocks) {
    const anchor = block.match(/<h[2-4]\b[^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/h[2-4]>/i)
      || block.match(/<a\b[^>]*class=["'][^"']*(?:url_header|result_header)[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const snippet = block.match(/<(?:p|div)\b[^>]*class=["'][^"']*(?:content|result-content|snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div)>/i);
    results.push({ url: decodeHtml(anchor[1]), title: stripTags(anchor[2]), content: stripTags(snippet?.[1] || '') });
  }
  return results
    .map((item) => mapResultToCandidate(item, {
      query,
      provider: 'searxng',
      now,
      sourceName: 'SearXNG public search',
    }))
    .filter(Boolean);
}

function normalizeInstances(instances) {
  const input = Array.isArray(instances) ? instances : String(instances || '').split(',');
  const result = [];
  const seen = new Set();
  for (const raw of input) {
    try {
      const url = new URL(String(raw || '').trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) continue;
      const base = url.origin;
      if (!seen.has(base)) {
        seen.add(base);
        result.push(base);
      }
    } catch { /* ignore invalid public-instance entries */ }
  }
  return result;
}

/**
 * Query a free community SearXNG instance. It first asks for JSON; if the
 * instance has disabled JSON output (a documented public-instance variation),
 * it retries the normal HTML response. An optional comma-separated
 * SEARXNG_INSTANCES env var can replace the community defaults.
 */
export async function fetchSearXNGQuery(query, {
  instances = process.env.SEARXNG_INSTANCES || DEFAULT_SEARXNG_INSTANCES,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 6500,
  now = new Date(),
} = {}) {
  const endpoints = normalizeInstances(instances);
  if (endpoints.length === 0) return { ok: false, error: 'No valid HTTPS SearXNG instances are configured.', candidates: [] };
  const errors = [];
  for (const base of endpoints.slice(0, 3)) {
    const params = new URLSearchParams({ q: String(query || '').slice(0, 500), language: 'en-US', safesearch: '0' });
    try {
      const jsonResponse = await safeFetch(`${base}/search?${params.toString()}&format=json`, {
        fetchImpl, lookup, timeoutMs, maxBytes: 650 * 1024, accept: 'application/json',
      });
      if (jsonResponse.ok) {
        try {
          const payload = JSON.parse(jsonResponse.body);
          const candidates = parseSearXNGJson(payload, { query, now }).slice(0, 8);
          return { ok: true, candidates, error: null, instance: base, format: 'json' };
        } catch { /* Retry HTML below. */ }
      }
      // JSON format is frequently disabled by public SearXNG administrators.
      const htmlResponse = await safeFetch(`${base}/search?${params.toString()}`, {
        fetchImpl, lookup, timeoutMs, maxBytes: 650 * 1024,
        accept: 'text/html,application/xhtml+xml',
      });
      if (htmlResponse.ok) {
        const candidates = parseSearXNGHtml(htmlResponse.body, { query, now }).slice(0, 8);
        if (candidates.length > 0) {
          return { ok: true, candidates, error: null, instance: base, format: 'html' };
        }
        errors.push(`${base}: no public result cards parsed.`);
      } else {
        errors.push(`${base}: HTTP ${htmlResponse.status}.`);
      }
    } catch (error) {
      errors.push(`${base}: ${error.message}`);
    }
  }
  return { ok: false, candidates: [], error: errors.join(' ') || 'SearXNG returned no usable results.' };
}
