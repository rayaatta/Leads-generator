// find.ug public directory source (WordPress/Listeo listing pages).
// Public category pages are parsed without a headless browser. Listing detail
// pages may be Cloudflare-protected; those are skipped gracefully.

import { normalizeCandidate, scoreIntent } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { decodeEntities } from './html-parse.js';
import { safeFetch } from './urlSafety.js';
import { isExcludedBusiness } from './lead-score.js';

export const FIND_UG_CATEGORY_URLS = [
  'https://find.ug/listing-category/business-services/',
  'https://find.ug/listing-category/health-beauty/',
  'https://find.ug/listing-category/tourism-accommodation/guest-houses-tourism-accommodation/',
  'https://find.ug/listing-category/food-drink/catering-food-drink/',
  'https://find.ug/listing-category/shopping/',
];
export const FIND_UG_TAXONOMY_URL = 'https://find.ug/all-categories';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

const TARGET_AREA_RE = /\b(kampala|entebbe|jinja|wakiso|ntinda|bugolobi|kololo|nakasero|muyenga|kabalagala|kansanga|makindye|nansana|kira|mukono|kajjansi)\b/i;

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function slugToLabel(slug) {
  return String(slug || '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

export function parseFindUgCards(html, { pageUrl = '', category = null, now = new Date() } = {}) {
  const source = String(html || '');
  const blocks = source.split(/listing-card-container-nl/).slice(1);
  const out = [];
  const seen = new Set();
  for (const rawBlock of blocks) {
    const block = rawBlock.slice(0, 12000);
    const hrefMatch = block.match(/href="(https:\/\/find\.ug\/listing\/[^"#]+)"/i);
    if (!hrefMatch) continue;
    const url = hrefMatch[1];
    if (seen.has(url)) continue;
    const titleMatch = block.match(/<h2[^>]*class="[^"]*listing-title[^"]*"[^>]*>([\s\S]*?)<\/h2>/i)
      || block.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
    const name = stripTags(titleMatch?.[1] || '');
    if (!name) continue;
    const locMatch = block.match(/<p[^>]*class="[^"]*listing-location[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const address = stripTags(locMatch?.[1] || '');
    const excerptMatch = block.match(/<p[^>]*class="[^"]*listing-excerpt[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const description = stripTags(excerptMatch?.[1] || '');
    const statusText = stripTags(block);
    if (/now\s+closed|permanently\s+closed|closed\s+permanently/i.test(statusText)) continue;

    const haystack = `${name} ${address} ${description} ${url}`;
    if (!TARGET_AREA_RE.test(haystack)) continue;
    const areaMatch = address.match(TARGET_AREA_RE) || haystack.match(TARGET_AREA_RE);
    const area = areaMatch ? areaMatch[1].replace(/\b\w/g, (c) => c.toUpperCase()) : null;
    const hints = extractContactHints(`${name}\n${description}\n${address}`, { baseUrl: pageUrl || url });
    // Only count an external website link if one is explicitly present in the card.
    const externalLink = block.match(/href="(https?:\/\/(?!find\.ug)[^"#]+)"/i);
    const websiteUrl = externalLink ? externalLink[1] : null;
    const websiteStatus = websiteUrl ? 'exists' : 'missing';
    const categoryLabel = category || slugToLabel((pageUrl.match(/listing-category\/([^/]+)/) || [])[1] || 'Business');
    const exclusion = isExcludedBusiness(name, categoryLabel);
    if (exclusion.excluded) continue;
    const scored = scoreIntent({
      text: `${name}\n${description}\n${address}`,
      contact_hints: hints,
      signal_date: now.toISOString(),
      source_type: 'find_ug',
      website_status: websiteStatus === 'missing' ? 'no_website' : 'exists',
      now,
    });
    seen.add(url);
    out.push(normalizeCandidate({
      source_type: 'find_ug',
      source_name: 'Find.ug',
      source_url: url,
      title: name,
      business_name: name,
      snippet: description || address,
      category: categoryLabel,
      area,
      address: address || null,
      contact_hints: hints,
      website_url: websiteUrl,
      website_status: websiteStatus,
      website_gap_status: websiteUrl ? 'active' : 'none',
      signal_date: now.toISOString(),
      signal_strength: websiteUrl ? scored.signal_strength : 'directory_gap',
      intent_score: websiteUrl ? scored.intent_score : Math.max(scored.intent_score, 55),
      why_matched: websiteUrl ? scored.why_matched : [...new Set([...(scored.why_matched || []), 'Find.ug listing has no website'])],
      source_meta: { directory: 'find.ug', category_url: pageUrl || null, open_status: 'open' },
    }, { now }));
  }
  return out;
}

export function parseFindUgDetail(html, { url = '', now = new Date() } = {}) {
  const text = stripTags(html);
  if (/now\s+closed|permanently\s+closed/i.test(text)) return null;
  const titleMatch = String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const name = stripTags(titleMatch?.[1] || '');
  if (!name) return null;
  const hints = extractContactHints(String(html), { baseUrl: url });
  const website = (String(html).match(/href="(https?:\/\/(?!find\.ug)[^"#]+)"/i) || [])[1] || hints.website_url || null;
  return normalizeCandidate({
    source_type: 'find_ug',
    source_name: 'Find.ug',
    source_url: url,
    title: name,
    business_name: name,
    snippet: text.slice(0, 500),
    contact_hints: hints,
    website_url: website,
    website_status: website ? 'exists' : 'missing',
    website_gap_status: website ? 'active' : 'none',
    signal_date: now.toISOString(),
    source_meta: { directory: 'find.ug', fetched: true },
  }, { now });
}

export async function collectFindUgCandidates({
  categories = FIND_UG_CATEGORY_URLS,
  maxCandidates = 20,
  maxPagesPerCategory = 1,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 10000,
  now = new Date(),
} = {}) {
  const errors = [];
  const candidates = [];
  const seen = new Set();
  const urls = (Array.isArray(categories) ? categories : FIND_UG_CATEGORY_URLS).slice(0, 8);
  for (const baseUrl of urls) {
    for (let page = 1; page <= Math.max(1, Math.min(3, Number(maxPagesPerCategory) || 1)); page += 1) {
      const url = page === 1 ? baseUrl : `${baseUrl.replace(/\/?$/, '/')}page/${page}/`;
      try {
        const res = await safeFetch(url, {
          fetchImpl,
          lookup,
          timeoutMs,
          maxBytes: 1200 * 1024,
          headers: BROWSER_HEADERS,
        });
        if (!res.ok) {
          errors.push(`find.ug ${url}: HTTP ${res.status}${[403, 429, 503].includes(res.status) ? ' (blocked; skipped gracefully)' : ''}`);
          break;
        }
        if (/just a moment|cf-chl|captcha/i.test(res.body.slice(0, 4000))) {
          errors.push(`find.ug ${url}: bot challenge page; skipped gracefully`);
          break;
        }
        const parsed = parseFindUgCards(res.body, { pageUrl: url, now });
        for (const c of parsed) {
          if (!c.source_url || seen.has(c.source_url)) continue;
          seen.add(c.source_url);
          candidates.push(c);
          if (candidates.length >= maxCandidates) break;
        }
        if (candidates.length >= maxCandidates) break;
      } catch (err) {
        errors.push(`find.ug ${url}: ${err.message}`);
        break;
      }
    }
    if (candidates.length >= maxCandidates) break;
  }
  candidates.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  return { candidates: candidates.slice(0, maxCandidates), errors, checked: urls.length };
}
