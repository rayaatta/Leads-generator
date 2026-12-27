// Licensing / association list sources:
//  - Uganda Tourism Board licensed accommodation
//  - Uganda Hotel Owners Association members
//  - MoES private schools PDF
//  - UGAPRIVI member institutions
// All public, login-free. Every sub-source fails gracefully and reports errors.

import { normalizeCandidate } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { decodeEntities } from './html-parse.js';
import { extractPdfTextTokens } from './pdf-text.js';
import { safeFetch } from './urlSafety.js';
import { isExcludedBusiness } from './lead-score.js';

export const UTB_URL = 'https://qasystem.utb.go.ug/display-licenced/accommodation';
export const UHOA_URL = 'https://www.ugandahotels.org/members';
export const MOES_PDF_URL = 'https://www.education.go.ug/wp-content/uploads/2026/06/private-Schools-as-of-may-2026.for-upload_compressed-1.pdf';
export const UGAPRIVI_URL = 'https://www.ugaprivi.org/ugaprivii';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};
const TARGET_AREA_RE = /\b(kampala|entebbe|jinja|wakiso|ntinda|muyenga|bugolobi|kololo|nakasero|kabalagala|kansanga|makindye|nansana|kira|mukono|kajjansi|bweyogerere)\b/i;

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseRows(html) {
  const rows = [];
  for (const tr of String(html || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [];
    for (const td of tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)) {
      cells.push({ html: td[1], text: stripTags(td[1]) });
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function isPlaceholderWebsite(url) {
  const raw = String(url || '').trim();
  if (!raw) return true;
  if (!/^https?:\/\//i.test(raw)) return true;
  try {
    const u = new URL(raw);
    if (!u.hostname || !u.hostname.includes('.')) return true;
    if (u.hostname.includes('@')) return true;
  } catch { return true; }
  return false;
}

function makeCandidate({
  source_type = 'licensing_lists',
  source_name,
  source_url,
  name,
  category,
  area,
  address,
  phones = [],
  emails = [],
  website = null,
  license_status = null,
  snippet = '',
  extra = {},
  now = new Date(),
}) {
  const websiteUrl = isPlaceholderWebsite(website) ? null : website;
  const hints = extractContactHints(snippet, { baseUrl: source_url || null });
  const mergedHints = {
    phones: [...new Set([...(hints.phones || []), ...phones.filter(Boolean)])],
    emails: [...new Set([...(hints.emails || []), ...emails.filter(Boolean).map((e) => String(e).toLowerCase())])],
    whatsapp_links: hints.whatsapp || [],
    urls: hints.urls || [],
  };
  return normalizeCandidate({
    source_type,
    source_name,
    source_url,
    title: name,
    business_name: name,
    snippet: snippet || [category, area, address].filter(Boolean).join(' · '),
    category,
    area,
    address: address || area || null,
    contact_hints: mergedHints,
    website_url: websiteUrl,
    website_status: websiteUrl ? 'exists' : 'missing',
    website_gap_status: websiteUrl ? 'active' : 'none',
    license_status,
    signal_date: now.toISOString(),
    signal_strength: websiteUrl ? undefined : 'directory_gap',
    source_meta: { ...extra, placeholder_website: Boolean(website && !websiteUrl) },
  }, { now });
}

export function parseUtbHtml(html, { now = new Date(), pageUrl = UTB_URL } = {}) {
  const out = [];
  for (const row of parseRows(html)) {
    if (row.length < 3) continue;
    const nameCell = row[0];
    const name = nameCell.text;
    if (!name || /^name$/i.test(name)) continue;
    const hrefMatch = nameCell.html.match(/href=['"]([^'"]+)['"]/i);
    const website = hrefMatch ? hrefMatch[1].trim() : null;
    const email = row[1]?.text || '';
    const licence = row[2]?.text || '';
    const haystack = `${name} ${website || ''} ${email}`;
    if (!TARGET_AREA_RE.test(haystack)) continue;
    if (isExcludedBusiness(name, 'Hotel').excluded) continue;
    const areaMatch = haystack.match(TARGET_AREA_RE);
    const area = areaMatch ? areaMatch[1].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Kampala';
    out.push(makeCandidate({
      source_name: 'Uganda Tourism Board licensed accommodation',
      source_url: pageUrl,
      name,
      category: 'Hotel / accommodation',
      area,
      address: area,
      emails: [email],
      website,
      license_status: licence ? `UTB licence ${licence}` : 'UTB licensed',
      snippet: `${name} · UTB licensed accommodation · ${area}`,
      extra: { sub_source: 'utb', licence_number: licence || null },
      now,
    }));
  }
  return out;
}

export function parseUhoaHtml(html, { now = new Date() } = {}) {
  const out = [];
  const seen = new Set();
  for (const row of parseRows(html)) {
    if (row.length < 3) continue;
    const name = row[0].text;
    if (!name || /^member hotel$/i.test(name)) continue;
    const phone = row[1].text;
    const third = row[2].text;
    const thirdHtml = row[2].html || '';
    const emailMatch = third.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    const websiteMatch = thirdHtml.match(/href=["'](https?:\/\/[^"']+)["']/i) || row[0].html.match(/href=["'](https?:\/\/[^"']+)["']/i);
    const website = websiteMatch ? websiteMatch[1] : null;
    const email = emailMatch ? emailMatch[0] : (third.includes('@') ? third : '');
    const haystack = `${name} ${third} ${website || ''}`;
    if (!TARGET_AREA_RE.test(haystack)) continue;
    if (isExcludedBusiness(name, 'Hotel').excluded) continue;
    const cleanName = name.replace(/^Website\s*[–-]\s*/i, '').replace(/^🌐\s*/i, '').trim();
    if (!cleanName || seen.has(cleanName.toLowerCase())) continue;
    seen.add(cleanName.toLowerCase());
    const areaMatch = haystack.match(TARGET_AREA_RE);
    const area = areaMatch ? areaMatch[1].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Kampala';
    out.push(makeCandidate({
      source_name: 'Uganda Hotel Owners Association members',
      source_url: UHOA_URL,
      name: cleanName,
      category: 'Hotel / accommodation',
      area,
      address: third || area,
      phones: phone ? [phone] : [],
      emails: email ? [email] : [],
      website,
      license_status: 'UHOA member',
      snippet: `${cleanName} · UHOA member · ${third || area}`,
      extra: { sub_source: 'uhoa' },
      now,
    }));
  }
  return out;
}

const DATE_RE = /^(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{4}-\d{2}-\d{2})$/;
const CODE_RE = /^(PSS|PPS|PSE|ME|PS|PE|E\/|N\/)[A-Z0-9\/-]*$/i;

export function parseMoesTokens(tokens, { now = new Date(), maxCandidates = 80 } = {}) {
  const out = [];
  const arr = Array.isArray(tokens) ? tokens : [];
  let i = 0;
  while (i < arr.length && out.length < maxCandidates) {
    const no = String(arr[i] || '').trim();
    const district = String(arr[i + 1] || '').trim();
    if (!/^\d+$/.test(no) || !/^[A-Za-z][A-Za-z .'-]{2,}$/.test(district)) { i += 1; continue; }
    let j = i + 2;
    const parts = [];
    while (j < arr.length) {
      const t = String(arr[j] || '').trim();
      if (/^\d+$/.test(t) && /^[A-Za-z][A-Za-z .'-]{2,}$/.test(String(arr[j + 1] || '').trim())) break;
      parts.push(t);
      j += 1;
    }
    i = j;
    if (!/^(kampala|wakiso|jinja)\b/i.test(district)) continue;
    const codes = [];
    const dates = [];
    const nameParts = [];
    for (const part of parts) {
      if (!part) continue;
      if (DATE_RE.test(part)) dates.push(part);
      else if (CODE_RE.test(part)) codes.push(part);
      else if (!/^[\/.-]+$/.test(part)) nameParts.push(part);
    }
    const name = nameParts.join(' ').replace(/\s+/g, ' ').trim();
    if (name.length < 3) continue;
    if (isExcludedBusiness(name, 'School').excluded) continue;
    const regNo = codes.find((c) => /^(PSS|PPS|PSE|PS|PE)/i.test(c)) || codes[0] || null;
    const licenseNo = codes.find((c) => /^ME/i.test(c)) || codes[1] || null;
    const expiry = dates[dates.length - 1] || dates[0] || null;
    out.push(makeCandidate({
      source_name: 'MoES registered private schools',
      source_url: MOES_PDF_URL,
      name,
      category: /secondary/i.test(name) ? 'Secondary school' : /primary/i.test(name) ? 'Primary school' : /nursery|kindergarten/i.test(name) ? 'Nursery school' : 'School',
      area: district.replace(/\b\w/g, (c) => c.toUpperCase()),
      address: district,
      license_status: [regNo, licenseNo, expiry ? `expires ${expiry}` : null].filter(Boolean).join(' / ') || 'MoES registered',
      snippet: `${name} · ${district} private school`,
      extra: { sub_source: 'moes', registration_number: regNo, license_number: licenseNo, expiry },
      now,
    }));
  }
  return out;
}

export function parseUgapriviHtml(html, { now = new Date(), maxCandidates = 60 } = {}) {
  const out = [];
  const seen = new Set();
  for (const row of parseRows(html)) {
    if (row.length < 6) continue;
    const name = row[0].text;
    if (!name || /^name of institution$/i.test(name)) continue;
    const region = row[1].text;
    const district = row[2].text;
    const contact1 = row[3].text;
    const contact2 = row[4].text;
    const regNo = row[5].text;
    if (!/^(kampala|wakiso|jinja)\b/i.test(district)) continue;
    if (isExcludedBusiness(name, 'Vocational institute').excluded) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const contacts = [contact1, contact2].filter(Boolean).join(', ');
    out.push(makeCandidate({
      source_name: 'UGAPRIVI member institutions',
      source_url: UGAPRIVI_URL,
      name,
      category: 'Vocational institute',
      area: district.replace(/\b\w/g, (c) => c.toUpperCase()),
      address: [district, region].filter(Boolean).join(', '),
      license_status: regNo ? `UGAPRIVI ${regNo}` : 'UGAPRIVI member',
      snippet: `${name} · ${district} vocational institution · ${region} · contacts: ${contacts}`,
      extra: { sub_source: 'ugaprivi', region, contacts, registration_number: regNo },
      now,
    }));
    if (out.length >= maxCandidates) break;
  }
  return out;
}

export async function collectLicensingCandidates({
  maxCandidates = 25,
  maxUtbPages = 3,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 12000,
  now = new Date(),
} = {}) {
  const errors = [];
  const all = [];

  // 1. UTB licensed accommodation
  try {
    for (let page = 1; page <= Math.max(1, Math.min(10, Number(maxUtbPages) || 3)); page += 1) {
      const url = `${UTB_URL}?page_num=${page}`;
      const res = await safeFetch(url, { fetchImpl, lookup, timeoutMs, maxBytes: 600 * 1024, headers: BROWSER_HEADERS });
      if (!res.ok) { errors.push(`UTB page ${page}: HTTP ${res.status}`); break; }
      const parsed = parseUtbHtml(res.body, { now, pageUrl: url });
      all.push(...parsed);
      if (all.length >= maxCandidates * 2) break;
    }
  } catch (err) {
    errors.push(`UTB fetch failed: ${err.message}`);
  }

  // 2. Uganda Hotel Owners Association
  try {
    const res = await safeFetch(UHOA_URL, { fetchImpl, lookup, timeoutMs, maxBytes: 900 * 1024, headers: BROWSER_HEADERS });
    if (!res.ok) errors.push(`UHOA: HTTP ${res.status}`);
    else all.push(...parseUhoaHtml(res.body, { now }));
  } catch (err) {
    errors.push(`UHOA fetch failed: ${err.message}`);
  }

  // 3. MoES private schools PDF
  try {
    const res = await safeFetch(MOES_PDF_URL, {
      fetchImpl,
      lookup,
      timeoutMs: Math.max(timeoutMs, 20000),
      maxBytes: 4 * 1024 * 1024,
      headers: { ...BROWSER_HEADERS, Accept: 'application/pdf,*/*;q=0.1' },
    });
    if (!res.ok) errors.push(`MoES PDF: HTTP ${res.status}`);
    else {
      const tokens = extractPdfTextTokens(Buffer.from(res.body, 'latin1'));
      all.push(...parseMoesTokens(tokens, { now, maxCandidates: 40 }));
    }
  } catch (err) {
    errors.push(`MoES PDF fetch failed: ${err.message}`);
  }

  // 4. UGAPRIVI institutions
  try {
    const res = await safeFetch(UGAPRIVI_URL, { fetchImpl, lookup, timeoutMs, maxBytes: 1200 * 1024, headers: BROWSER_HEADERS });
    if (!res.ok) errors.push(`UGAPRIVI: HTTP ${res.status}`);
    else all.push(...parseUgapriviHtml(res.body, { now, maxCandidates: 30 }));
  } catch (err) {
    errors.push(`UGAPRIVI fetch failed: ${err.message}`);
  }

  // Dedupe by name and phone.
  const seen = new Set();
  const unique = [];
  for (const c of all) {
    const key = String(c.business_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }
  unique.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  return { candidates: unique.slice(0, maxCandidates), errors };
}
