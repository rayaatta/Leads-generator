// Minimal, dependency-free HTML metadata parser for public pages.
// Extracts title, meta description, contact links (tel:, mailto:, wa.me),
// external website links and basic JSON-LD LocalBusiness fields.

const ENTITY_MAP = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
};

export function decodeEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z]+);/gi, (m, name) => ENTITY_MAP[name.toLowerCase()] ?? m);
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  for (const m of String(tag).matchAll(re)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function resolveUrl(href, baseUrl) {
  const value = String(href || '').trim();
  if (!value || value.startsWith('#') || /^javascript:/i.test(value) || /^data:/i.test(value)) return null;
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return null;
  }
}

function collectJsonLd(html) {
  const records = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of String(html || '').matchAll(re)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item && Array.isArray(item['@graph'])) records.push(...item['@graph']);
        else if (item) records.push(item);
      }
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }
  return records;
}

/**
 * @returns {{
 *   title:string, description:string, h1:string, canonical:string|null,
 *   siteName:string, links:string[], telLinks:string[], mailtoLinks:string[],
 *   whatsappLinks:string[], websiteLinks:string[], text:string,
 *   jsonLd:{name:string,telephone:string,email:string,address:string,website:string}|null
 * }}
 */
export function parseHtmlDocument(html, pageUrl = '') {
  const source = String(html || '');
  const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripTags(titleMatch?.[1] || '');

  const meta = {};
  for (const tagMatch of source.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttrs(tagMatch[0]);
    const key = (attrs.name || attrs.property || '').toLowerCase();
    if (key && attrs.content !== undefined) meta[key] = attrs.content;
  }

  let canonical = null;
  for (const tagMatch of source.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttrs(tagMatch[0]);
    if ((attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical') && attrs.href) {
      canonical = resolveUrl(attrs.href, pageUrl) || attrs.href;
    }
  }

  const h1Match = source.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const h1 = stripTags(h1Match?.[1] || '');

  const links = [];
  const telLinks = [];
  const mailtoLinks = [];
  const whatsappLinks = [];
  const websiteLinks = [];

  for (const anchorMatch of source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = parseAttrs(anchorMatch[1]);
    const href = String(attrs.href || '').trim();
    if (!href) continue;
    links.push(href);
    if (/^tel:/i.test(href)) {
      const value = decodeURIComponent(href.slice(4)).trim();
      if (value) telLinks.push(value);
    } else if (/^mailto:/i.test(href)) {
      const value = decodeURIComponent(href.slice(7).split('?')[0]).trim();
      if (value) mailtoLinks.push(value);
    } else if (/(?:wa\.me|whatsapp\.com)/i.test(href)) {
      const resolved = resolveUrl(href, pageUrl);
      if (resolved) whatsappLinks.push(resolved);
    } else if (/^https?:\/\//i.test(href) || href.startsWith('/')) {
      const resolved = resolveUrl(href, pageUrl);
      if (resolved) websiteLinks.push(resolved);
    }
  }

  const jsonLd = collectJsonLd(source).reduce((acc, item) => {
    if (!item || typeof item !== 'object') return acc;
    const type = Array.isArray(item['@type']) ? item['@type'].join(' ') : String(item['@type'] || '');
    if (!/business|organization|store|restaurant|hotel|school|clinic|localbusiness|professionalservice/i.test(type) && acc.name) {
      return acc;
    }
    if (!acc.name && item.name) acc.name = String(item.name);
    if (!acc.telephone && item.telephone) acc.telephone = String(item.telephone);
    if (!acc.email && item.email) acc.email = String(item.email).replace(/^mailto:/i, '');
    if (!acc.website && (item.url || item.sameAs)) {
      const candidate = Array.isArray(item.url) ? item.url[0] : item.url;
      if (typeof candidate === 'string') acc.website = candidate;
    }
    if (!acc.address && item.address) {
      if (typeof item.address === 'string') acc.address = item.address;
      else if (typeof item.address === 'object') {
        acc.address = [item.address.streetAddress, item.address.addressLocality, item.address.addressCountry]
          .filter(Boolean).join(', ');
      }
    }
    return acc;
  }, { name: '', telephone: '', email: '', address: '', website: '' });

  const bodyWithoutScripts = source
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const text = stripTags(bodyWithoutScripts).slice(0, 20000);

  return {
    title,
    description: meta['description'] || meta['og:description'] || meta['twitter:description'] || '',
    h1,
    canonical,
    siteName: meta['og:site_name'] || '',
    links,
    telLinks,
    mailtoLinks,
    whatsappLinks,
    websiteLinks,
    text,
    jsonLd: Object.values(jsonLd).some(Boolean) ? jsonLd : null,
  };
}
