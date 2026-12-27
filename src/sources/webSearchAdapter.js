import { normalizeCandidate } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { decodeEntities } from './html-parse.js';
import { safeFetch } from './urlSafety.js';
import { buildLaunchLinks, getUgandaSearchQueries, UGANDAN_SEARCH_QUERIES, DEFAULT_LOCATION } from './uganda-queries.js';

export { buildLaunchLinks };

// ---------------------------------------------------------------------------
// Public web-search query generator + public HTML/RSS fetching.
// ---------------------------------------------------------------------------
// No paid search API and no headless browser. Search queries can always be
// launched in Google / DuckDuckGo / Bing from the Discover UI. When a public
// DuckDuckGo HTML endpoint or configured RSS/Atom feed is reachable, results
// are parsed into normalized candidates; otherwise the adapter returns a
// graceful "open & paste results" fallback.

export const PUBLIC_FALLBACK_MESSAGE = 'Open & paste results';

export const DEFAULT_UGANDA_QUERIES = [
  { id: 'intent-web-dev-kampala', query: '"looking for a web developer" Kampala', category: 'Intent', intent: 'web_search' },
  { id: 'intent-need-website-uganda', query: '"need a website" Uganda', category: 'Intent', intent: 'web_search' },
  { id: 'intent-website-designer-kampala', query: '"website designer" "Kampala" (need OR looking OR hire)', category: 'Intent', intent: 'web_search' },
  { id: 'intent-online-shop-uganda', query: '"need an online shop" OR "want an online store" Uganda', category: 'Intent', intent: 'web_search' },
  { id: 'intent-booking-system-uganda', query: '"booking system" website Uganda clinic OR hotel OR salon', category: 'Intent', intent: 'web_search' },
  { id: 'intent-redesign-kampala', query: '"website redesign" OR "revamp my website" Kampala Uganda', category: 'Intent', intent: 'web_search' },
  { id: 'community-facebook-reddit', query: 'site:facebook.com/groups OR site:reddit.com "website" Kampala', category: 'Intent', intent: 'web_search' },
  { id: 'community-uganda-business', query: 'site:reddit.com/r/Uganda "website" OR "web developer"', category: 'Intent', intent: 'web_search' },
  { id: 'gap-clinics-kampala', query: '"Kampala" clinic OR hotel OR restaurant OR school -"https"', category: 'Business gap', intent: 'web_search' },
  { id: 'gap-pharmacies-kampala', query: 'pharmacy OR chemist "Kampala" -site:facebook.com -site:linkedin.com', category: 'Business gap', intent: 'web_search' },
  { id: 'gap-hotels-entebbe', query: 'guest house OR hotel "Entebbe" OR "Jinja" contact -site:booking.com', category: 'Business gap', intent: 'web_search' },
  { id: 'gap-salons-boutiques', query: 'salon OR boutique OR furniture "Kampala" "077" OR "+256"', category: 'Business gap', intent: 'web_search' },
];

const DEFAULT_LOCATIONS = ['Kampala', 'Uganda', 'Entebbe', 'Jinja', 'Mbarara', 'Wakiso'];

function cleanList(value, max = 8) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v || '').trim().slice(0, 80)).filter(Boolean).slice(0, max);
}

/**
 * Generate ICP-driven Uganda queries. The ICP profile is optional; sensible
 * Uganda/Kampala defaults are always included.
 */
export function buildQueries(icp = null, { customQueries = [], maxQueries = 30 } = {}) {
  const list = [];
  const seen = new Set();
  const add = (item) => {
    const query = String(item.query || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!query) return;
    const key = query.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      id: item.id || `q-${list.length + 1}`,
      query,
      category: item.category || item.group_label || 'Intent',
      intent: item.intent || item.source_type || 'web_search',
      launch_links: buildLaunchLinks(query),
    });
  };

  const industries = cleanList(icp?.industries, 6);
  const locations = cleanList(icp?.locations, 4);
  const targetTypes = cleanList(icp?.target_business_types, 6);
  const effectiveLocations = locations.length > 0 ? locations : [DEFAULT_LOCATION, 'Uganda'];

  // ICP-tailored intent queries first so they are not truncated away.
  for (const industry of industries) {
    add({
      id: `icp-intent-${industry}`,
      query: `"${industry}" "need a website" OR "looking for a website" ${effectiveLocations[0]}`,
      category: 'ICP intent',
    });
  }
  for (const type of targetTypes) {
    add({
      id: `icp-gap-${type}`,
      query: `"${type}" "${effectiveLocations[0]}" contact -"https"`,
      category: 'ICP business gap',
    });
  }
  for (const location of effectiveLocations) {
    add({
      id: `icp-location-${location}`,
      query: `"looking for a web developer" "${location}"`,
      category: 'ICP intent',
    });
  }

  // User-configured custom queries are never truncated away.
  for (const custom of cleanList(customQueries, 10)) {
    add({ id: `custom-${seen.size + 1}`, query: custom, category: 'Custom' });
  }

  // Curated Uganda/Kampala query sets (Local Website Leads data module).
  for (const item of UGANDAN_SEARCH_QUERIES) {
    add({ ...item, category: item.group_label || 'Uganda search' });
  }
  // If the ICP names other locations, include their curated query sets too.
  for (const location of effectiveLocations.slice(0, 3)) {
    if (location.toLowerCase() === DEFAULT_LOCATION.toLowerCase()) continue;
    for (const item of getUgandaSearchQueries(location)) {
      add({ ...item, category: item.group_label || 'Uganda search' });
    }
  }

  // Built-in fallback queries not covered by the curated module.
  for (const base of DEFAULT_UGANDA_QUERIES) add(base);
  return list.slice(0, Math.max(1, Math.min(60, Number(maxQueries) || 30)));
}

function unwrapDuckDuckGoUrl(href) {
  const raw = decodeEntities(String(href || '').trim());
  if (!raw) return '';
  try {
    if (raw.startsWith('//')) {
      const absolute = `https:${raw}`;
      const url = new URL(absolute);
      if (url.hostname.includes('duckduckgo.com')) {
        const uddg = url.searchParams.get('uddg');
        if (uddg) return uddg;
      }
      return absolute;
    }
    if (raw.startsWith('/l/')) {
      const url = new URL(raw, 'https://duckduckgo.com');
      const uddg = url.searchParams.get('uddg');
      if (uddg) return uddg;
    }
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      if (url.hostname.includes('duckduckgo.com') && url.searchParams.get('uddg')) {
        return url.searchParams.get('uddg');
      }
      return raw;
    }
  } catch {
    return raw;
  }
  return raw;
}

function stripHtml(value) {
  return decodeEntities(String(value || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse DuckDuckGo public HTML search results.
 */
export function parseDuckDuckGoHtml(html) {
  const source = String(html || '');
  const results = [];
  const anchorRe = /<a\b[^>]*class="[^"]*(?:result__a|result-link)[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const anchors = [...source.matchAll(anchorRe)];
  for (let i = 0; i < anchors.length; i += 1) {
    const match = anchors[i];
    const url = unwrapDuckDuckGoUrl(match[1]);
    const title = stripHtml(match[2]);
    if (!url || !/^https?:\/\//i.test(url) || !title) continue;
    const start = match.index + match[0].length;
    const end = i + 1 < anchors.length ? anchors[i + 1].index : source.length;
    const tail = source.slice(start, end);
    const snippetMatch = tail.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/i)
      || tail.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const snippet = stripHtml(snippetMatch?.[1] || '');
    results.push({ url, title, snippet });
  }
  return results;
}

function isBlockedPage(response) {
  if (!response) return true;
  if ([202, 403, 429, 503].includes(Number(response.status))) return true;
  return /anomaly|captcha|unusual traffic|bot detection/i.test(String(response.body || '').slice(0, 2000));
}

export function ddgSearchUrl(query) {
  return `https://html.duckduckgo.com/html/?q=${encodeURIComponent(String(query || '').trim())}`;
}

/**
 * Fetch one public DuckDuckGo HTML results page. Never throws: returns a
 * graceful fallback object on blocks/rate-limits/network errors.
 */
export async function fetchDuckDuckGoQuery(query, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 7000,
  now = new Date(),
  sourceName = 'DuckDuckGo public search',
} = {}) {
  try {
    const response = await safeFetch(ddgSearchUrl(query), {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 300 * 1024,
    });
    if (isBlockedPage(response)) {
      return {
        ok: false,
        fallback: PUBLIC_FALLBACK_MESSAGE,
        error: `DuckDuckGo returned a blocked/limited response (HTTP ${response.status}). Use the launch links and paste results.`,
        candidates: [],
      };
    }
    const results = parseDuckDuckGoHtml(response.body).slice(0, 10);
    if (results.length === 0) {
      return {
        ok: false,
        fallback: PUBLIC_FALLBACK_MESSAGE,
        error: 'No public DuckDuckGo results were parsed. Use the launch links and paste results.',
        candidates: [],
      };
    }
    const candidates = results.map((r) => normalizeCandidate({
      source_type: 'web_search',
      source_name: sourceName,
      source_url: r.url,
      title: r.title,
      business_name: r.title,
      snippet: r.snippet,
      contact_hints: extractContactHints(`${r.title}\n${r.snippet}`, { baseUrl: r.url }),
      signal_date: now.toISOString(),
      source_meta: { query },
    }, { now }));
    return { ok: true, candidates, fallback: null, error: null };
  } catch (err) {
    return {
      ok: false,
      fallback: PUBLIC_FALLBACK_MESSAGE,
      error: `DuckDuckGo fetch failed: ${err.message}. Use the launch links and paste results.`,
      candidates: [],
    };
  }
}

export function bingSearchUrl(query) {
  return `https://www.bing.com/search?q=${encodeURIComponent(String(query || '').trim())}&count=20`;
}

function unwrapBingUrl(href) {
  const raw = decodeEntities(String(href || '').trim());
  if (!raw) return '';
  try {
    const url = new URL(raw, 'https://www.bing.com');
    if (url.hostname.endsWith('bing.com') && url.pathname.startsWith('/ck/a')) {
      const u = url.searchParams.get('u') || '';
      if (u.startsWith('a1')) {
        const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
      return '';
    }
    return /^https?:\/\//i.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

/**
 * Parse Bing public HTML search results (no API key, no browser).
 */
export function parseBingHtml(html) {
  const source = String(html || '');
  const blocks = [...source.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)].map((m) => m[0]);
  const results = [];
  for (const block of blocks) {
    const anchor = block.match(/<h2[^>]*>[\s\S]*?<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const url = unwrapBingUrl(anchor[1]);
    const title = stripHtml(anchor[2]);
    if (!url || !title) continue;
    const p = block.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
    const snippet = stripHtml(p?.[1] || '');
    results.push({ url, title, snippet });
  }
  return results;
}

/**
 * Fetch one public Bing results page. Never throws: returns a graceful
 * fallback object on blocks/rate-limits/network errors.
 */
export async function fetchBingQuery(query, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 7000,
  now = new Date(),
  sourceName = 'Bing public search',
} = {}) {
  try {
    const response = await safeFetch(bingSearchUrl(query), {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 700 * 1024,
      headers: { 'Accept-Language': 'en-US,en;q=0.9' },
    });
    if (isBlockedPage(response) || Number(response.status) >= 400) {
      return {
        ok: false,
        fallback: PUBLIC_FALLBACK_MESSAGE,
        error: `Bing returned a blocked/limited response (HTTP ${response.status}). Use the launch links and paste results.`,
        candidates: [],
      };
    }
    const allResults = parseBingHtml(response.body).slice(0, 15);
    // Bing often returns generic dictionary/encyclopedia results for quoted
    // queries; keep only Uganda-relevant hits so runs do not save noise.
    const UGANDA_RE = /uganda|kampala|entebbe|jinja|mbarara|gulu|wakiso|ntinda|bugolobi|kololo|nakawa|\+256|\.ug\b|\b07\d{8}\b/i;
    const JUNK_RE = /wikipedia\.org|merriam-webster\.com|dictionary\.com|thefreedictionary\.com|imdb\.com|britannica\.com|vocabulary\.com|cambridge\.org|tripadvisor\.|booking\.com|youtube\.com/i;
    const results = allResults.filter((r) => UGANDA_RE.test(`${r.title} ${r.snippet} ${r.url}`) && !JUNK_RE.test(r.url));
    if (results.length === 0) {
      return {
        ok: false,
        fallback: PUBLIC_FALLBACK_MESSAGE,
        error: 'No public Bing results were parsed. Use the launch links and paste results.',
        candidates: [],
      };
    }
    const candidates = results.map((r) => normalizeCandidate({
      source_type: 'web_search',
      source_name: sourceName,
      source_url: r.url,
      title: r.title,
      business_name: r.title,
      snippet: r.snippet,
      contact_hints: extractContactHints(`${r.title}\n${r.snippet}`, { baseUrl: r.url }),
      signal_date: now.toISOString(),
      source_meta: { query, engine: 'bing' },
    }, { now }));
    return { ok: true, candidates, fallback: null, error: null };
  } catch (err) {
    return {
      ok: false,
      fallback: PUBLIC_FALLBACK_MESSAGE,
      error: `Bing fetch failed: ${err.message}. Use the launch links and paste results.`,
      candidates: [],
    };
  }
}

function extractTag(block, names) {
  for (const name of names) {
    const re = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i');
    const match = block.match(re);
    if (match) return match[1];
  }
  return '';
}

function unwrapCdata(value) {
  return String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
}

function extractAtomLink(block) {
  const linkTags = [...String(block).matchAll(/<link\b[^>]*>/gi)];
  for (const tag of linkTags) {
    const href = tag[0].match(/href\s*=\s*["']([^"']+)["']/i);
    if (href) {
      const rel = tag[0].match(/rel\s*=\s*["']([^"']+)["']/i);
      if (!rel || rel[1].toLowerCase() === 'alternate') return decodeEntities(href[1]);
    }
  }
  return '';
}

function toIsoDate(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Parse RSS 2.0 or Atom XML into normalized feed items (pure).
 */
export function parseFeedXml(xml, { feedUrl = '', feedName = '', now = new Date() } = {}) {
  const source = String(xml || '');
  const isAtom = /<feed\b/i.test(source);
  const channelTitle = stripHtml(unwrapCdata(extractTag(source, ['title'])));
  const itemBlocks = isAtom
    ? [...source.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].map((m) => m[1])
    : [...source.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
  const items = [];
  for (const block of itemBlocks) {
    const title = stripHtml(unwrapCdata(extractTag(block, ['title'])));
    let link = '';
    if (isAtom) {
      link = extractAtomLink(block);
    } else {
      link = stripHtml(unwrapCdata(extractTag(block, ['link'])));
    }
    const description = stripHtml(unwrapCdata(extractTag(block, ['description', 'summary', 'content:encoded', 'content'])));
    const dateRaw = unwrapCdata(extractTag(block, ['pubDate', 'published', 'updated', 'dc:date']));
    const date = toIsoDate(dateRaw);
    if (!title && !description && !link) continue;
    items.push({
      title: title || description.slice(0, 120) || 'Feed item',
      url: link || feedUrl,
      snippet: description.slice(0, 1000),
      signal_date: date || now.toISOString(),
      source_name: feedName || channelTitle || (feedUrl ? new URL(feedUrl).hostname : 'RSS/Atom feed'),
      source_url: link || feedUrl,
      feed_url: feedUrl,
    });
  }
  return { feedTitle: channelTitle || feedName || feedUrl, items };
}

export function feedItemsToCandidates(items, { now = new Date() } = {}) {
  return items.map((item) => normalizeCandidate({
    source_type: 'rss_intent',
    source_name: item.source_name,
    source_url: item.source_url,
    title: item.title,
    business_name: item.title,
    snippet: item.snippet,
    contact_hints: extractContactHints(`${item.title}\n${item.snippet}`, { baseUrl: item.source_url }),
    signal_date: item.signal_date,
    source_meta: { feed_url: item.feed_url || null },
  }, { now }));
}

export async function fetchFeedCandidates(feed, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 7000,
  now = new Date(),
  maxItems = 15,
} = {}) {
  const feedUrl = typeof feed === 'string' ? feed : feed?.url;
  const feedName = typeof feed === 'string' ? '' : (feed?.name || '');
  try {
    const response = await safeFetch(feedUrl, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 512 * 1024,
      accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml,text/plain,*/*;q=0.1',
    });
    if (!response.ok) {
      return { ok: false, error: `Feed returned HTTP ${response.status}.`, candidates: [] };
    }
    const parsed = parseFeedXml(response.body, { feedUrl: response.url || feedUrl, feedName, now });
    const candidates = feedItemsToCandidates(parsed.items.slice(0, maxItems), { now });
    return { ok: true, error: null, candidates, feed_title: parsed.feedTitle };
  } catch (err) {
    return {
      ok: false,
      error: `Feed fetch failed (${feedUrl}): ${err.message}`,
      candidates: [],
    };
  }
}

/**
 * Run configured public search queries (optionally DuckDuckGo HTML) and
 * RSS/Atom feeds. Always resolves; source failures become non-fatal errors.
 */
export async function collectWebSearchCandidates({
  icp = null,
  queries = null,
  feeds = [],
  customQueries = [],
  enableDuckDuckGo = true,
  maxQueriesToFetch = 3,
  maxCandidates = 20,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 7000,
  now = new Date(),
  sourceName = 'DuckDuckGo public search',
} = {}) {
  const queryList = Array.isArray(queries) ? queries : buildQueries(icp, { customQueries });
  const candidates = [];
  const errors = [];
  let fallbackNeeded = false;
  const sourcesChecked = [];

  if (enableDuckDuckGo) {
    sourcesChecked.push('web_search');
    const toFetch = queryList.slice(0, Math.max(0, Math.min(10, Number(maxQueriesToFetch) || 0)));
    for (const q of toFetch) {
      let result = await fetchDuckDuckGoQuery(q.query, { fetchImpl, lookup, timeoutMs, now, sourceName });
      // DuckDuckGo frequently bot-blocks the HTML endpoint (HTTP 202/429).
      // Fall back to Bing's public HTML results before giving up on the query.
      if (!result.ok) {
        const bing = await fetchBingQuery(q.query, { fetchImpl, lookup, timeoutMs, now });
        if (bing.ok) {
          result = bing;
        } else {
          errors.push(result.error || bing.error || 'Public search failed.');
          fallbackNeeded = true;
          continue;
        }
      }
      if (result.ok) {
        candidates.push(...result.candidates);
      }
    }
    if (toFetch.length === 0) {
      fallbackNeeded = true;
      errors.push(`No public search queries were fetched automatically. Use the one-click launch links (${PUBLIC_FALLBACK_MESSAGE}).`);
    }
  }

  const feedList = Array.isArray(feeds) ? feeds.filter(Boolean) : [];
  if (feedList.length > 0) {
    sourcesChecked.push('rss_intent');
    for (const feed of feedList.slice(0, 10)) {
      const result = await fetchFeedCandidates(feed, { fetchImpl, lookup, timeoutMs, now });
      if (result.ok) {
        candidates.push(...result.candidates);
      } else if (result.error) {
        errors.push(result.error);
      }
    }
  }

  // Rank by intent score, keep deterministic order, cap output.
  const sorted = [...candidates].sort((a, b) => (b.intent_score || 0) - (a.intent_score || 0));
  return {
    ok: candidates.length > 0 || errors.length === 0,
    candidates: sorted.slice(0, Math.max(1, Number(maxCandidates) || 20)),
    errors,
    fallback: fallbackNeeded && candidates.length === 0 ? PUBLIC_FALLBACK_MESSAGE : null,
    sources_checked: sourcesChecked,
    queries: queryList,
  };
}

const WEBSITE_LOOKUP_STOPWORDS = new Set([
  'the', 'and', 'for', 'of', 'in', 'at', 'on', 'uganda', 'kampala', 'entebbe', 'jinja',
  'wakiso', 'mbarara', 'gulu', 'hospital', 'clinic', 'medical', 'centre', 'center',
  'health', 'services', 'service', 'company', 'limited', 'ltd', 'group', 'official',
  'website', 'homepage', 'ug', 'co', 'com',
]);
const WEBSITE_LOOKUP_BLOCKED_HOSTS = [
  'facebook.com', 'instagram.com', 'linkedin.com', 'tiktok.com', 'x.com', 'twitter.com',
  'youtube.com', 't.me', 'wa.me', 'whatsapp.com', 'yellow.ug', 'find.ug', 'jiji.ug',
  'mapcarta.com', 'wikipedia.org', 'tripadvisor.com', 'booking.com', 'yelp.com',
  'zoominfo.com', 'rocketreach.co', 'crunchbase.com', 'google.com', 'bing.com',
  'duckduckgo.com', 'directory',
];

function websiteLookupTokens(value) {
  return String(value || '').toLowerCase().replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !WEBSITE_LOOKUP_STOPWORDS.has(token));
}

function isDirectoryOrSocialHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  return WEBSITE_LOOKUP_BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

/**
 * Find a likely official website for a directory/map business whose URL is
 * absent. This is deliberately labelled inferred: a search result is not
 * proof of domain ownership. Returns quickly and never throws.
 */
export async function lookupBusinessWebsite(businessName, {
  area = 'Kampala',
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 2800,
  now = new Date(),
} = {}) {
  const name = String(businessName || '').trim().slice(0, 160);
  if (name.length < 3) return { status: 'not_searched', reason: 'business_name_missing' };
  const distinctive = websiteLookupTokens(name);
  if (distinctive.length === 0) return { status: 'not_searched', reason: 'no_distinctive_name_tokens' };
  const query = `"${name}" ${String(area || 'Kampala').trim()} Uganda official website`;
  const engines = [
    ['duckduckgo', fetchDuckDuckGoQuery],
    ['bing', fetchBingQuery],
  ];
  let lastError = null;
  for (const [engine, fetchSearch] of engines) {
    const result = await fetchSearch(query, {
      fetchImpl, lookup, timeoutMs, now,
      sourceName: `${engine} official website lookup`,
    });
    if (!result.ok) {
      lastError = result.error || `${engine} search did not return public results.`;
      continue;
    }

    const ranked = (result.candidates || []).map((item) => {
      let parsed;
      try { parsed = new URL(item.source_url); } catch { return null; }
      if (!/^https?:$/.test(parsed.protocol) || isDirectoryOrSocialHost(parsed.hostname)) return null;
      const haystack = `${item.title || ''} ${item.snippet || ''}`.toLowerCase();
      const matched = distinctive.filter((token) => haystack.includes(token));
      const titleMatches = distinctive.filter((token) => String(item.title || '').toLowerCase().includes(token));
      const ratio = matched.length / distinctive.length;
      const titleRatio = titleMatches.length / distinctive.length;
      const locationMatch = haystack.includes(String(area || 'Kampala').trim().toLowerCase());
      let confidenceScore = Math.round(ratio * 55 + titleRatio * 35 + (locationMatch ? 10 : 0));
      if (parsed.hostname.split('.').length <= 2) confidenceScore += 2;
      return {
        url: parsed.origin,
        source_url: parsed.href,
        result_title: String(item.title || '').slice(0, 240),
        snippet: String(item.snippet || '').slice(0, 500),
        confidence_score: Math.min(100, confidenceScore),
        matched_tokens: matched,
      };
    }).filter(Boolean).filter((item) => item.confidence_score >= 58 && item.matched_tokens.length > 0)
      .sort((a, b) => b.confidence_score - a.confidence_score);

    if (ranked.length) {
      const best = ranked[0];
      return {
        status: 'candidate_found',
        confidence: 'inferred',
        website_url: best.url,
        result_url: best.source_url,
        result_title: best.result_title,
        snippet: best.snippet,
        confidence_score: best.confidence_score,
        matched_tokens: best.matched_tokens,
        engine,
        query,
        checked_at: (now instanceof Date ? now : new Date()).toISOString(),
        requires_manual_confirmation: true,
      };
    }
    lastError = `No sufficiently relevant official-site candidate was found with ${engine}.`;
  }

  return {
    status: 'no_match',
    confidence: 'unknown',
    query,
    checked_at: (now instanceof Date ? now : new Date()).toISOString(),
    reason: lastError || 'No relevant public search result was found.',
  };
}
