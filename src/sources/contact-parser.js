// Contact-hint extraction shared by Quick-Capture, the Directory importer and
// RSS/web-search adapters. Pure functions — no network access.

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /https?:\/\/[^\s<>"'`)\]}]+/gi;
const BARE_WWW_RE = /\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\/[^\s<>"'`)\]}]*)?/gi;
const BARE_SOCIAL_RE = /\b(?:facebook\.com|fb\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com)\/[^\s<>"'`)\]}]*/gi;
// Uganda formats: +256 7xx xxx xxx / 2567... / 07xx xxx xxx / landlines 04x/03x.
const UG_PHONE_RE = /(?<![\d])(?:(?:\+|00)256[\s.-]?(?:\d[\s.-]?){8}\d|256[\s.-]?(?:\d[\s.-]?){8}\d|0[1-9](?:[\s.-]?\d){8})(?![\d])/g;
const WA_LINK_RE = /https?:\/\/(?:wa\.me|(?:api|web)\.whatsapp\.com\/send\/?\?phone=)[^\s<>"'`)\]}]*/gi;

const SOCIAL_HOSTS = [
  'facebook.com', 'fb.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com',
  'tiktok.com', 'youtube.com', 'youtu.be', 'threads.net', 'pinterest.com', 'snapchat.com',
];

export function normalizeUgandaPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = `256${digits.slice(1)}`;
  else if (digits.length === 9 && /^[347]/.test(digits)) digits = `256${digits}`;
  if (digits.startsWith('256') && digits.length === 12) return `+${digits}`;
  if (digits.length >= 9 && digits.length <= 15) return `+${digits}`;
  return '';
}

function trimUrlPunctuation(value) {
  return String(value || '').replace(/[.,;:!?]+$/g, '');
}

function hostnameOf(value) {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isSocialUrl(value) {
  const host = hostnameOf(value);
  return Boolean(host) && SOCIAL_HOSTS.some((s) => host === s || host.endsWith(`.${s}`));
}

export function extractEmails(text) {
  const found = new Set();
  for (const match of String(text || '').matchAll(EMAIL_RE)) {
    const email = match[0].toLowerCase().replace(/\.$/, '');
    if (email.length <= 254) found.add(email);
  }
  return [...found].slice(0, 20);
}

export function extractPhones(text) {
  const found = new Set();
  for (const match of String(text || '').matchAll(UG_PHONE_RE)) {
    const normalized = normalizeUgandaPhone(match[0]);
    if (normalized) found.add(normalized);
  }
  return [...found].slice(0, 20);
}

export function extractUrls(text) {
  const found = new Set();
  const source = String(text || '');
  for (const match of source.matchAll(URL_RE)) {
    found.add(trimUrlPunctuation(match[0]));
  }
  for (const match of source.matchAll(BARE_WWW_RE)) {
    found.add(`https://${trimUrlPunctuation(match[0])}`);
  }
  for (const match of source.matchAll(BARE_SOCIAL_RE)) {
    found.add(`https://${trimUrlPunctuation(match[0])}`);
  }
  return [...found].slice(0, 50);
}

export function extractWhatsappLinks(text) {
  const source = String(text || '');
  const links = new Set();
  for (const match of source.matchAll(WA_LINK_RE)) {
    links.add(trimUrlPunctuation(match[0]));
  }
  const explicit = [...links];
  if (explicit.length > 0) return explicit.slice(0, 10);
  // If the text mentions WhatsApp next to a phone number, build a click link.
  if (/whatsapp/i.test(source)) {
    return extractPhones(source).slice(0, 5).map((p) => `https://wa.me/${p.replace(/\D/g, '')}`);
  }
  return [];
}

/**
 * Extract normalized contact hints from arbitrary text or HTML.
 * @returns {{phones:string[],emails:string[],whatsapp:string[],urls:string[],social_urls:string[],website_url:string|null}}
 */
export function extractContactHints(text, {
  baseUrl = null,
  excludeHosts = [],
  websiteCandidates = [],
} = {}) {
  const source = String(text || '');
  const phones = extractPhones(source);
  const emails = extractEmails(source);
  const whatsapp = extractWhatsappLinks(source);
  const rawUrls = extractUrls(source);

  // Add absolute URLs built from hrefs the caller already resolved.
  const allUrls = new Set(rawUrls);
  for (const candidate of websiteCandidates) {
    if (typeof candidate === 'string' && candidate) allUrls.add(candidate);
  }
  let sourceHost = '';
  if (baseUrl) {
    try { sourceHost = new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* ignore */ }
  }
  const excluded = new Set([sourceHost, ...excludeHosts].filter(Boolean).map((h) => h.toLowerCase().replace(/^www\./, '')));
  const urls = [...allUrls].slice(0, 50);
  const socialUrls = urls.filter(isSocialUrl);
  const website = urls.find((u) => {
    if (isSocialUrl(u)) return false;
    if (/wa\.me|whatsapp\.com/i.test(u)) return false;
    const host = hostnameOf(u);
    if (!host) return false;
    if (excluded.has(host)) return false;
    return true;
  }) || null;

  return {
    phones,
    emails,
    whatsapp,
    urls,
    social_urls: socialUrls,
    website_url: website,
  };
}
