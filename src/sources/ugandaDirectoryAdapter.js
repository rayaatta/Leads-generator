import { normalizeCandidate, scoreIntent } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { parseHtmlDocument, decodeEntities } from './html-parse.js';
import { buildHintsFromPage } from './quickCapture.js';
import { assertSafeUrl, safeFetch, UrlSafetyError } from './urlSafety.js';
import { DIRECTORY_SOURCES, matchDirectoryUrl, getPublicDirectories } from './uganda-directories.js';

// ---------------------------------------------------------------------------
// Uganda-focused public directories / classifieds + Directory URL Importer.
// ---------------------------------------------------------------------------
// No gated platforms and no scraping behind logins. The importer only fetches
// a public HTML listing URL supplied by the user (validated against SSRF),
// extracts title/meta/contact links and flags a missing or broken website.

export const UGANDA_DIRECTORIES = DIRECTORY_SOURCES;

export function listUgandaDirectories() {
  return getPublicDirectories().map((source) => ({
    id: source.id,
    name: source.name,
    base_url: source.base_url,
    hostnames: [new URL(source.base_url).hostname.replace(/^www\./, '')],
    kind: source.category,
    fetch_status: source.fetch_status,
    notes: source.notes,
  }));
}

export function findDirectoryForUrl(url) {
  const matched = matchDirectoryUrl(url);
  if (matched?.source) return matched.source;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return DIRECTORY_SOURCES.find((source) => {
      try {
        const baseHost = new URL(source.base_url).hostname.toLowerCase().replace(/^www\./, '');
        return host === baseHost || host.endsWith(`.${baseHost}`);
      } catch {
        return false;
      }
    }) || null;
  } catch {
    return null;
  }
}

export function isKnownDirectoryUrl(url) {
  return Boolean(findDirectoryForUrl(url));
}

function cleanDirectoryTitle(title, host) {
  const value = String(title || '').trim();
  if (!value) return host || 'Directory listing';
  // Strip common " | SiteName" / " - Jiji Uganda" suffixes.
  const parts = value.split(/\s+[|\-–—]\s+/);
  return parts[0].trim() || value;
}

/**
 * Pure parser for a public directory/classified listing page.
 * `checkWebsite` is handled by the async importer; this returns website_status
 * 'missing' when no external website link exists, otherwise 'exists'.
 */
/**
 * Links that are part of the directory site's own chrome (footers, social
 * follow buttons, map directions, ad/analytics hosts) and never a business's
 * own website.
 */
const DIRECTORY_CHROME_PATTERNS = [
  /(^|\.)yellow\.ug$/i,
  /(^|\.)yellowpages\.co\.ug$/i,
  /(^|\.)yellowpages-uganda\.com$/i,
  /(^|\.)woomar\.com$/i,
  /(^|\.)jiji\.ug$/i,
  /(^|\.)find\.ug$/i,
  /(^|\.)businessdirectory\.co\.ug$/i,
  /(^|\.)whitepagesuganda\.com$/i,
  /(^|\.)africalistings\.com$/i,
  /(^|\.)google\.com$/i,
  /(^|\.)googleusercontent\.com$/i,
  /(^|\.)gstatic\.com$/i,
  /(^|\.)googleapis\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)fb\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)linkedin\.com$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)tiktok\.com$/i,
  /(^|\.)whatsapp\.com$/i,
  /(^|\.)wa\.me$/i,
];

function isDirectoryChromeUrl(url, directoryHost) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (directoryHost && (host === directoryHost || host.endsWith(`.${directoryHost}`))) return true;
    return DIRECTORY_CHROME_PATTERNS.some((re) => re.test(host));
  } catch {
    return true;
  }
}

/**
 * Find the business's own website link in a listing page, ignoring the
 * directory's footer/social/map chrome links.
 */
export function extractBusinessWebsite(html, pageUrl) {
  let pageHost = '';
  try { pageHost = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* ignore */ }
  const html_text = String(html || '');
  for (const m of html_text.matchAll(/<a\b[^>]*href="(https?:\/\/[^"#]+)"[^>]*>/gi)) {
    const url = m[1].replace(/&amp;/g, '&');
    if (isDirectoryChromeUrl(url, pageHost)) continue;
    return url;
  }
  return null;
}

export function parseDirectoryListingHtml(html, pageUrl, { now = new Date(), sourceName = null } = {}) {
  const parsed = parseHtmlDocument(html, pageUrl);
  const hints = buildHintsFromPage(parsed, pageUrl);
  const host = (() => {
    try { return new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { return ''; }
  })();
  const directory = findDirectoryForUrl(pageUrl);
  const title = decodeEntities(parsed.title || parsed.h1 || host);
  const businessName = decodeEntities(parsed.jsonLd?.name
    || parsed.h1
    || cleanDirectoryTitle(parsed.title, host)
    || host);
  const snippet = parsed.description || (parsed.text ? parsed.text.slice(0, 500) : '');
  const websiteUrl = parsed.jsonLd?.website || extractBusinessWebsite(html, pageUrl) || null;
  const websiteStatus = websiteUrl ? 'exists' : 'missing';
  if (!websiteUrl) hints.website_url = null;

  const scored = scoreIntent({
    text: `${businessName}\n${snippet}`,
    contact_hints: hints,
    signal_date: now.toISOString(),
    source_type: 'uganda_directory',
    website_status: websiteStatus,
    now,
  });

  return normalizeCandidate({
    source_type: 'uganda_directory',
    source_name: sourceName || directory?.name || host || 'Uganda directory',
    source_url: pageUrl,
    title: businessName || title,
    business_name: businessName,
    snippet,
    address: parsed.jsonLd?.address || null,
    contact_hints: hints,
    website_url: websiteUrl,
    website_status: websiteStatus,
    signal_date: now.toISOString(),
    signal_strength: scored.signal_strength,
    intent_score: scored.intent_score,
    why_matched: scored.why_matched,
    source_meta: {
      directory_id: directory?.id || null,
      fetched: true,
      warnings: [],
    },
  }, { now });
}

/**
 * Probe a listing's website link to see whether it is reachable.
 * Unsafe/private URLs are treated as broken rather than fetched.
 */
export async function checkWebsiteHealth(url, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 6000,
} = {}) {
  try {
    const response = await safeFetch(url, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 64 * 1024,
    });
    if (response.ok) return { status: 'exists', http_status: response.status, error: null };
    if ([404, 410].includes(response.status)) {
      return { status: 'broken', http_status: response.status, error: `HTTP ${response.status}` };
    }
    // 401/403 pages still exist but may block bots; 5xx is broken.
    if (response.status >= 500) {
      return { status: 'broken', http_status: response.status, error: `HTTP ${response.status}` };
    }
    return { status: 'exists', http_status: response.status, error: null };
  } catch (err) {
    return { status: 'broken', http_status: null, error: err.message };
  }
}

/**
 * Import one public directory listing URL into a normalized candidate.
 * Throws UrlSafetyError for invalid / private / gated URLs.
 */
export async function importDirectoryUrl(url, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 8000,
  now = new Date(),
  checkWebsite = true,
  sourceName = null,
} = {}) {
  // Validate structure first (allowGated here only so we can produce a clear
  // error below instead of attempting a fetch).
  const safe = assertSafeUrl(url, { allowGated: true });
  const canonicalUrl = safe.toString();
  const directory = findDirectoryForUrl(canonicalUrl);
  const host = safe.hostname.replace(/^www\./, '');
  let response;
  try {
    response = await safeFetch(canonicalUrl, { fetchImpl, lookup, timeoutMs, maxBytes: 512 * 1024 });
  } catch (err) {
    if (err instanceof UrlSafetyError && ['GATED_PLATFORM', 'BLOCKED_PRIVATE_ADDRESS', 'BLOCKED_HOST', 'INVALID_URL', 'INVALID_SCHEME', 'BLOCKED_PORT'].includes(err.code)) {
      throw err;
    }
    const scored = scoreIntent({ text: host, source_type: 'uganda_directory', website_status: 'unknown', now });
    return normalizeCandidate({
      source_type: 'uganda_directory',
      source_name: sourceName || directory?.name || host,
      source_url: canonicalUrl,
      title: host,
      business_name: host,
      snippet: canonicalUrl,
      contact_hints: {},
      website_status: 'unknown',
      signal_date: now.toISOString(),
      signal_strength: scored.signal_strength,
      intent_score: scored.intent_score,
      why_matched: scored.why_matched,
      source_meta: { directory_id: directory?.id || null, fetched: false, warnings: [`Could not fetch listing (${err.message}).`] },
    }, { now });
  }

  if (!response.ok) {
    const scored = scoreIntent({ text: host, source_type: 'uganda_directory', website_status: 'unknown', now });
    return normalizeCandidate({
      source_type: 'uganda_directory',
      source_name: sourceName || directory?.name || host,
      source_url: canonicalUrl,
      title: host,
      business_name: host,
      snippet: canonicalUrl,
      contact_hints: {},
      website_status: 'unknown',
      signal_date: now.toISOString(),
      signal_strength: scored.signal_strength,
      intent_score: scored.intent_score,
      why_matched: scored.why_matched,
      source_meta: {
        directory_id: directory?.id || null,
        fetched: false,
        warnings: [`Listing returned HTTP ${response.status}; using URL metadata only.`],
      },
    }, { now });
  }

  const candidate = parseDirectoryListingHtml(response.body, response.url || canonicalUrl, {
    now,
    sourceName: sourceName || directory?.name || null,
  });

  if (candidate.website_url) {
    if (checkWebsite) {
      const health = await checkWebsiteHealth(candidate.website_url, { fetchImpl, lookup, timeoutMs: Math.min(timeoutMs, 6000) });
      candidate.website_status = health.status;
      if (health.status === 'broken') {
        candidate.signal_strength = 'directory_gap';
        candidate.intent_score = Math.max(candidate.intent_score, 45);
        candidate.why_matched = [...new Set([...(candidate.why_matched || []), `Directory website link is broken (${health.error || 'unreachable'})`])];
        candidate.source_meta = { ...candidate.source_meta, website_health: health };
      }
    }
  } else {
    candidate.website_status = 'missing';
    candidate.signal_strength = 'directory_gap';
  }

  return candidate;
}

/**
 * Public yellow.ug category pages that list Ugandan businesses (login-free).
 */
export const YELLOW_UG_CATEGORIES = [
  'doctors-and-clinics',
  'restaurants',
  'schools',
  'lawyers',
  'estate-agents',
  'construction-services',
  'shopping-centres',
  'vehicle-services',
  'employment-agencies',
];

function extractYellowCompanyLinks(html, baseUrl = 'https://yellow.ug/') {
  const links = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/href="(\/company\/[0-9]+\/[^"#?]+)"/g)) {
    try {
      const abs = new URL(m[1], baseUrl).toString();
      if (!seen.has(abs)) { seen.add(abs); links.push(abs); }
    } catch { /* skip malformed */ }
  }
  return links;
}

/**
 * Discover businesses from public yellow.ug category pages: fetch a category
 * listing, then inspect each company page for contacts and a missing website.
 * No login, no headless browser, SSRF-safe fetches only.
 */
export async function discoverYellowUgCandidates({
  categories = YELLOW_UG_CATEGORIES,
  maxCandidates = 10,
  maxPagesPerCategory = 1,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 8000,
  now = new Date(),
} = {}) {
  const errors = [];
  const companyLinks = [];
  const seen = new Set();
  const cats = (Array.isArray(categories) ? categories : YELLOW_UG_CATEGORIES)
    .map((c) => String(c || '').trim().replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .slice(0, 6);

  for (const slug of cats) {
    const url = `https://yellow.ug/category/${encodeURIComponent(slug)}`;
    try {
      const res = await safeFetch(url, { fetchImpl, lookup, timeoutMs, maxBytes: 400 * 1024 });
      if (!res.ok) { errors.push(`yellow.ug ${slug}: HTTP ${res.status}`); continue; }
      const links = extractYellowCompanyLinks(res.body, 'https://yellow.ug/');
      for (const link of links) {
        if (!seen.has(link)) { seen.add(link); companyLinks.push(link); }
      }
    } catch (err) {
      errors.push(`yellow.ug ${slug}: ${err.message}`);
    }
  }

  const candidates = [];
  const limit = Math.max(1, Number(maxCandidates) || 10);
  // Inspect a few more than needed so missing-website businesses can be ranked first.
  const toInspect = companyLinks.slice(0, Math.min(companyLinks.length, limit * 2));
  for (const url of toInspect) {
    if (candidates.length >= limit * 2) break;
    try {
      const candidate = await importDirectoryUrl(url, {
        fetchImpl,
        lookup,
        timeoutMs,
        now,
        checkWebsite: false,
        sourceName: 'Yellow Uganda (yellow.ug)',
      });
      if (candidate && candidate.business_name) candidates.push(candidate);
    } catch (err) {
      errors.push(`${url}: ${err.message}`);
    }
  }

  // Businesses without a website (or with a broken one) are the best leads.
  const rank = (c) => (c.website_status === 'missing' ? 2 : c.website_status === 'broken' ? 1 : 0);
  candidates.sort((a, b) => rank(b) - rank(a) || (b.intent_score || 0) - (a.intent_score || 0));
  return {
    candidates: candidates.slice(0, limit),
    errors,
    checked: cats.length,
    discovered: companyLinks.length,
  };
}

export async function importDirectoryUrls(urls, opts = {}) {
  const list = Array.isArray(urls) ? urls : [urls];
  const unique = [...new Set(list.map((u) => String(u || '').trim()).filter(Boolean))].slice(0, 20);
  const candidates = [];
  const errors = [];
  for (const url of unique) {
    try {
      const candidate = await importDirectoryUrl(url, opts);
      candidates.push(candidate);
    } catch (err) {
      errors.push({ url, code: err.code || 'IMPORT_FAILED', message: err.message });
    }
  }
  return { candidates, errors, checked: unique.length };
}

/**
 * Structured intake for a directory/classified entry copied from a listing
 * (or a small pasted list): normalizes it and flags a missing website.
 */
export function normalizeDirectoryEntry(entry = {}, { now = new Date() } = {}) {
  const raw = entry && typeof entry === 'object' ? entry : {};
  const textBlob = [raw.name, raw.title, raw.snippet, raw.notes, raw.phone, raw.email, raw.whatsapp, raw.address]
    .filter(Boolean).join('\n');
  const extracted = extractContactHints(textBlob, { baseUrl: raw.source_url || null });
  const phones = [...new Set([...(extracted.phones || []), ...(raw.phone ? [raw.phone] : [])])];
  const emails = [...new Set([...(extracted.emails || []), ...(raw.email ? [String(raw.email).toLowerCase()] : [])])];
  const whatsapp = [...new Set([...(extracted.whatsapp || []), ...(raw.whatsapp ? [raw.whatsapp] : [])])];
  const websiteUrl = raw.website_url || raw.website || extracted.website_url || null;
  const websiteStatus = websiteUrl ? 'exists' : 'missing';
  const hints = { ...extracted, phones, emails, whatsapp };
  const name = String(raw.name || raw.title || 'Directory lead').trim();
  const snippet = String(raw.snippet || raw.notes || '').trim();
  const scored = scoreIntent({
    text: `${name}\n${snippet}`,
    contact_hints: hints,
    signal_date: raw.signal_date || now.toISOString(),
    source_type: 'uganda_directory',
    website_status: websiteStatus,
    now,
  });
  return normalizeCandidate({
    source_type: 'uganda_directory',
    source_name: raw.source_name || 'Uganda directory (structured intake)',
    source_url: raw.source_url || raw.url || null,
    title: name,
    business_name: name,
    snippet,
    category: raw.category || null,
    area: raw.area || null,
    address: raw.address || null,
    contact_hints: hints,
    website_url: websiteUrl,
    website_status: websiteStatus,
    signal_date: raw.signal_date || now.toISOString(),
    signal_strength: scored.signal_strength,
    intent_score: scored.intent_score,
    why_matched: scored.why_matched,
    source_meta: { structured_intake: true },
  }, { now });
}
