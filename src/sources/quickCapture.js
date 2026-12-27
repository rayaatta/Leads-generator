import { normalizeCandidate, scoreIntent } from './candidate.js';
import { extractContactHints, extractEmails, extractPhones, extractWhatsappLinks, normalizeUgandaPhone } from './contact-parser.js';
import { parseHtmlDocument } from './html-parse.js';
import { assertSafeUrl, safeFetch, UrlSafetyError } from './urlSafety.js';

export { UrlSafetyError };

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function deriveTitleFromText(text) {
  const firstLine = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
  if (!firstLine) return 'Captured note';
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine;
}

/**
 * Option B: parse pasted raw text / social post (WhatsApp group, Facebook
 * Group, LinkedIn, X, etc.) — never fetches the platform.
 */
export function parseRawText(text, {
  source_url = null,
  source_name = 'Quick capture (pasted text)',
  signal_date = null,
  now = new Date(),
  category = null,
  area = null,
} = {}) {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) {
    throw new UrlSafetyError('EMPTY_TEXT', 'Paste some text to capture.');
  }
  if (raw.length > 20000) {
    throw new UrlSafetyError('TEXT_TOO_LONG', 'Pasted text is too long (max 20,000 characters).');
  }
  const hints = extractContactHints(raw, { baseUrl: source_url });
  const scored = scoreIntent({
    text: raw,
    contact_hints: hints,
    signal_date: signal_date || now.toISOString(),
    source_type: 'quick_capture',
    now,
  });
  return normalizeCandidate({
    source_type: 'quick_capture',
    source_name,
    source_url: source_url || null,
    title: deriveTitleFromText(raw),
    business_name: deriveTitleFromText(raw),
    snippet: raw.slice(0, 1500),
    contact_hints: hints,
    website_url: hints.website_url,
    website_status: hints.website_url ? 'exists' : 'unknown',
    signal_date: signal_date || now.toISOString(),
    signal_strength: scored.signal_strength,
    intent_score: scored.intent_score,
    why_matched: scored.why_matched,
    category,
    area,
  }, { now });
}

export function buildHintsFromPage(parsed, pageUrl) {
  const linkText = [
    ...parsed.telLinks.map((t) => `tel:${t}`),
    ...parsed.mailtoLinks.map((m) => `mailto:${m}`),
    ...parsed.whatsappLinks,
    ...parsed.websiteLinks,
  ].join('\n');
  const textBlob = [
    parsed.title, parsed.description, parsed.h1, parsed.text,
    parsed.jsonLd?.telephone ? `tel:${parsed.jsonLd.telephone}` : '',
    parsed.jsonLd?.email || '',
    linkText,
  ].filter(Boolean).join('\n');

  const hints = extractContactHints(textBlob, {
    baseUrl: pageUrl,
    websiteCandidates: [
      ...(parsed.jsonLd?.website ? [parsed.jsonLd.website] : []),
      ...parsed.websiteLinks,
    ],
  });

  // Ensure tel:/mailto:/wa.me hrefs are represented even if text didn't match.
  const phones = new Set(hints.phones);
  for (const tel of parsed.telLinks) {
    const normalized = normalizeUgandaPhone(tel);
    if (normalized) phones.add(normalized);
  }
  for (const raw of parsed.jsonLd?.telephone ? [parsed.jsonLd.telephone] : []) {
    const normalized = normalizeUgandaPhone(raw);
    if (normalized) phones.add(normalized);
  }
  const emails = new Set(hints.emails);
  for (const email of [...parsed.mailtoLinks, ...extractEmails(parsed.jsonLd?.email || '')]) {
    if (email) emails.add(String(email).toLowerCase());
  }
  const whatsapp = new Set(hints.whatsapp);
  for (const link of [...parsed.whatsappLinks, ...extractWhatsappLinks(linkText)]) {
    if (link) whatsapp.add(link);
  }
  return {
    ...hints,
    phones: [...phones].slice(0, 20),
    emails: [...emails].slice(0, 20),
    whatsapp: [...whatsapp].slice(0, 10),
    website_url: parsed.jsonLd?.website || hints.website_url || null,
  };
}

/**
 * Option A: paste any public URL (blog, directory page, job board, listing).
 * Safely fetches public metadata and extracts contact hints. Gated social
 * platforms are never fetched; the user is asked to paste the text instead.
 */
export async function captureFromUrl(url, {
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 8000,
  now = new Date(),
  source_name = null,
  source_type = 'quick_capture',
  signal_date = null,
  checkWebsite = false,
} = {}) {
  // Structure is validated here; gated social hosts pass this check so the
  // fetch below can be caught and turned into a "paste the text" warning.
  const safeUrl = assertSafeUrl(url, { allowGated: true });
  const canonicalUrl = safeUrl.toString();
  const host = hostnameOf(canonicalUrl);
  const warnings = [];
  let fetched = false;
  let parsed = null;

  try {
    const response = await safeFetch(canonicalUrl, { fetchImpl, lookup, timeoutMs, maxBytes: 512 * 1024 });
    if (!response.ok) {
      warnings.push(`Page returned HTTP ${response.status}; using URL metadata only.`);
    }
    if (response.contentType && !/html|xml|text\/plain/i.test(response.contentType)) {
      warnings.push(`Page is not HTML (${response.contentType.split(';')[0]}); using URL metadata only.`);
    } else {
      parsed = parseHtmlDocument(response.body, response.url || canonicalUrl);
      fetched = true;
    }
  } catch (err) {
    if (err instanceof UrlSafetyError && err.code === 'GATED_PLATFORM') {
      warnings.push('Gated social platform was not fetched. Paste the post text instead for contact parsing.');
    } else if (err instanceof UrlSafetyError && ['BLOCKED_PRIVATE_ADDRESS', 'BLOCKED_HOST', 'INVALID_URL', 'INVALID_SCHEME', 'BLOCKED_PORT'].includes(err.code)) {
      throw err;
    } else {
      warnings.push(`Could not fetch page (${err.message}); using URL metadata only.`);
    }
  }

  const hints = parsed ? buildHintsFromPage(parsed, canonicalUrl) : { phones: [], emails: [], whatsapp: [], urls: [], social_urls: [], website_url: null };
  const title = parsed?.title || parsed?.h1 || host || 'Captured link';
  const businessName = parsed?.jsonLd?.name || parsed?.h1 || parsed?.siteName || title;
  const snippet = parsed?.description || (parsed?.text ? parsed.text.slice(0, 500) : '') || canonicalUrl;

  const scored = scoreIntent({
    text: `${title}\n${snippet}`,
    contact_hints: hints,
    signal_date: signal_date || now.toISOString(),
    source_type,
    now,
  });

  let websiteStatus = hints.website_url ? 'exists' : 'unknown';
  if (checkWebsite && hints.website_url) {
    try {
      const probe = await safeFetch(hints.website_url, { fetchImpl, lookup, timeoutMs: Math.min(timeoutMs, 6000), maxBytes: 64 * 1024 });
      websiteStatus = probe.ok ? 'exists' : 'broken';
    } catch {
      websiteStatus = 'broken';
    }
  }

  return normalizeCandidate({
    source_type,
    source_name: source_name || `Captured from ${host}`,
    source_url: canonicalUrl,
    title,
    business_name: businessName,
    snippet,
    address: parsed?.jsonLd?.address || null,
    contact_hints: hints,
    website_url: hints.website_url,
    website_status: websiteStatus,
    signal_date: signal_date || now.toISOString(),
    signal_strength: scored.signal_strength,
    intent_score: scored.intent_score,
    why_matched: scored.why_matched,
    source_meta: {
      fetched,
      warnings,
      site_name: parsed?.siteName || null,
      canonical_url: parsed?.canonical || null,
    },
  }, { now });
}

/**
 * Convenience entry point for the /api/capture endpoint: either a URL or raw
 * text (optionally with a source link).
 */
export async function quickCapture(input = {}, opts = {}) {
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const explicitSource = typeof input.source_url === 'string' && input.source_url.trim() ? input.source_url.trim() : null;
  if (text) {
    return parseRawText(text, { ...opts, source_url: explicitSource || url || null, source_name: input.source_name || opts.source_name });
  }
  if (url) {
    return captureFromUrl(url, { ...opts, source_name: input.source_name || opts.source_name });
  }
  throw new UrlSafetyError('EMPTY_CAPTURE', 'Paste a URL or some text to capture.');
}
