import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLeadScore, classifyCategoryGroup, isExcludedBusiness, normalizeWebsiteGapStatus,
} from '../src/sources/lead-score.js';
import { buildMapsQueries, buildMapsQueryCatalog, mapsPlacesToCandidates } from '../src/sources/googleMapsAdapter.js';
import { parseFindUgCards } from '../src/sources/findUgAdapter.js';
import { parseNhfrCsv } from '../src/sources/nhfrAdapter.js';
import { parseUtbHtml, parseUhoaHtml, parseMoesTokens, parseUgapriviHtml } from '../src/sources/licensingAdapter.js';
import { parseUlsTokens, parseIcpauListHtml, parseIcpauDetailHtml, parseErbTokens } from '../src/sources/professionalRegistersAdapter.js';
import { parseJijiHtml } from '../src/sources/jijiAdapter.js';
import { normalizeCandidate, candidateIdentities } from '../src/sources/candidate.js';
import { auditHtmlForRayaatta } from '../src/services/leads/website-audit-service.js';

test('100-point lead score uses reason codes and grades', () => {
  const now = new Date('2026-12-25T00:00:00Z');
  const strong = computeLeadScore({
    website_status: 'none',
    category: 'Dental clinic',
    rating: 4.7,
    review_count: 40,
    address: 'Plot 5 Kampala Road',
    has_hours: true,
    has_photos: true,
    last_review_date: '2026-11-01T00:00:00Z',
    contact_hints: { phones: ['+256772123456'], emails: ['clinic@example.ug'] },
    has_whatsapp: true,
  }, { now });
  assert.equal(strong.score, 64);
  assert.equal(strong.grade, 'C');
  assert.ok(strong.reason_codes.includes('website_absence_unverified'));
  assert.ok(strong.reason_codes.includes('category_high_fit'));
  assert.ok(strong.reason_codes.includes('reviews_strong'));
  assert.ok(strong.reason_codes.includes('contact_mobile_plus'));
  assert.ok(strong.reason_codes.includes('completeness_full'));

  const social = computeLeadScore({
    website_url: 'https://facebook.com/someclinic',
    category: 'Salon',
    rating: 4.2,
    review_count: 6,
    contact_hints: { phones: ['+256772123456'] },
  }, { now });
  assert.equal(social.reason_codes.includes('website_social_only'), true);
  assert.equal(social.reason_codes.includes('category_mid_fit'), true);
  assert.equal(social.grade, 'C');

  const emerging = computeLeadScore({
    website_status: 'none',
    category: 'Law firm',
    rating: 4.4,
    review_count: 8,
    contact_hints: { phones: ['+256772123456'] },
  }, { now });
  assert.equal(emerging.flags.emerging, true);
  assert.ok(emerging.reason_codes.includes('reviews_emerging'));
  assert.equal(emerging.score, 8 + 25 + 12 + 10);

  assert.equal(classifyCategoryGroup('Dental clinic', ''), 'health');
  assert.equal(classifyCategoryGroup('Guest house', ''), 'hospitality');
  assert.equal(classifyCategoryGroup('Hardware shop', ''), 'construction');
  assert.equal(normalizeWebsiteGapStatus({ website_url: 'https://example.com' }), 'dead_or_placeholder');
  assert.equal(isExcludedBusiness('KFC Kampala', 'Restaurant').excluded, true);
  assert.equal(isExcludedBusiness('Ministry of Health', 'Clinic').excluded, true);
});


test('specific homepage audit findings increase otherwise-active lead scores', () => {
  const base = {
    business_name: 'Kays Dental Clinic', category: 'Dental clinic', website_url: 'https://kays.example.ug',
    website_status: 'exists', rating: 4.6, review_count: 35, address: 'Kampala',
    has_hours: true, has_photos: true, contact_hints: { phones: ['+256772123456'] },
  };
  const clean = computeLeadScore(base);
  const audited = computeLeadScore({
    ...base,
    website_audit: {
      rayaatta_sales_hooks: {
        bonus_score: 70,
        signals: ['HTTP-only website', 'No WhatsApp route detected', 'Missing mobile viewport'],
      },
    },
  });
  assert.ok(audited.score > clean.score);
  assert.ok(audited.reason_codes.includes('website_audit_sales_hooks'));
});

test('unlisted websites stay capped until absence is verified; large institutions are downranked', () => {
  const noSite = computeLeadScore({
    business_name: 'Ntinda Dental Clinic', category: 'Dental clinic', website_status: 'none',
    contact_hints: { phones: ['+256772123456'] }, rating: 4.8, review_count: 80,
    has_hours: true, has_photos: true, address: 'Ntinda, Kampala',
  });
  assert.ok(noSite.score <= 64);
  assert.equal(noSite.flags.website_absence_verified, false);
  assert.equal(noSite.grade, 'C');

  const institution = computeLeadScore({
    business_name: 'Case Hospital', category: 'Hospital', website_status: 'no_website',
    contact_hints: { phones: ['+256772123456'] }, rating: 4.8, review_count: 500,
    has_hours: true, has_photos: true, address: 'Kampala',
  });
  assert.equal(institution.score, 40);
  assert.equal(institution.grade, 'D');
  assert.equal(institution.flags.institutional_review_required, true);
  assert.ok(institution.reason_codes.includes('large_institution_cap'));
  assert.equal(institution.display_reasons.reduce((sum, reason) => sum + Number(reason.points || 0), 0), institution.score,
    'the displayed score factors, including caps, should add up to the final score');

  const confirmed = computeLeadScore({
    business_name: 'Ntinda Dental Clinic', category: 'Dental clinic', website_status: 'no_website',
    website_verified: true, verified_at: '2026-12-20T00:00:00Z',
    contact_hints: { phones: ['+256772123456'] }, rating: 4.8, review_count: 80,
    has_hours: true, has_photos: true, address: 'Ntinda, Kampala',
  });
  assert.ok(confirmed.score > noSite.score);
  assert.equal(confirmed.flags.website_absence_verified, true);
});

test('Google Maps query packs, area grid and rotation cover approved queries', () => {
  const catalog = buildMapsQueryCatalog();
  assert.ok(catalog.includes('dental clinic in Kampala'));
  assert.ok(catalog.includes('physiotherapy clinic in Kampala'));
  assert.ok(catalog.includes('guest house in Entebbe'));
  assert.ok(catalog.includes('dental clinic in Ntinda'));
  assert.ok(catalog.includes('guest house near Entebbe Airport'));
  const first = buildMapsQueries(null, { maxQueries: 3, rotation: 0 });
  const second = buildMapsQueries(null, { maxQueries: 3, rotation: 1 });
  assert.equal(first.length, 3);
  assert.notDeepEqual(first, second);
});

test('Google Maps candidate filter excludes chains, low reviews and keeps emerging high-ticket', () => {
  const now = new Date('2026-12-25T00:00:00Z');
  const place = (name, rating, count, category, website = null) => {
    const p = [];
    p[4] = [null, null, null, [null, `${count} reviews`], null, null, null, rating, count];
    p[7] = website ? [website] : [];
    p[11] = name;
    p[13] = [category];
    p[14] = 'Ntinda';
    p[18] = `${name}, Plot 1 Ntinda Road, Kampala`;
    p[37] = [[['x', 1, 2, null, null, null, ['u', '10 Photos']]]];
    p[78] = `id-${name}`;
    p[88] = [null, 'SearchResult'];
    p[178] = [['0772123456']];
    p[203] = [[['Monday', 1, [2026, 12, 28], [['8 am-5 pm']]]]];
    return p;
  };
  const candidates = mapsPlacesToCandidates([
    place('KFC Ntinda', 4.5, 300, 'Fast food restaurant'),
    place('Ntinda Dental Clinic', 4.6, 40, 'Dental clinic'),
    place('Ntinda Salon', 4.4, 8, 'Beauty salon'),
    place('Ntinda Law Chambers', 4.4, 8, 'Law firm'),
  ], { now, query: 'test', maxCandidates: 10 });
  const names = candidates.map((c) => c.business_name);
  assert.equal(names.includes('KFC Ntinda'), false);
  assert.equal(names.includes('Ntinda Salon'), false);
  assert.equal(names.includes('Ntinda Dental Clinic'), true);
  assert.equal(names.includes('Ntinda Law Chambers'), true);
  const law = candidates.find((c) => c.business_name === 'Ntinda Law Chambers');
  assert.equal(law.lead_grade !== null, true);
  assert.ok(law.score_reason_codes.includes('reviews_emerging'));
});

test('find.ug parser filters target areas, skips closed and extracts card data', () => {
  const html = `
    <div class="listing-card-container-nl">
      <a href="https://find.ug/listing/kampala-dental/">x</a>
      <h2 class="listing-title-nl">Kampala Dental Clinic</h2>
      <p class="listing-location-nl">Ntinda, Kampala</p>
      <p class="listing-excerpt-nl">Family dental care</p>
    </div>
    <div class="listing-card-container-nl">
      <a href="https://find.ug/listing/closed-clinic/">x</a>
      <h2 class="listing-title-nl">Closed Clinic</h2>
      <p class="listing-location-nl">Kampala</p>
      <p class="listing-excerpt-nl">Now Closed</p>
    </div>
    <div class="listing-card-container-nl">
      <a href="https://find.ug/listing/mbarara-hotel/">x</a>
      <h2 class="listing-title-nl">Mbarara Hotel</h2>
      <p class="listing-location-nl">Mbarara</p>
    </div>`;
  const cards = parseFindUgCards(html, { pageUrl: 'https://find.ug/listing-category/health-beauty/' });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].business_name, 'Kampala Dental Clinic');
  assert.equal(cards[0].source_type, 'find_ug');
  assert.equal(cards[0].website_gap_status, 'none');
});

test('NHFR CSV parser filters PFP Functional Kampala/Wakiso/Jinja', () => {
  const csv = [
    'nhfr_identifier,facility_name,level,ownership,operational_status,district,subcounty,parish,latitude,longitude,last_updated',
    '"1","Kampala Dental Care","HC III","PFP","Functional","Kampala District","Nakawa","Ntinda","0.3","32.6","2026-11-01"',
    '"2","Govt Clinic","HC III","GOV","Functional","Kampala District","Nakawa","Ntinda","0.3","32.6","2026-11-01"',
    '"3","Jinja Private Hospital","Hospital","PFP","Functional","Jinja City","Jinja North","","0.5","33.2","2026-11-01"',
    '"4","Mbarara Clinic","HC II","PFP","Functional","Mbarara District","","","","","2026-11-01"',
  ].join('\n');
  const parsed = parseNhfrCsv(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].business_name, 'Kampala Dental Care');
  assert.equal(parsed[0].source_type, 'nhfr_facilities');
  assert.equal(parsed[0].category, 'Medical centre');
  assert.equal(parsed[1].area, 'Jinja');
});

test('licensing parsers handle UTB, UHOA, MoES and UGAPRIVI formats', () => {
  const utb = parseUtbHtml(`
    <table><tr><th>Name</th><th>Email</th><th>Licence Number</th></tr>
    <tr><td><a href="https://">Kampala Guest House</a></td><td>stay@example.ug</td><td>UTB/1</td></tr>
    <tr><td><a href="https://example.com">Other Lodge</a></td><td>x@example.com</td><td>UTB/2</td></tr>
    </table>`);
  assert.equal(utb.length, 1);
  assert.equal(utb[0].website_gap_status, 'none');
  assert.equal(utb[0].license_status, 'UTB licence UTB/1');

  const uhoa = parseUhoaHtml(`
    <table><tr><th>MEMBER HOTEL</th><th>CONTACT</th><th>EMAIL</th></tr>
    <tr><td>Muyenga Guest House</td><td>+256772123456</td><td>Muyenga, Kampala</td></tr></table>`);
  assert.equal(uhoa.length, 1);
  assert.equal(uhoa[0].area, 'Muyenga');

  const moes = parseMoesTokens(['No.', 'District', 'School Name', '1', 'Kampala', 'Bright Future', 'Secondary School', 'PSS/K/12', 'ME/32/9999', '2028-05-01', '2', 'Gulu', 'Other School', 'PSS/G/1']);
  assert.equal(moes.length, 1);
  assert.equal(moes[0].business_name, 'Bright Future Secondary School');
  assert.match(moes[0].license_status, /PSS\/K\/12/);

  const ugaprivi = parseUgapriviHtml(`
    <table><tr><td>Name of Institution</td><td>Region</td><td>District</td><td>Contact 1</td><td>Contact 2</td><td>Reg. No</td></tr>
    <tr><td>Kampala Vocational Institute</td><td>Central</td><td>Kampala</td><td>Jane Doe</td><td>John Doe</td><td>1302CNT2018</td></tr>
    <tr><td>Gulu Institute</td><td>North</td><td>Gulu</td><td>A</td><td>B</td><td>1</td></tr></table>`);
  assert.equal(ugaprivi.length, 1);
  assert.equal(ugaprivi[0].license_status, 'UGAPRIVI 1302CNT2018');
});

test('professional register parsers handle ULS, ICPAU and ERB formats', () => {
  const uls = parseUlsTokens(['1.', 'A. TEST & CO.', 'ADVOCATES', 'PLOT 10 KAMPALA ROAD', 'KAMPALA', '2.', 'KAMPALA ASSOCIATED ADVOCATES', 'PLOT 1', 'KAMPALA', '3.', 'MUKONO FIRM', 'ADVOCATES', 'PLOT 2', 'MUKONO']);
  assert.equal(uls.length, 1);
  assert.equal(uls[0].business_name, 'A. TEST & CO. ADVOCATES');
  assert.equal(uls[0].area, 'Kampala');

  const icpauHtml = `<table><tr><td>KAMPALA ACCOUNTING & CO</td><td>AF9999</td><td>2020-01-01</td><td>L1/26</td><td>2026-01-01</td><td>2026-12-31</td><td><a href="https://icpauportal.com/external_portal/firm_details/1">Details</a></td></tr>
  <tr><td>KPMG</td><td>AF0026</td><td>1999-03-23</td><td>L036/26</td><td>2026-01-02</td><td>2026-12-31</td><td></td></tr></table>`;
  const firms = parseIcpauListHtml(icpauHtml, { now: new Date('2026-12-25') });
  assert.equal(firms.length, 1);
  assert.equal(firms[0].firm_id, 'AF9999');
  const detail = parseIcpauDetailHtml(`<div>PHYSICAL ADDRESS: Plot 1 Kampala Road BOX: 123 CITY: KAMPALA COUNTRY: UGANDA PHONE: 0772123456</div>`);
  assert.equal(detail.city, 'KAMPALA');
  assert.equal(detail.phones[0], '0772123456');

  const erb = parseErbTokens(['1', '1984', 'Abaganyire Sylvia', 'P.O Box 559, Kampala', 'Electrical', 'BSc Eng']);
  assert.equal(erb.length, 1);
  assert.equal(erb[0].license_status, 'Registered Engineer No. 1984');
});

test('Jiji parser skips challenge pages, wanted ads and extracts JSON-LD listings', () => {
  assert.equal(parseJijiHtml('<html><title>Just a moment...</title></html>').length, 0);
  const html = `<script type="application/ld+json">{"@type":"ItemList","itemListElement":[
    {"@type":"ListItem","item":{"name":"Kampala Plumbing Services","url":"https://jiji.ug/kampala/plumbing-1.html","description":"Call 0772123456","address":"Kampala","offers":{"price":"50000"}}},
    {"@type":"ListItem","item":{"name":"Wanted: plumber","url":"https://jiji.ug/kampala/plumbing-2.html"}}
  ]}</script>`;
  const items = parseJijiHtml(html, { pageUrl: 'https://jiji.ug/kampala/building-and-trades-services' });
  assert.equal(items.length, 1);
  assert.equal(items[0].business_name, 'Kampala Plumbing Services');
  assert.ok(items[0].contact_hints.phones.includes('+256772123456'));
});

test('candidate dedupe identities include normalized phone, name and specific address', () => {
  const c = normalizeCandidate({
    source_type: 'google_places',
    title: 'Test Dental Clinic',
    address: 'Plot 5, Ntinda Road, Kampala',
    contact_hints: { phones: ['0772123456'] },
  });
  assert.equal(c.phone_normalized, '256772123456');
  const ids = candidateIdentities(c);
  assert.ok(ids.includes('name:testdentalclinic'));
  assert.ok(ids.includes('phone:256772123456'));
  assert.ok(ids.some((id) => id.startsWith('address:')));
  const generic = candidateIdentities(normalizeCandidate({ source_type: 'manual', title: 'A', address: 'Kampala' }));
  assert.equal(generic.some((id) => id.startsWith('address:')), false);
});


test('website presence lowers the baseline; only specific issues restore opportunity points', () => {
  const shared = {
    business_name: 'Kampala Dental Clinic', category: 'Dental clinic',
    rating: 4.5, review_count: 25, address: 'Kampala',
    contact_hints: { phones: ['+256772123456'] },
  };
  const unlisted = computeLeadScore({ ...shared, website_status: 'none' });
  const existing = computeLeadScore({
    ...shared, website_url: 'https://clinic.example.ug', website_status: 'exists',
  });
  assert.ok(existing.score < unlisted.score, 'recorded website should reduce the score versus an unlisted website');
  assert.ok(existing.deductions.some((reason) => reason.code === 'existing_website_baseline' && reason.points === -8));

  const hosted = computeLeadScore({
    ...shared, website_url: 'https://baksmiles.netlify.app', website_status: 'exists',
  });
  assert.ok(hosted.score > existing.score, 'free subdomain should add a specific upgrade opportunity');
  assert.ok(hosted.reason_codes.includes('website_free_subdomain'));
  assert.equal(hosted.display_reasons.reduce((sum, reason) => sum + Number(reason.points || 0), 0), hosted.score);

  const http = computeLeadScore({
    ...shared, website_url: 'http://clinic-example.ug', website_status: 'exists',
  });
  assert.ok(http.score > existing.score, 'HTTP-only site should add a specific SSL opportunity');
  assert.ok(http.reason_codes.includes('website_http_only'));

  const cleanAudit = computeLeadScore({
    ...shared,
    website_url: 'https://clinic.example.ug', website_status: 'exists',
    website_audit: {
      requested_url: 'https://clinic.example.ug', technical_score: 100,
      checks: [{ key: 'https', status: 'pass' }, { key: 'viewport', status: 'pass' }],
      rayaatta_sales_hooks: { bonus_score: 0, signals: [], items: [] },
    },
  });
  assert.ok(cleanAudit.score < existing.score, 'a clean audited website should reduce the opportunity further');
  assert.ok(cleanAudit.deductions.some((reason) => reason.code === 'existing_site_reduces_opportunity'));
});


test('URL-level domain and SSL findings are not counted twice when a homepage audit is present', () => {
  const url = 'http://exampleclinic.netlify.app';
  const hookReport = auditHtmlForRayaatta(url, '<html><head><title>Clinic</title></head><body><h1>Clinic</h1></body></html>', 900);
  const score = computeLeadScore({
    business_name: 'Example Dental Clinic', category: 'Dental clinic',
    website_url: url, website_status: 'exists',
    website_audit: {
      requested_url: url,
      technical_score: 40,
      checks: [{ key: 'https', status: 'warning' }, { key: 'viewport', status: 'warning' }],
      rayaatta_sales_hooks: {
        items: hookReport.items,
        signals: hookReport.signals,
        bonus_score: hookReport.bonusScore,
      },
    },
  });
  const auditReason = score.reasons.find((reason) => reason.code === 'website_audit_sales_hooks');
  assert.ok(auditReason);
  assert.match(auditReason.label, /No WhatsApp route detected|Missing mobile viewport/i);
  assert.doesNotMatch(auditReason.label, /Free or hosted subdomain|HTTP-only website/i);
  assert.equal(score.display_reasons.reduce((sum, reason) => sum + Number(reason.points || 0), 0), score.score);
});
