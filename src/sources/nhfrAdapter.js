// Ministry of Health National Health Facility Registry (NHFR) private facility
// CSV seed source. No phone/website in the CSV: facilities are enriched by
// querying Google Maps by facility name + district, then deduplicated.

import { parseCSV } from '../services/imports/csv-service.js';
import { normalizeCandidate, candidateIdentities } from './candidate.js';
import { safeFetch } from './urlSafety.js';
import { fetchGoogleMapsQuery } from './googleMapsAdapter.js';
import { isExcludedBusiness } from './lead-score.js';

export const NHFR_EXPORT_URL = 'https://nhfr.health.go.ug/api/v1/facilities/public/export.csv';

const TARGET_DISTRICTS = ['Kampala', 'Wakiso', 'Jinja'];
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

function cleanField(value) {
  return String(value || '').replace(/^="?|"$/g, '').replace(/"/g, '').trim();
}

function districtMatches(district) {
  const d = String(district || '');
  return TARGET_DISTRICTS.some((t) => d.toLowerCase().startsWith(t.toLowerCase()));
}

function categoryForLevel(level) {
  const l = String(level || '').toUpperCase();
  if (l.includes('HOSPITAL')) return 'Hospital';
  if (l.includes('HC IV') || l.includes('HC III')) return 'Medical centre';
  if (l.includes('CLINIC')) return 'Clinic';
  return 'Medical centre';
}

export function parseNhfrCsv(csvText, { now = new Date(), limit = 200 } = {}) {
  const { dataRows } = parseCSV(csvText, { maxRows: 12000, maxBytes: 6_000_000 });
  const out = [];
  const seen = new Set();
  for (const { record } of dataRows) {
    const ownership = cleanField(record.ownership);
    const status = cleanField(record.operational_status);
    const district = cleanField(record.district);
    if (ownership !== 'PFP') continue;
    if (!/^functional$/i.test(status)) continue;
    if (!districtMatches(district)) continue;
    const name = cleanField(record.facility_name);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const level = cleanField(record.level);
    const subcounty = cleanField(record.subcounty);
    const parish = cleanField(record.parish);
    const village = cleanField(record.village);
    const address = [parish, village, subcounty].filter(Boolean).join(', ');
    const category = categoryForLevel(level);
    if (isExcludedBusiness(name, category).excluded) continue;
    const candidate = normalizeCandidate({
      source_type: 'nhfr_facilities',
      source_name: 'Ministry of Health NHFR (private facilities)',
      source_url: NHFR_EXPORT_URL,
      title: name,
      business_name: name,
      snippet: [`Level ${level}`, `District ${district}`, subcounty, parish].filter(Boolean).join(' · '),
      category,
      area: district.replace(/\s+District$|\s+City$/i, ''),
      address: address || district,
      contact_hints: { emails: [], phones: [], whatsapp_links: [], urls: [] },
      website_url: null,
      website_status: 'missing',
      website_gap_status: 'none',
      signal_date: now.toISOString(),
      signal_strength: 'directory_gap',
      source_meta: {
        nhfr_identifier: cleanField(record.nhfr_identifier),
        level,
        district,
        subcounty,
        parish,
        latitude: cleanField(record.latitude) || null,
        longitude: cleanField(record.longitude) || null,
        last_updated: cleanField(record.last_updated) || null,
        seed_only: true,
      },
      license_status: status,
    }, { now });
    out.push(candidate);
    if (out.length >= limit) break;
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

export async function collectNhfrCandidates({
  maxCandidates = 15,
  maxEnrichQueries = 3,
  fetchImpl = globalThis.fetch,
  lookup,
  timeoutMs = 12000,
  now = new Date(),
} = {}) {
  const errors = [];
  let csvText;
  try {
    const res = await safeFetch(NHFR_EXPORT_URL, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes: 5 * 1024 * 1024,
      headers: { ...BROWSER_HEADERS, Accept: 'text/csv,text/plain,*/*;q=0.1' },
    });
    if (!res.ok) {
      return { candidates: [], errors: [`NHFR CSV returned HTTP ${res.status}.`] };
    }
    csvText = res.body;
  } catch (err) {
    return { candidates: [], errors: [`NHFR CSV fetch failed: ${err.message}`] };
  }

  let seeds;
  try {
    seeds = parseNhfrCsv(csvText, { now, limit: Math.max(maxCandidates * 2, 40) });
  } catch (err) {
    return { candidates: [], errors: [`NHFR CSV parse failed: ${err.message}`] };
  }

  const enriched = [];
  const enrichedIds = new Set();
  const enrichCount = Math.max(0, Math.min(Number(maxEnrichQueries) || 0, seeds.length, 8));
  for (let i = 0; i < enrichCount; i += 1) {
    const seed = seeds[i];
    const query = `${seed.business_name} ${seed.area || ''}`.trim();
    try {
      const result = await fetchGoogleMapsQuery(query, {
        fetchImpl,
        lookup,
        timeoutMs,
        now,
        maxCandidates: 6,
        minReviews: 0,
      });
      if (result.error) { errors.push(`NHFR enrichment "${query}": ${result.error}`); continue; }
      let best = null;
      let bestScore = 0;
      for (const c of result.candidates) {
        const score = similarity(seed.business_name, c.business_name || c.title);
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (best && bestScore >= 0.5) {
        const merged = normalizeCandidate({
          ...seed,
          snippet: [seed.snippet, best.snippet].filter(Boolean).join(' · '),
          contact_hints: best.contact_hints,
          website_url: best.website_url,
          website_status: best.website_status,
          website_gap_status: best.website_gap_status,
          rating: best.rating,
          review_count: best.review_count,
          has_hours: best.has_hours,
          has_photos: best.has_photos,
          photos_count: best.photos_count,
          address: best.address || seed.address,
          area: seed.area,
          source_url: seed.source_url,
          source_meta: {
            ...seed.source_meta,
            seed_only: false,
            enriched: true,
            maps_url: best.source_url,
            maps_match_score: Number(bestScore.toFixed(2)),
          },
        }, { now });
        enriched.push(merged);
        enrichedIds.add(seed.business_name.toLowerCase());
      }
    } catch (err) {
      errors.push(`NHFR enrichment "${query}": ${err.message}`);
    }
  }

  const combined = [...enriched];
  const seen = new Set();
  for (const c of combined) for (const id of candidateIdentities(c)) seen.add(id);
  for (const seed of seeds) {
    if (enrichedIds.has(seed.business_name.toLowerCase())) continue;
    const ids = candidateIdentities(seed);
    if (ids.some((id) => seen.has(id))) continue;
    for (const id of ids) seen.add(id);
    combined.push(seed);
  }
  combined.sort((a, b) => (b.lead_score || 0) - (a.lead_score || 0));
  return { candidates: combined.slice(0, maxCandidates), errors, seeds: seeds.length, enriched: enriched.length };
}
