// Jiji Uganda classifieds (public listings, no login) + local-news searches.
// Jiji is often Cloudflare-protected: blocked responses are reported and
// skipped gracefully. News searches use public DuckDuckGo/Bing HTML results.

import { normalizeCandidate } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { decodeEntities } from './html-parse.js';
import { safeFetch } from './urlSafety.js';
import { fetchDuckDuckGoQuery, fetchBingQuery } from './webSearchAdapter.js';
import { isExcludedBusiness } from './lead-score.js';

export const JIJI_CATEGORY_URLS = [
  'https://jiji.ug/kampala/building-and-trades-services',
  'https://jiji.ug/kampala/repair-services',
  'https://jiji.ug/kampala/printing-services',
  'https://jiji.ug/kampala/photography-and-video-services',
  'https://jiji.ug/kampala/party-catering-and-event-services',
  'https://jiji.ug/kampala/automotive-services',
  'https://jiji.ug/kampala/business-services',
];

export const LOCAL_NEWS_QUERIES = [
  'site:newvision.co.ug "new clinic" Kampala',
  'site:monitor.co.ug "opens" Kampala',
  'site:nilepost.co.ug "opens" Kampala business',
  '"new" "Kampala" "salon" OR "school" OR "hotel" 2026',
];

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function categoryFromUrl(url) {
  const slug = String(url || '').split('/').filter(Boolean).pop() || '';
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function parsePrice(text) {
  const m = String(text || '').match(/(?:UGX|USh|Shs?)\s*([0-9,]+)/i);
  return m ? m[0].trim() : null;
}

/**
 * Generic parser for Jiji listing pages. Handles JSON-LD and anchor cards.
 */
export function parseJijiHtml(html, { pageUrl = '', now = new Date() } = {}) {
  const out = [];
  const seen = new Set();
  const source = String(html || '');
  if (/just a moment|cf-chl|captcha/i.test(source.slice(0, 5000))) return out;

  // JSON-LD ItemList / Product / Offer entries.
  for (const script of source.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(script[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const flat = [];
      for (const item of items) {
        if (Array.isArray(item?.itemListElement)) flat.push(...item.itemListElement);
        else flat.push(item);
      }
      for (const raw of flat) {
        const item = raw?.item || raw;
        const name = item?.name || item?.headline;
        const url = item?.url || raw?.url;
        if (!name || !url) continue;
        if (/wanted|looking for|buy/i.test(name)) continue;
        if (seen.has(url)) continue;
        const description = item?.description || '';
        const address = typeof item?.address === 'string' ? item.address : item?.address?.addressLocality || '';
        const price = item?.offers?.price ? `UGX ${item.offers.price}` : null;
        if (isExcludedBusiness(name, categoryFromUrl(pageUrl)).excluded) continue;
        seen.add(url);
        const hints = extractContactHints(`${name}\n${description}\n${address}`, { baseUrl: url });
        out.push(normalizeCandidate({
          source_type: 'jiji_ug',
          source_name: 'Jiji Uganda classifieds',
          source_url: url,
          title: name,
          business_name: name,
          snippet: [description, price].filter(Boolean).join(' · ').slice(0, 1200),
          category: categoryFromUrl(pageUrl),
          area: address || 'Kampala',
          address: address || null,
          contact_hints: hints,
          website_url: hints.website_url || null,
          website_status: hints.website_url ? 'exists' : 'missing',
          website_gap_status: hints.website_url ? 'active' : 'none',
          signal_date: now.toISOString(),
          signal_strength: hints.website_url ? undefined : 'directory_gap',
          source_meta: { platform: 'jiji.ug', price, page_url: pageUrl },
        }, { now }));
      }
    } catch { /* ignore malformed JSON-LD */ }
  }

  // Fallback: anchor cards matching Jiji ad URL pattern.
  if (out.length === 0) {
    const anchors = [...source.matchAll(/<a\b[^>]*href="([^"]+\.html[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)];
    for (const m of anchors) {
      const href = m[1];
      if (!/^https?:\/\/(?:www\.)?jiji\.ug\//i.test(href) && !href.startsWith('/')) continue;
      const url = href.startsWith('/') ? `https://jiji.ug${href}` : href;
      const text = stripTags(m[2]);
      if (text.length < 6) continue;
      if (/wanted|looking for|buy/i.test(text)) continue;
      if (seen.has(url)) continue;
      const title = text.split(/\s{2,}|\n/)[0].slice(0, 160);
      if (isExcludedBusiness(title, categoryFromUrl(pageUrl)).excluded) continue;
      seen.add(url);
      const hints = extractContactHints(text, { baseUrl: url });
      out.push(normalizeCandidate({
        source_type: 'jiji_ug',
        source_name: 'Jiji Uganda classifieds',
        source_url: url,
        title,
        business_name: title,
        snippet: text.slice(0, 1000),
        category: categoryFromUrl(pageUrl),
        area: 'Kampala',
        contact_hints: hints,
        website_url: hints.website_url || null,
        website_status: hints.website_url ? 'exists' : 'missing',
        website_gap_status: hints.website_url ? 'active' : 'none',
        signal_date: now.toISOString(),
        source_meta: { platform: 'jiji.ug', page_url: pageUrl },
      }, { now }));
    }
  }
  return out;
}

export function newsResultToCandidate(result, query, { now = new Date() } = {}) {
  const hints = extractContactHints(`${result.title}\n${result.snippet}`, { baseUrl: result.url });
  const name = String(result.title || '').replace(/\s+[-|–]\s+.*$/, '').trim() || 'Local business news';
  if (isExcludedBusiness(name, 'Business').excluded) return null;
  return normalizeCandidate({
    source_type: 'web_search',
    source_name: 'Local news search',
    source_url: result.url,
    title: name,
    business_name: name,
    snippet: result.snippet || '',
    category: null,
    area: /entebbe/i.test(`${result.title} ${result.snippet}`) ? 'Entebbe'
      : /jinja/i.test(`${result.title} ${result.snippet}`) ? 'Jinja' : 'Kampala',
    contact_hints: hints,
    website_url: hints.website_url || null,
    website_status: hints.website_url ? 'exists' : 'missing',
    website_gap_status: hints.website_url ? 'active' : 'none',
    signal_date: now.toISOString(),
    source_meta: { query, news_search: true },
  }, { now });
}

export async function collectJijiAndNewsCandidates({
  maxCandidates = 20,
  maxNewsQueries = 2,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 9000,
  now = new Date(),
} = {}) {
  const errors = [];
  const candidates = [];

  // Jiji classifieds (may be Cloudflare-blocked; handled gracefully).
  let jijiBlocked = false;
  for (const url of JIJI_CATEGORY_URLS.slice(0, 4)) {
    try {
      const res = await safeFetch(url, { fetchImpl, lookup, timeoutMs, maxBytes: 900 * 1024, headers: BROWSER_HEADERS });
      if (!res.ok) {
        errors.push(`jiji.ug ${url}: HTTP ${res.status}${[403, 429, 503].includes(res.status) ? ' (blocked; skipped gracefully)' : ''}`);
        if ([403, 429, 503].includes(res.status)) { jijiBlocked = true; break; }
        continue;
      }
      if (/just a moment|cf-chl|captcha/i.test(res.body.slice(0, 5000))) {
        errors.push(`jiji.ug ${url}: bot challenge page; skipped gracefully`);
        jijiBlocked = true;
        break;
      }
      candidates.push(...parseJijiHtml(res.body, { pageUrl: url, now }));
    } catch (err) {
      errors.push(`jiji.ug ${url}: ${err.message}`);
    }
    if (candidates.length >= maxCandidates) break;
  }

  // Local-news public web searches (DuckDuckGo with Bing fallback).
  const queries = LOCAL_NEWS_QUERIES.slice(0, Math.max(0, Math.min(4, Number(maxNewsQueries) || 2)));
  for (const query of queries) {
    try {
      let result = await fetchDuckDuckGoQuery(query, { fetchImpl, lookup, timeoutMs, now, sourceName: 'Local news search' });
      if (!result.ok) result = await fetchBingQuery(query, { fetchImpl, lookup, timeoutMs, now, sourceName: 'Local news search' });
      if (!result.ok) {
        errors.push(`local news "${query}": ${result.error || 'no results'}`);
        continue;
      }
      for (const r of result.candidates.slice(0, 6)) {
        const c = newsResultToCandidate({ title: r.title, snippet: r.snippet, url: r.source_url }, query, { now });
        if (c) candidates.push(c);
      }
    } catch (err) {
      errors.push(`local news "${query}": ${err.message}`);
    }
    if (candidates.length >= maxCandidates) break;
  }

  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    const key = c.source_url || c.business_name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }
  unique.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  return { candidates: unique.slice(0, maxCandidates), errors, jiji_blocked: jijiBlocked };
}
