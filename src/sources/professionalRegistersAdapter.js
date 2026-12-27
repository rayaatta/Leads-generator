// Professional registers:
//  - Uganda Law Society approved law firms PDF
//  - ICPAU licensed accounting firms (list + optional detail pages)
//  - Engineers Registration Board (ERB) register PDF
// Public, login-free. Big firms with existing websites are excluded so the
// list targets smaller practices; names can optionally be matched on Google Maps.

import { normalizeCandidate, candidateIdentities } from './candidate.js';
import { extractContactHints } from './contact-parser.js';
import { decodeEntities } from './html-parse.js';
import { extractPdfTextTokens } from './pdf-text.js';
import { safeFetch } from './urlSafety.js';
import { fetchGoogleMapsQuery } from './googleMapsAdapter.js';
import { isExcludedBusiness } from './lead-score.js';

export const ULS_PDF_URL = 'https://uls.or.ug/wp-content/uploads/2024/11/LIST-OF-APPROVED-LAW-FIRMS.pdf';
export const ICPAU_FIRMS_URL = 'https://icpauportal.com/external_portal/firms?per_page=150';
export const ERB_PDF_URL = 'https://www.erb.go.ug/wp-content/uploads/2026/03/ERB-REGISTER-as-at-16TH-MARCH-2026.pdf';

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

const BIG_LAW_FIRMS = [
  'kampala associated advocates', 'mmaks', 'mukasa and mmaks', 'bowmans', 'af mpanga',
  'katende ssempebwa', 'sebalu and lule', 'sebalu lule', 'ligomarc', 'tumusiime kabega',
  'arcadia advocates', 'simons associates', 'j b katende', 'nangwala reid', 'byamugisha',
  'mwebesa', 'kaggwa', 'kusaasira', 'sabano', 'bamwine', 'orima', 'crane associated advocates',
];
const BIG_ACCOUNTING_FIRMS = [
  'kpmg', 'pwc', 'pricewaterhouse', 'ernst and young', 'deloitte', 'grant thornton', 'bdo',
  'baker tilly', 'pkf', 'mazars', 'crowe', 'rsm', 'kreston', 'uhy', 'nexia', 'moore',
  'grant thornton uganda', 'ssebalu', 'price waterhouse',
];

const TARGET_AREA_RE = /\b(kampala|wakiso|jinja)\b/i;
const ADDRESS_RE = /\b(plot|floor|suite|building|house|road|street|avenue|chambers|plaza|mall|tower|complex|opp|p\.?o|box|room|wing|crescent|lane|close|drive|rd|st|floor|arcade|centre|center)\b/i;
const LEGAL_SUFFIX_RE = /\b(advocates?|solicitors?|associates?|co\.?|company|partners?|legal|consultants?|chambers)\b/i;
const DISTRICTS = new Set([
  'KAMPALA', 'WAKISO', 'JINJA', 'MUKONO', 'ENTEBBE', 'MBARARA', 'GULU', 'ARUA', 'LIRA',
  'MBALE', 'MASINDI', 'HOIMA', 'FORT PORTAL', 'KABALE', 'SOROTI', 'MOROTO', 'KITGUM',
  'KASESE', 'MITYANA', 'MUBENDE', 'LUWERO', 'TORORO', 'BUSIA', 'IGANGA', 'KAMULI',
  'NAKASONGOLA', 'KAYUNGA', 'BUIKWE', 'MPIGI', 'BUTAMBALA', 'GOMBA', 'KYANKWANZI',
  'KIBOGA', 'KYENJOJO', 'KABAROLE', 'BUNDIBUGYO', 'NTOROKO', 'KIRUHURA', 'LYANTONDE',
]);

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function normalizeFirmName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function isBigFirm(name, list) {
  const n = normalizeFirmName(name);
  return list.some((big) => n === big || n.includes(big));
}

function makeRegisterCandidate({
  source_name,
  source_url,
  name,
  category,
  area,
  address,
  license_status,
  snippet,
  phones = [],
  emails = [],
  website = null,
  extra = {},
  now = new Date(),
}) {
  const hints = extractContactHints(`${snippet}\n${address}`, { baseUrl: source_url || null });
  const mergedHints = {
    phones: [...new Set([...(hints.phones || []), ...phones.filter(Boolean)])],
    emails: [...new Set([...(hints.emails || []), ...emails.filter(Boolean).map((e) => String(e).toLowerCase())])],
    whatsapp_links: hints.whatsapp || [],
    urls: hints.urls || [],
  };
  return normalizeCandidate({
    source_type: 'professional_registers',
    source_name,
    source_url,
    title: name,
    business_name: name,
    snippet,
    category,
    area,
    address: address || area || null,
    contact_hints: mergedHints,
    website_url: website,
    website_status: website ? 'exists' : 'missing',
    website_gap_status: website ? 'active' : 'none',
    license_status,
    signal_date: now.toISOString(),
    signal_strength: website ? undefined : 'directory_gap',
    source_meta: { ...extra },
  }, { now });
}

// ---------------------------------------------------------------------------
// ULS approved law firms PDF
// ---------------------------------------------------------------------------
export function parseUlsTokens(tokens, { now = new Date(), maxCandidates = 60 } = {}) {
  const arr = Array.isArray(tokens) ? tokens : [];
  const records = [];
  let current = null;
  for (const raw of arr) {
    const token = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!token) continue;
    if (/^\d+\.$/.test(token)) {
      if (current) records.push(current);
      current = { tokens: [] };
      continue;
    }
    if (current) current.tokens.push(token);
  }
  if (current) records.push(current);

  const out = [];
  for (const rec of records) {
    if (out.length >= maxCandidates) break;
    const toks = rec.tokens.filter((t) => t && !/^(th|st|nd|rd)$/i.test(t) && !/^[\/.-]+$/.test(t));
    if (toks.length < 2) continue;
    // District is usually the last all-caps district token.
    let districtIdx = -1;
    for (let i = toks.length - 1; i >= 0; i -= 1) {
      const up = toks[i].toUpperCase().trim();
      if (DISTRICTS.has(up)) { districtIdx = i; break; }
    }
    if (districtIdx < 0) continue;
    const district = toks[districtIdx].toUpperCase().trim();
    if (!TARGET_AREA_RE.test(district)) continue;
    const before = toks.slice(0, districtIdx);
    // Split firm name from address: address starts at first address-looking token
    // after the name has a legal suffix (or after at least two tokens).
    let split = before.length;
    let nameParts = [];
    for (let i = 0; i < before.length; i += 1) {
      const t = before[i];
      const joined = [...nameParts, t].join(' ');
      const looksAddress = ADDRESS_RE.test(t) || /\d/.test(t);
      if (looksAddress && i > 0 && (LEGAL_SUFFIX_RE.test(nameParts.join(' ')) || nameParts.length >= 3)) {
        split = i;
        break;
      }
      nameParts.push(t);
      if (LEGAL_SUFFIX_RE.test(joined) && i + 1 < before.length) {
        const next = before[i + 1];
        if (ADDRESS_RE.test(next) || /\d/.test(next)) { split = i + 1; break; }
      }
    }
    const name = nameParts.join(' ').replace(/\s+/g, ' ').trim();
    if (name.length < 3) continue;
    if (isBigFirm(name, BIG_LAW_FIRMS)) continue;
    if (isExcludedBusiness(name, 'Law firm').excluded) continue;
    const address = before.slice(split).join(' ').replace(/\s+/g, ' ').trim();
    out.push(makeRegisterCandidate({
      source_name: 'Uganda Law Society approved law firms',
      source_url: ULS_PDF_URL,
      name,
      category: 'Law firm',
      area: district.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
      address: address || district,
      license_status: 'ULS approved law firm (2024 list)',
      snippet: `${name} · ${address || district} · ULS approved`,
      extra: { sub_source: 'uls', district },
      now,
    }));
  }
  return out;
}

// ---------------------------------------------------------------------------
// ICPAU licensed firms
// ---------------------------------------------------------------------------
export function parseIcpauListHtml(html, { now = new Date(), activeOn = now } = {}) {
  const out = [];
  for (const tr of String(html || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 6) continue;
    const name = stripTags(cells[0]);
    const firmId = stripTags(cells[1]);
    const registrationDate = stripTags(cells[2]);
    const licenseNo = stripTags(cells[3]);
    const licenseStart = stripTags(cells[4]);
    const licenseEnd = stripTags(cells[5]);
    const detailUrl = (cells[6]?.match(/href="([^"]+)"/i) || [])[1] || null;
    if (!name || /^firm name$/i.test(name)) continue;
    const end = licenseEnd ? new Date(licenseEnd) : null;
    const active = !end || Number.isNaN(end.getTime()) || end.getTime() >= activeOn.getTime();
    if (!active) continue;
    if (isBigFirm(name, BIG_ACCOUNTING_FIRMS)) continue;
    if (isExcludedBusiness(name, 'Accounting firm').excluded) continue;
    out.push({ name, firm_id: firmId, registration_date: registrationDate, license_no: licenseNo, license_start: licenseStart, license_end: licenseEnd, detail_url: detailUrl });
  }
  return out;
}

function decodeObfuscatedEmails(html) {
  const emails = [];
  const scriptRe = /EMAIL:[\s\S]{0,4000}?<\/script>/gi;
  for (const match of String(html || '').matchAll(scriptRe)) {
    const block = match[0];
    const assignments = [...block.matchAll(/l\[(\d+)\]\s*=\s*'([^']*)'/g)];
    if (assignments.length === 0) continue;
    const map = new Map();
    for (const a of assignments) map.set(Number(a[1]), a[2]);
    const max = Math.max(...map.keys());
    let email = '';
    for (let i = max; i >= 0; i -= 1) {
      const v = map.get(i) || '';
      if (v.startsWith('|')) email += String.fromCharCode(Number(v.slice(1)));
      else email += v;
    }
    const found = email.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (found) emails.push(found[0]);
  }
  return [...new Set(emails)];
}

export function parseIcpauDetailHtml(html) {
  const text = stripTags(html);
  const city = (text.match(/CITY:\s*([A-Za-z]+)/i) || [])[1]?.trim() || null;
  const box = (text.match(/BOX:\s*([0-9A-Za-z]+)/i) || [])[1]?.trim() || null;
  const physical = (text.match(/PHYSICAL ADDRES[S]?:\s*([\s\S]{0,160}?)(?:BOX:|CITY:|COUNTRY:|EMAIL:|PHONE:)/i) || [])[1]?.trim() || null;
  const phones = [...text.matchAll(/PHONE:\s*([+0-9()\-\s]{7,20})/gi)].map((m) => m[1].trim());
  const emails = decodeObfuscatedEmails(html);
  const website = (text.match(/WEBSITE:\s*(https?:\/\/[^\s]+)/i) || [])[1] || null;
  return { city, box, physical_address: physical, phones: [...new Set(phones)], emails, website };
}

export function icpauFirmToCandidate(firm, details = null, { now = new Date() } = {}) {
  const area = details?.city ? details.city.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
  const address = [details?.physical_address, details?.box ? `P.O. Box ${details.box}` : null, area].filter(Boolean).join(', ');
  return makeRegisterCandidate({
    source_name: 'ICPAU licensed accounting firms',
    source_url: firm.detail_url || ICPAU_FIRMS_URL,
    name: firm.name,
    category: 'Accounting firm',
    area: area || 'Kampala',
    address: address || area || null,
    phones: details?.phones || [],
    emails: details?.emails || [],
    website: details?.website || null,
    license_status: `ICPAU ${firm.firm_id} / ${firm.license_no} (${firm.license_start}–${firm.license_end})`,
    snippet: `${firm.name} · ICPAU licensed firm ${firm.firm_id}${area ? ` · ${area}` : ''}`,
    extra: { sub_source: 'icpau', firm_id: firm.firm_id, license_no: firm.license_no, license_start: firm.license_start, license_end: firm.license_end },
    now,
  });
}

// ---------------------------------------------------------------------------
// ERB engineers register PDF
// ---------------------------------------------------------------------------
export function parseErbTokens(tokens, { now = new Date(), maxCandidates = 60 } = {}) {
  const arr = Array.isArray(tokens) ? tokens : [];
  const out = [];
  for (let i = 0; i < arr.length - 4 && out.length < maxCandidates; i += 1) {
    const sn = String(arr[i] || '').trim();
    const regNo = String(arr[i + 1] || '').trim();
    if (!/^\d{1,5}$/.test(sn) || !/^\d{1,6}$/.test(regNo)) continue;
    const name = String(arr[i + 2] || '').replace(/\s+/g, ' ').trim();
    const address = String(arr[i + 3] || '').replace(/\s+/g, ' ').trim();
    const discipline = String(arr[i + 4] || '').replace(/\s+/g, ' ').trim();
    if (!name || !/[A-Za-z]/.test(name) || !TARGET_AREA_RE.test(address)) continue;
    if (!/^[A-Za-z][A-Za-z &/.,'-]{2,40}$/.test(discipline)) continue;
    if (isExcludedBusiness(name, 'Engineering consultancy').excluded) continue;
    const areaMatch = address.match(TARGET_AREA_RE);
    const area = areaMatch ? areaMatch[1].replace(/\b\w/g, (c) => c.toUpperCase()) : 'Kampala';
    out.push(makeRegisterCandidate({
      source_name: 'Engineers Registration Board (ERB) register',
      source_url: ERB_PDF_URL,
      name,
      category: 'Engineering consultancy',
      area,
      address,
      license_status: `Registered Engineer No. ${regNo}`,
      snippet: `${name} · Registered Engineer (${discipline}) · ${address}`,
      extra: { sub_source: 'erb', reg_no: regNo, discipline },
      now,
    }));
  }
  return out;
}

function similarity(a, b) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const A = new Set(norm(a).split(' ').filter(Boolean));
  const B = new Set(norm(b).split(' ').filter(Boolean));
  if (A.size === 0 || B.size === 0) return 0;
  let overlap = 0;
  for (const w of A) if (B.has(w)) overlap += 1;
  return overlap / Math.max(A.size, B.size);
}

async function enrichWithMaps(candidate, { fetchImpl, lookup, timeoutMs, now, errors }) {
  const query = `${candidate.business_name} ${candidate.area || 'Kampala'}`.trim();
  try {
    const res = await fetchGoogleMapsQuery(query, { fetchImpl, lookup, timeoutMs, now, maxCandidates: 5, minReviews: 0 });
    if (res.error) { errors.push(`Register enrichment "${query}": ${res.error}`); return candidate; }
    let best = null;
    let bestScore = 0;
    for (const c of res.candidates) {
      const score = similarity(candidate.business_name, c.business_name || c.title);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (!best || bestScore < 0.6) return candidate;
    return normalizeCandidate({
      ...candidate,
      contact_hints: best.contact_hints,
      website_url: best.website_url,
      website_status: best.website_status,
      website_gap_status: best.website_gap_status,
      rating: best.rating,
      review_count: best.review_count,
      has_hours: best.has_hours,
      has_photos: best.has_photos,
      photos_count: best.photos_count,
      address: best.address || candidate.address,
      area: candidate.area,
      source_url: candidate.source_url,
      source_meta: { ...candidate.source_meta, enriched: true, maps_url: best.source_url, maps_match_score: Number(bestScore.toFixed(2)) },
    }, { now });
  } catch (err) {
    errors.push(`Register enrichment "${query}": ${err.message}`);
    return candidate;
  }
}

export async function collectProfessionalRegisterCandidates({
  maxCandidates = 25,
  maxEnrich = 2,
  maxIcpauDetails = 4,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 15000,
  now = new Date(),
} = {}) {
  const errors = [];
  let candidates = [];

  // ULS PDF
  try {
    const res = await safeFetch(ULS_PDF_URL, {
      fetchImpl, lookup, timeoutMs: Math.max(timeoutMs, 20000), maxBytes: 3 * 1024 * 1024,
      headers: { ...BROWSER_HEADERS, Accept: 'application/pdf,*/*;q=0.1' },
    });
    if (!res.ok) errors.push(`ULS PDF: HTTP ${res.status}`);
    else candidates.push(...parseUlsTokens(extractPdfTextTokens(Buffer.from(res.body, 'latin1')), { now, maxCandidates: 40 }));
  } catch (err) { errors.push(`ULS PDF fetch failed: ${err.message}`); }

  // ICPAU
  try {
    const res = await safeFetch(ICPAU_FIRMS_URL, { fetchImpl, lookup, timeoutMs, maxBytes: 900 * 1024, headers: BROWSER_HEADERS });
    if (!res.ok) errors.push(`ICPAU list: HTTP ${res.status}`);
    else {
      const firms = parseIcpauListHtml(res.body, { now });
      let detailsFetched = 0;
      const maxDetails = Math.max(0, Math.min(Number(maxIcpauDetails) || 0, firms.length, 10));
      for (const firm of firms) {
        let details = null;
        if (detailsFetched < maxDetails && firm.detail_url) {
          detailsFetched += 1;
          try {
            const dres = await safeFetch(firm.detail_url, { fetchImpl, lookup, timeoutMs, maxBytes: 400 * 1024, headers: BROWSER_HEADERS });
            if (dres.ok) details = parseIcpauDetailHtml(dres.body);
          } catch (err) { errors.push(`ICPAU detail ${firm.firm_id}: ${err.message}`); }
        }
        if (details?.city && !TARGET_AREA_RE.test(details.city)) continue;
        candidates.push(icpauFirmToCandidate(firm, details, { now }));
        if (candidates.length >= 80) break;
      }
    }
  } catch (err) { errors.push(`ICPAU fetch failed: ${err.message}`); }

  // ERB PDF
  try {
    const res = await safeFetch(ERB_PDF_URL, {
      fetchImpl, lookup, timeoutMs: Math.max(timeoutMs, 25000), maxBytes: 4 * 1024 * 1024,
      headers: { ...BROWSER_HEADERS, Accept: 'application/pdf,*/*;q=0.1' },
    });
    if (!res.ok) errors.push(`ERB PDF: HTTP ${res.status}`);
    else candidates.push(...parseErbTokens(extractPdfTextTokens(Buffer.from(res.body, 'latin1')), { now, maxCandidates: 30 }));
  } catch (err) { errors.push(`ERB PDF fetch failed: ${err.message}`); }

  // Dedupe by name / phone.
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    const ids = candidateIdentities(c);
    if (ids.some((id) => seen.has(id))) continue;
    for (const id of ids) seen.add(id);
    unique.push(c);
  }
  unique.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  const limited = unique.slice(0, maxCandidates);

  const enrichCount = Math.max(0, Math.min(Number(maxEnrich) || 0, limited.length, 5));
  for (let i = 0; i < enrichCount; i += 1) {
    limited[i] = await enrichWithMaps(limited[i], { fetchImpl, lookup, timeoutMs: Math.min(timeoutMs, 12000), now, errors });
  }
  limited.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  return { candidates: limited, errors };
}
