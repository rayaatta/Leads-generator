import { ApiError } from '../../utils/http.js';
import { throwDbError } from '../../database/db-errors.js';
import { computeIntentScore } from './intent-service.js';
import { safeFetch, UrlSafetyError } from '../../sources/urlSafety.js';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const PHONE_RE = /(?:\+?256[\s.-]*|0)7(?:\d[\s.-]*){8}/g;
const USER_AGENT = 'RayaattaLeadsBot/1.0 (public metadata fetch; contact: local app)';
const MAX_HTML_BYTES = 300_000;
const FETCH_TIMEOUT_MS = 5000;

const SOCIAL_OR_CONTACT_HOSTS = [
  'facebook.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com',
  'wa.me', 'whatsapp.com', 't.me', 'youtube.com', 'tiktok.com',
];

// Fetch a public page through the shared SSRF-safe fetcher (blocks private/
// internal hosts, non-standard ports, credentials, unsafe redirects and gated
// social platforms; enforces a strict timeout and response-size cap).
const BLOCKED_CAPTURE_CODES = new Set([
  'INVALID_URL', 'INVALID_SCHEME', 'BLOCKED_PORT', 'BLOCKED_HOST',
  'BLOCKED_PRIVATE_ADDRESS', 'GATED_PLATFORM',
]);

async function fetchPublicHtml(rawUrl, {
  fetchImpl = globalThis.fetch,
  timeoutMs = FETCH_TIMEOUT_MS,
  lookup,
} = {}) {
  let response;
  try {
    response = await safeFetch(rawUrl, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: MAX_HTML_BYTES,
      headers: { 'User-Agent': USER_AGENT },
    });
  } catch (err) {
    if (err instanceof UrlSafetyError && BLOCKED_CAPTURE_CODES.has(err.code)) {
      const message = err.code === 'GATED_PLATFORM'
        ? 'Gated social platforms are not fetched. Paste the post text instead.'
        : err.message;
      throw new ApiError(400, 'VALIDATION_ERROR', message);
    }
    throw err;
  }
  if (!response.ok) throw new Error(`Page returned HTTP ${response.status}.`);
  if (response.contentType && !/text\/html|application\/xhtml|text\/plain/i.test(response.contentType)) {
    throw new Error('Page is not HTML or text.');
  }
  return { html: response.body.slice(0, MAX_HTML_BYTES), finalUrl: response.url };
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function uniqueList(values) {
  return [...new Set(values.filter(Boolean))];
}

export function extractContactHints(text, html = '') {
  const combined = `${text || ''}\n${html || ''}`;
  const emails = uniqueList((combined.match(EMAIL_RE) || []).map((v) => v.toLowerCase()));
  const phones = uniqueList((combined.match(PHONE_RE) || []).map((v) => {
    const digits = v.replace(/\D/g, '');
    if (digits.startsWith('256')) return `+${digits}`;
    if (digits.startsWith('0')) return `+256${digits.slice(1)}`;
    return digits;
  }));

  const rawUrls = uniqueList((combined.match(URL_RE) || []).map((v) => v.replace(/[.,;:]+$/, '')));
  const bareWhatsapp = [...combined.matchAll(/(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|whatsapp:\/\/)[^\s<>"')\]]+/gi)]
    .map((m) => m[0].replace(/[.,;:]+$/, ''))
    .map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`));
  const whatsappLinks = uniqueList([
    ...rawUrls.filter((u) => /wa\.me|api\.whatsapp\.com|whatsapp:\/\//i.test(u)),
    ...bareWhatsapp,
  ]);
  const telLinks = uniqueList([...combined.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => m[1].trim()))
    .map((v) => {
      const digits = v.replace(/\D/g, '');
      if (digits.startsWith('256')) return `+${digits}`;
      if (digits.startsWith('0')) return `+256${digits.slice(1)}`;
      return digits;
    })
    .filter(Boolean);
  for (const phone of telLinks) {
    if (!phones.includes(phone)) phones.push(phone);
  }
  const mailto = uniqueList([...combined.matchAll(/href=["']mailto:([^"'?]+)/gi)].map((m) => m[1].trim().toLowerCase()));
  for (const email of mailto) {
    if (!emails.includes(email)) emails.push(email);
  }

  return {
    emails,
    phones,
    whatsapp_links: whatsappLinks,
    urls: rawUrls,
  };
}

function hostIsSocialOrContact(urlString) {
  try {
    const host = new URL(urlString).hostname.toLowerCase().replace(/^www\./, '');
    return SOCIAL_OR_CONTACT_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function pickWebsiteUrl({ html, baseUrl, hints }) {
  const candidates = [];
  if (html) {
    const canonical = html.match(/<link[^>]+rel=["'][^"']*canonical[^"']*["'][^>]*href=["']([^"']+)["']/i)
      || html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*canonical[^"']*["']/i);
    if (canonical) {
      try { candidates.push(new URL(canonical[1], baseUrl).toString()); } catch { /* ignore */ }
    }
    for (const match of html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>/gi)) {
      const href = match[1];
      if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
      try {
        const abs = new URL(href, baseUrl).toString();
        if (/^https?:\/\//i.test(abs)) candidates.push(abs);
      } catch { /* ignore */ }
    }
  }
  for (const u of hints.urls || []) {
    if (!/wa\.me|api\.whatsapp\.com|whatsapp:\/\//i.test(u)) candidates.push(u);
  }
  for (const candidate of candidates) {
    if (!hostIsSocialOrContact(candidate)) return candidate;
  }
  // A direct captured page URL is the best available website reference.
  if (baseUrl && !hostIsSocialOrContact(baseUrl)) return baseUrl;
  return null;
}

function extractMeta(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    || html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i)
    || html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i);
  return {
    title: titleMatch ? stripTags(titleMatch[1]).slice(0, 300) : '',
    description: descMatch ? decodeEntities(descMatch[1]).trim().slice(0, 1000) : '',
  };
}

function classifySignalStrength({ text, hasWebsite, sourceType }) {
  const strongIntent = /\b(need(?:s|ed)?\s+(?:a\s+)?(?:new\s+)?website|looking\s+for\s+(?:a\s+)?(?:web\s*(?:site)?\s*developer|web\s*designer|website)|want(?:s|ed)?\s+(?:a\s+)?website|build\s+(?:me\s+|us\s+)?(?:a\s+)?website|website\s+redesign|web\s+developer|web\s+designer|online\s+shop|e-?commerce|booking\s+system|landing\s+page)\b/i;
  if (strongIntent.test(text || '')) return 'high_intent';
  if (sourceType === 'uganda_directory' && !hasWebsite) return 'directory_gap';
  if (hasWebsite === false && sourceType === 'uganda_directory') return 'directory_gap';
  return 'medium_intent';
}

function titleFromUrl(urlString) {
  try {
    const url = new URL(urlString);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return 'Captured lead';
  }
}

/**
 * Create a lead_signal from either a pasted URL (public metadata fetch) or
 * pasted raw text (social post / WhatsApp message / listing excerpt).
 */
export async function captureSignal(supabase, ownerId, input, options = {}) {
  let title = input.title || '';
  let snippet = input.snippet || '';
  let html = '';
  let finalUrl = input.url || null;
  let fetched = false;
  let fetchError = null;
  let sourceName = input.source_name || '';

  if (input.url) {
    try {
      const result = await fetchPublicHtml(input.url, options);
      html = result.html;
      finalUrl = result.finalUrl;
      fetched = true;
      const meta = extractMeta(html);
      if (!title) title = meta.title;
      if (!snippet) snippet = meta.description || stripTags(html).slice(0, 500);
      if (!sourceName) sourceName = titleFromUrl(finalUrl);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      fetchError = err?.message || 'Could not fetch the page.';
      if (!title) title = titleFromUrl(input.url);
      if (!sourceName) sourceName = titleFromUrl(input.url);
    }
  }

  const text = input.text || '';
  if (!title && text) {
    const firstLine = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
    title = firstLine.slice(0, 160);
  }
  if (!title) title = 'Captured lead';
  if (!snippet) snippet = text.slice(0, 1000);

  const hints = extractContactHints(`${text}\n${snippet}`, html);
  const websiteUrl = pickWebsiteUrl({ html, baseUrl: input.url ? finalUrl : null, hints });
  hints.website_url = websiteUrl;
  if (!sourceName) sourceName = input.url ? titleFromUrl(finalUrl || input.url) : 'Quick Capture';

  const signalText = `${title}\n${snippet}\n${text}`;
  const signalStrength = classifySignalStrength({
    text: signalText,
    hasWebsite: Boolean(websiteUrl),
    sourceType: input.source_type || 'quick_capture',
  });
  const signalDate = input.signal_date || new Date().toISOString();
  const intent = computeIntentScore({
    text: signalText,
    signal_date: signalDate,
    contact_hints: hints,
    source_type: input.source_type || 'quick_capture',
  });

  const row = {
    owner_id: ownerId,
    lead_id: null,
    source_type: input.source_type || 'quick_capture',
    source_name: sourceName,
    source_url: input.source_url || finalUrl || null,
    title,
    snippet: snippet || null,
    contact_hints: hints,
    website_url: websiteUrl,
    signal_date: signalDate,
    signal_strength: signalStrength,
    status: 'new',
    dismiss_reason: null,
  };

  const { data: signal, error } = await supabase
    .from('lead_signals')
    .insert(row)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save captured signal.');

  return {
    signal,
    candidate: {
      title: signal.title,
      snippet: signal.snippet,
      source_type: signal.source_type,
      source_name: signal.source_name,
      source_url: signal.source_url,
      website_url: signal.website_url,
      contact_hints: signal.contact_hints,
      signal_strength: signal.signal_strength,
      signal_date: signal.signal_date,
      intent_score: intent.score,
      intent_label: intent.label,
      intent_reasons: intent.reasons,
    },
    fetch: { fetched, fetch_error: fetchError, final_url: finalUrl },
  };
}
