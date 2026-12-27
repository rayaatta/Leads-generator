import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createFakeSupabase } from './helpers/fake-supabase.js';
import {
  validateAuthInput,
  validateDiscoveryInput,
  validateLeadInput,
} from '../src/middleware/validate.js';
import { parseCSV, analyzeImport, commitImport } from '../src/services/imports/csv-service.js';
import {
  computeScore,
  classifyScore,
  recommendedServiceFor,
} from '../src/services/leads/scoring-service.js';
import { computeQualification } from '../src/services/leads/qualification-service.js';
import { searchPlacesText, prioritizeResults } from '../src/services/discovery/google-places.js';
import { env } from '../src/config/environment.js';

// Security & hardening tests. All external services are mocked; no real
// credentials, no live Google/Supabase/AI calls.

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';
const OWN_LEAD = '33333333-3333-4333-8333-333333333333';
const OTHER_LEAD = '44444444-4444-4444-8444-444444444444';
const OTHER_FOLLOW_UP = '55555555-5555-4555-8555-555555555555';
const OTHER_ICP = '66666666-6666-4666-8666-666666666666';
const OTHER_PRESET = '77777777-7777-4777-8777-777777777777';
const OTHER_SAVED = '88888888-8888-4888-8888-888888888888';

let currentFake = createFakeSupabase({});
const app = createApp({
  enableRateLimit: false,
  authMiddleware: (req, _res, next) => {
    req.user = { id: OWNER, email: 'owner@example.com' };
    req.supabase = currentFake;
    next();
  },
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
after(() => new Promise((resolve) => server.close(resolve)));

async function request(path, { method = 'GET', body, base = baseUrl } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json, headers: res.headers };
}

async function withServer(options, fn) {
  const customApp = createApp(options);
  const s = await new Promise((resolve) => {
    const srv = customApp.listen(0, () => resolve(srv));
  });
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => s.close(resolve));
  }
}

// ---------------------------------------------------------------------------
// Discovery input validation
// ---------------------------------------------------------------------------

test('discovery validation rejects missing, non-string and oversized fields', () => {
  const missing = validateDiscoveryInput({});
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.category);
  assert.ok(missing.errors.location);

  const arrayCategory = validateDiscoveryInput({ category: ['Clinics'], location: 'Ntinda' });
  assert.equal(arrayCategory.ok, false);
  assert.equal(arrayCategory.errors.category, 'Must be text.');

  const objectLocation = validateDiscoveryInput({ category: 'Clinics', location: { x: 1 } });
  assert.equal(objectLocation.ok, false);
  assert.equal(objectLocation.errors.location, 'Must be text.');

  const longCategory = validateDiscoveryInput({ category: 'a'.repeat(121), location: 'Ntinda' });
  assert.equal(longCategory.ok, false);
  assert.ok(longCategory.errors.category);

  const longToken = validateDiscoveryInput({ category: 'Clinics', location: 'Ntinda', page_token: 't'.repeat(2001) });
  assert.equal(longToken.ok, false);
  assert.ok(longToken.errors.page_token);

  const arrayBody = validateDiscoveryInput(['Clinics', 'Ntinda']);
  assert.equal(arrayBody.ok, false);
});

test('discovery validation expands presets, supports Other (case-insensitive) and strips control chars', () => {
  const preset = validateDiscoveryInput({ category: 'Clinics', location: 'Ntinda' });
  assert.equal(preset.ok, true);
  assert.equal(preset.value.query, 'clinics in Ntinda, Kampala, Uganda');

  const otherMissing = validateDiscoveryInput({ category: 'Other', location: 'Other' });
  assert.equal(otherMissing.ok, false);
  assert.ok(otherMissing.errors.custom_category);
  assert.ok(otherMissing.errors.custom_location);

  const other = validateDiscoveryInput({
    category: 'other', custom_category: 'Pharmacies', location: 'Kampala CBD',
  });
  assert.equal(other.ok, true);
  assert.equal(other.value.category, 'Pharmacies');
  assert.equal(other.value.query, 'pharmacies in Kampala CBD, Kampala, Uganda');

  const control = validateDiscoveryInput({ category: 'Clinics\u0000\u0007', location: 'Kololo\n' });
  assert.equal(control.ok, true);
  assert.equal(control.value.query.includes('\u0000'), false);
  assert.match(control.value.query, /^clinics in Kololo, Kampala, Uganda$/);
});

test('discovery search validates before calling Google and never writes to the CRM', async () => {
  currentFake = createFakeSupabase({ icp_profiles: [], leads: [] });
  const bad = await request('/api/discovery/search', {
    method: 'POST',
    body: { category: '', location: 'Ntinda' },
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'VALIDATION_ERROR');
  assert.equal(bad.json.error.details.fields.category, 'Category is required.');

  const nonString = await request('/api/discovery/search', {
    method: 'POST',
    body: { category: ['Clinics'], location: 'Ntinda' },
  });
  assert.equal(nonString.status, 400);
  assert.equal(nonString.json.error.details.fields.category, 'Must be text.');

  // With a mocked Google response, the route returns temporary prioritized
  // results and performs zero DB writes.
  const originalKey = env.googlePlacesApiKey;
  const originalFetch = globalThis.fetch;
  env.googlePlacesApiKey = 'test-key-not-real';
  currentFake = createFakeSupabase({
    icp_profiles: [{
      id: 'icp-1', owner_id: OWNER, industries: ['Clinics'], locations: ['Kololo'],
      target_conditions: ['no_website'], updated_at: new Date().toISOString(),
    }],
    leads: [],
  });
  const fakeFetch = async (url, options) => {
    if (String(url).includes('places.googleapis.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          places: [
            { id: 'p2', displayName: { text: 'Other Place' }, formattedAddress: 'Ntinda', primaryTypeDisplayName: { text: 'Restaurant' } },
            { id: 'p1', displayName: { text: 'Kololo Clinic' }, formattedAddress: 'Kololo, Kampala', primaryTypeDisplayName: { text: 'Medical clinic' } },
          ],
        }),
      };
    }
    return originalFetch(url, options);
  };
  globalThis.fetch = fakeFetch;
  try {
    const okRes = await request('/api/discovery/search', {
      method: 'POST',
      body: { category: 'Clinics', location: 'Kololo' },
    });
    assert.equal(okRes.status, 200);
    const body = okRes.json.data;
    assert.equal(body.temporary, true);
    assert.equal(body.query, 'clinics in Kololo, Kampala, Uganda');
    assert.equal(body.results[0].place_id, 'p1');
    assert.equal(body.results[0].priority, 'high');
    assert.equal(body.results[0].source_label, 'Google Places');
    assert.ok(body.results[0].qualification);
    assert.equal(currentFake.rows.leads.length, 0);
    assert.equal(currentFake.rows.google_place_refs, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    env.googlePlacesApiKey = originalKey;
  }
});

// ---------------------------------------------------------------------------
// Rate limiting
// ---------------------------------------------------------------------------

test('auth endpoint rate limit returns 429 RATE_LIMITED after the configured limit', async () => {
  await withServer({
    enableRateLimit: true,
    rateLimits: { auth: { limit: 2 }, api: { limit: 1000 }, discovery: { limit: 1000 } },
    authMiddleware: (req, _res, next) => { req.user = { id: OWNER }; req.supabase = currentFake; next(); },
  }, async (base) => {
    const first = await request('/api/auth/logout', { method: 'POST', body: {}, base });
    const second = await request('/api/auth/logout', { method: 'POST', body: {}, base });
    const third = await request('/api/auth/logout', { method: 'POST', body: {}, base });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(third.status, 429);
    assert.equal(third.json.error.code, 'RATE_LIMITED');
    assert.ok(third.headers.get('ratelimit') || third.headers.get('ratelimit-limit'));
  });
});

test('discovery search has its own tighter rate limit (paid external API)', async () => {
  await withServer({
    enableRateLimit: true,
    rateLimits: { auth: { limit: 1000 }, api: { limit: 1000 }, discovery: { limit: 2 } },
    authMiddleware: (req, _res, next) => { req.user = { id: OWNER }; req.supabase = currentFake; next(); },
  }, async (base) => {
    // Validation failures still count against the limiter, protecting Google
    // quota from repeated requests regardless of input validity.
    const a = await request('/api/discovery/search', { method: 'POST', body: {}, base });
    const b = await request('/api/discovery/search', { method: 'POST', body: {}, base });
    const c = await request('/api/discovery/search', { method: 'POST', body: {}, base });
    assert.equal(a.status, 400);
    assert.equal(b.status, 400);
    assert.equal(c.status, 429);
    assert.equal(c.json.error.code, 'RATE_LIMITED');
  });
});

test('general API rate limit applies to authenticated routes', async () => {
  await withServer({
    enableRateLimit: true,
    rateLimits: { auth: { limit: 1000 }, api: { limit: 2 }, discovery: { limit: 1000 } },
    authMiddleware: (req, _res, next) => {
      req.user = { id: OWNER };
      req.supabase = createFakeSupabase({ leads: [], follow_up_tasks: [] });
      next();
    },
  }, async (base) => {
    const a = await request('/api/leads', { base });
    const b = await request('/api/leads', { base });
    const c = await request('/api/leads', { base });
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(c.status, 429);
    assert.equal(c.json.error.code, 'RATE_LIMITED');
  });
});

// ---------------------------------------------------------------------------
// Ownership checks
// ---------------------------------------------------------------------------

test('ownership: every lead mutation/read path hides another owner\'s lead behind 404', async () => {
  currentFake = createFakeSupabase({
    leads: [{
      id: OTHER_LEAD, owner_id: OTHER_OWNER, business_name: 'Other Clinic', category: 'Clinics',
      area: 'Kololo', stage: 'New', do_not_contact: false, archived_at: null,
    }],
    lead_activities: [],
    follow_up_tasks: [],
    google_place_refs: [],
    icp_profiles: [],
  });

  const checks = [
    ['GET', `/api/leads/${OTHER_LEAD}`],
    ['PATCH', `/api/leads/${OTHER_LEAD}`, { stage: 'Contacted' }],
    ['DELETE', `/api/leads/${OTHER_LEAD}`],
    ['POST', `/api/leads/${OTHER_LEAD}/archive`],
    ['POST', `/api/leads/${OTHER_LEAD}/restore`],
    ['POST', `/api/leads/${OTHER_LEAD}/score`],
    ['POST', `/api/leads/${OTHER_LEAD}/qualify`, { qualification_status: 'unlikely' }],
    ['POST', `/api/leads/${OTHER_LEAD}/suppress`, { reason: 'x' }],
    ['POST', `/api/leads/${OTHER_LEAD}/outreach-draft`, {}],
    ['GET', `/api/leads/${OTHER_LEAD}/activities`],
    ['POST', `/api/leads/${OTHER_LEAD}/activities`, { activity_type: 'note', description: 'hi' }],
  ];
  for (const [method, path, body] of checks) {
    const res = await request(path, { method, body });
    assert.equal(res.status, 404, `${method} ${path} should be 404`);
    assert.equal(res.json.error.code, 'LEAD_NOT_FOUND', `${method} ${path} code`);
  }
  assert.equal(currentFake.rows.leads[0].stage, 'New');
  assert.equal(currentFake.rows.lead_activities.length, 0);
});

test('ownership: lists, follow-ups, ICP, presets and saved searches are owner-scoped', async () => {
  currentFake = createFakeSupabase({
    leads: [
      { id: OWN_LEAD, owner_id: OWNER, business_name: 'Mine', category: 'Clinics', area: 'Kololo', stage: 'New', archived_at: null },
      { id: OTHER_LEAD, owner_id: OTHER_OWNER, business_name: 'Theirs', category: 'Clinics', area: 'Kololo', stage: 'New', archived_at: null },
    ],
    follow_up_tasks: [{
      id: OTHER_FOLLOW_UP, owner_id: OTHER_OWNER, lead_id: OTHER_LEAD, title: 'Theirs',
      due_at: new Date().toISOString(), status: 'pending',
    }],
    icp_profiles: [{ id: OTHER_ICP, owner_id: OTHER_OWNER, profile_name: 'Theirs', industries: [], locations: [], updated_at: new Date().toISOString() }],
    discovery_presets: [{ id: OTHER_PRESET, owner_id: OTHER_OWNER, name: 'Theirs', category: 'Clinics', location: 'Kololo', updated_at: new Date().toISOString() }],
    saved_discovery_searches: [{ id: OTHER_SAVED, owner_id: OTHER_OWNER, name: 'Theirs', category: 'Clinics', location: 'Kololo', updated_at: new Date().toISOString() }],
    lead_activities: [],
    import_batches: [],
  });

  const list = await request('/api/leads');
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.data.map((l) => l.id), [OWN_LEAD]);

  const followUps = await request('/api/follow-ups');
  assert.equal(followUps.status, 200);
  assert.equal(followUps.json.data.length, 0);
  const patchFollowUp = await request(`/api/follow-ups/${OTHER_FOLLOW_UP}`, { method: 'PATCH', body: { status: 'completed' } });
  assert.equal(patchFollowUp.status, 404);
  assert.equal(patchFollowUp.json.error.code, 'FOLLOW_UP_NOT_FOUND');

  const patchIcp = await request(`/api/icp/${OTHER_ICP}`, { method: 'PATCH', body: { locations: ['Ntinda'] } });
  assert.equal(patchIcp.status, 404);
  assert.equal(patchIcp.json.error.code, 'ICP_NOT_FOUND');

  const patchPreset = await request(`/api/discovery/presets/${OTHER_PRESET}`, { method: 'PATCH', body: { name: 'Hijacked' } });
  assert.equal(patchPreset.status, 404);
  assert.equal(patchPreset.json.error.code, 'PRESET_NOT_FOUND');
  const deletePreset = await request(`/api/discovery/presets/${OTHER_PRESET}`, { method: 'DELETE' });
  assert.equal(deletePreset.status, 404);
  assert.equal(currentFake.rows.discovery_presets.length, 1);

  for (const [method, path, body] of [
    ['GET', `/api/discovery/searches/${OTHER_SAVED}`],
    ['PATCH', `/api/discovery/searches/${OTHER_SAVED}`, { name: 'Hijacked' }],
    ['POST', `/api/discovery/searches/${OTHER_SAVED}/run`, { result_count: 5 }],
    ['DELETE', `/api/discovery/searches/${OTHER_SAVED}`],
  ]) {
    const res = await request(path, { method, body });
    assert.equal(res.status, 404, `${method} ${path} should be 404`);
    assert.equal(res.json.error.code, 'SAVED_SEARCH_NOT_FOUND');
  }
  assert.equal(currentFake.rows.saved_discovery_searches[0].name, 'Theirs');
});

test('ownership: CSV duplicate checks ignore other owners\' leads', async () => {
  const fake = createFakeSupabase({
    leads: [{ id: OTHER_LEAD, owner_id: OTHER_OWNER, business_name: 'Shared Name', phone: '0700000001', website_url: 'https://shared.ug', archived_at: null }],
  });
  const preview = await analyzeImport(fake, OWNER, {
    csv_text: 'business_name,category,area,phone,website_url\nShared Name,Clinics,Kololo,0700000001,https://shared.ug\n',
    file_name: 'scope.csv',
  });
  assert.equal(preview.valid_count, 1);
  assert.equal(preview.duplicate_count, 0);
});

// ---------------------------------------------------------------------------
// CSV edge cases
// ---------------------------------------------------------------------------

test('CSV rejects reserved/prototype header names and duplicate aliased headers', () => {
  assert.throws(
    () => parseCSV('business_name,category,area,__proto__\nA,Clinics,Kololo,x'),
    (err) => err.code === 'INVALID_CSV' && /not allowed/i.test(err.message)
  );
  assert.throws(
    () => parseCSV('business_name,category,area,constructor\nA,Clinics,Kololo,x'),
    (err) => err.code === 'INVALID_CSV' && /not allowed/i.test(err.message)
  );
  assert.throws(
    () => parseCSV('name,business_name,category,area\nA,A,Clinics,Kololo'),
    (err) => err.code === 'INVALID_CSV' && /duplicate column/i.test(err.message)
  );
});

test('CSV handles CR-only line endings, trailing blank lines, header-only and quoted commas', () => {
  const { dataRows } = parseCSV('business_name,category,area\r"A, B",Clinics,Kololo\r\r');
  assert.equal(dataRows.length, 1);
  assert.equal(dataRows[0].record.business_name, 'A, B');

  const headerOnly = parseCSV('business_name,category,area\n\n');
  assert.equal(headerOnly.dataRows.length, 0);

  assert.throws(
    () => parseCSV(`business_name,category,area\n${'x'.repeat(1_000_001)}`),
    (err) => err.code === 'CSV_TOO_LARGE'
  );
  assert.throws(
    () => parseCSV('h1,h2\n1,2\n3,4\n5,6', { maxRows: 2 }),
    (err) => err.code === 'CSV_TOO_MANY_ROWS'
  );
});

test('CSV analysis reports unknown columns, header-only files and normalized duplicates', async () => {
  const fake = createFakeSupabase({ leads: [] });
  const preview = await analyzeImport(fake, OWNER, {
    csv_text: [
      'business_name,category,area,phone,website_url,extra_column',
      'Alpha,Clinics,Kololo,0700000001,,ignored',
      'Alpha Two,Clinics,Kololo,+256700000001,,ignored',
      'Bad Site,Clinics,Kololo,0700000002,not-a-url,ignored',
    ].join('\n'),
    file_name: 'edge.csv',
  });
  assert.deepEqual(preview.unknown_columns, ['extra_column']);
  assert.equal(preview.valid_count, 1);
  assert.equal(preview.duplicate_count, 1); // same normalized phone within file
  assert.equal(preview.duplicates[0].within_file_matches[0].matched_on, 'phone');
  assert.equal(preview.invalid_count, 1);
  assert.ok(preview.invalid_rows[0].errors.website_url);

  const emptyData = await analyzeImport(fake, OWNER, {
    csv_text: 'business_name,category,area\n',
    file_name: 'empty.csv',
  });
  assert.equal(emptyData.total_rows, 0);
  assert.equal(emptyData.valid_count, 0);
});

test('CSV stores formula-looking cells literally (never evaluates them)', async () => {
  const fake = createFakeSupabase({ leads: [], icp_profiles: [], lead_activities: [], import_batches: [] });
  const formula = '=HYPERLINK("http://example.invalid","click")';
  const result = await commitImport(fake, OWNER, {
    csv_text: `business_name,category,area,notes\n"${formula.replace(/"/g, '""')}",Clinics,Kololo,+cmd|' /C calc'!A0\n`,
    file_name: 'formula.csv',
  });
  assert.equal(result.imported_count, 1);
  assert.equal(fake.rows.leads[0].business_name, formula);
  assert.equal(fake.rows.leads[0].notes, "+cmd|' /C calc'!A0");
});

// ---------------------------------------------------------------------------
// Email validation
// ---------------------------------------------------------------------------

test('email validation accepts normal addresses and rejects malformed ones', () => {
  const good = ['a@b.co', 'first.last+tag@sub.example.com', 'user_name@example.org'];
  for (const email of good) {
    const res = validateAuthInput({ email, password: 'longenough123' });
    assert.equal(res.ok, true, `${email} should be valid`);
  }
  const bad = ['a@b', 'a..b@x.com', 'a@b..com', 'a@-b.com', 'a@b.c', 'a b@x.com'];
  for (const email of bad) {
    const res = validateAuthInput({ email, password: 'longenough123' });
    assert.equal(res.ok, false, `${email} should be invalid`);
    assert.ok(res.errors.email);
  }
  const leadRes = validateLeadInput({ business_name: 'Shop', category: 'Salons', area: 'Kololo', email: 'bad..email@example.com' });
  assert.equal(leadRes.ok, false);
  assert.ok(leadRes.errors.email);
});

// ---------------------------------------------------------------------------
// Scoring & qualification edge cases
// ---------------------------------------------------------------------------

test('scoring ignores unknown assessment keys, tolerates bad assessment shapes and caps at 100', () => {
  const maxed = computeScore({
    business_name: 'Max', category: 'Pharmacies', area: 'Ntinda',
    website_status: 'no_website', verified_at: '2026-12-01T00:00:00.000Z',
    website_assessment: {
      mobile_usability: true, missing_business_info: true, missing_contact_options: true,
      no_product_catalogue: true, unknown_key: true,
    },
  }, { industries: ['pharmacies'] });
  assert.equal(maxed.total, 100);
  assert.equal(maxed.reasons.some((r) => r.key === 'unknown_key'), false);

  const badShape = computeScore({
    business_name: 'Shape', category: 'Clinics', area: 'Kololo',
    website_status: 'not_verified', website_assessment: 'not-an-object',
  }, null);
  assert.equal(badShape.total, 10); // general category fit only
  assert.equal(badShape.assessment_labels.length, 0);

  const noCategory = computeScore({ business_name: 'NoCat', website_status: 'no_website', verified_at: '2026-12-01' }, null);
  assert.equal(noCategory.total, 30);
  assert.equal(noCategory.reasons.some((r) => r.key === 'service_fit'), false);
  assert.ok(noCategory.missing_information.some((m) => /Category is missing/.test(m)));
});

test('scoring classification boundaries and recommended service rules', () => {
  assert.equal(classifyScore(100), 'high');
  assert.equal(classifyScore(70), 'high');
  assert.equal(classifyScore(69), 'medium');
  assert.equal(classifyScore(40), 'medium');
  assert.equal(classifyScore(39), 'low');
  assert.equal(classifyScore(0), 'low');

  assert.equal(recommendedServiceFor({ website_status: 'needs_improvement' }), 'business_website');
  assert.equal(recommendedServiceFor({ website_status: 'exists', website_assessment: { outdated_design: true } }), 'website_redesign');
  assert.equal(recommendedServiceFor({ website_status: 'exists', website_assessment: { difficult_navigation: true } }), 'website_redesign');
  assert.equal(recommendedServiceFor({ website_status: 'exists', category: 'Clinics', website_assessment: {} }), 'landing_page');
  assert.equal(recommendedServiceFor({ website_status: 'exists', category: 'Boutiques', website_assessment: {} }), 'business_website');
});

test('qualification rules are deterministic, server-computed and ignore client scores', async () => {
  const verified = computeQualification({
    category: 'Pharmacies', website_status: 'no_website', verified_at: '2026-12-01T00:00:00.000Z',
    phone: '+256700000000', email: 'shop@example.com',
    website_assessment: { mobile_usability: true, missing_business_info: true },
  }, { industries: ['Pharmacies'] });
  assert.equal(verified.score, 67); // 35 + 10 + 8 + 5 phone + 4 email + 5 icp
  assert.equal(verified.suggested_status, 'likely_needs_website');

  const unverified = computeQualification({ category: 'Restaurants', website_status: 'no_website' }, null);
  assert.equal(unverified.score, 20); // 15 unverified + 5 category
  assert.equal(unverified.suggested_status, 'needs_review'); // thresholds: >=45 likely, >=20 review, <20 unlikely

  const boundary = computeQualification({ category: 'Clinics', website_status: 'needs_improvement', phone: '0700', email: 'a@b.co', website_url: 'https://x.ug' }, null);
  // 20 needs_improvement + 5 phone + 4 email - 10 website_url + 5 icp = 24
  assert.equal(boundary.score, 24);
  assert.equal(boundary.suggested_status, 'needs_review');

  const low = computeQualification({ category: 'Restaurants' }, null);
  assert.equal(low.score, 5);
  assert.equal(low.suggested_status, 'unlikely');

  currentFake = createFakeSupabase({
    leads: [{
      id: OWN_LEAD, owner_id: OWNER, business_name: 'Score Shop', category: 'Pharmacies', area: 'Ntinda',
      website_status: 'no_website', verified_at: '2026-12-01T00:00:00.000Z', phone: '+256700000000',
      stage: 'New', archived_at: null,
    }],
    icp_profiles: [], lead_activities: [], follow_up_tasks: [], google_place_refs: [],
  });
  const qualify = await request(`/api/leads/${OWN_LEAD}/qualify`, {
    method: 'POST',
    body: { qualification_status: 'unlikely', qualification_score: 100, qualification_reasons: { score: 100 } },
  });
  assert.equal(qualify.status, 200);
  assert.equal(qualify.json.data.lead.qualification_status, 'unlikely'); // explicit manual override allowed
  assert.equal(qualify.json.data.lead.qualification_score, 45); // 35 + 5 phone + 5 category; client score ignored
  assert.equal(qualify.json.data.qualification.score, 45);
});

test('creating a lead ignores client-supplied owner, score and qualification values', async () => {
  currentFake = createFakeSupabase({ leads: [], icp_profiles: [], lead_activities: [], google_place_refs: [] });
  const res = await request('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Spoof Attempt', category: 'Pharmacies', area: 'Ntinda',
      owner_id: OTHER_OWNER, opportunity_score: 100, qualification_score: 100,
      qualification_status: 'likely_needs_website',
      source_metadata: { query: 'ok', injected: 'should be stripped', __proto__: { polluted: true } },
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.json.data.owner_id, OWNER);
  assert.equal(res.json.data.opportunity_score, 10); // unverified, general fit only
  assert.equal(res.json.data.qualification_score, 5); // category fit only (not_verified website earns no points)
  assert.equal(res.json.data.source_metadata.injected, undefined);
  assert.equal(({}).polluted, undefined);
});

// ---------------------------------------------------------------------------
// Google Places hardening
// ---------------------------------------------------------------------------

test('Google Places validates page tokens and maps 400/429/timeout errors safely', async () => {
  const originalKey = env.googlePlacesApiKey;
  const originalFetch = globalThis.fetch;
  env.googlePlacesApiKey = 'test-key-not-real';
  try {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo', pageToken: 'x'.repeat(2049) }),
      (err) => err.status === 400 && err.code === 'INVALID_PAGE_TOKEN'
    );

    let status = 400;
    let message = 'Invalid page token';
    globalThis.fetch = async () => ({
      ok: false,
      status,
      json: async () => ({ error: { message } }),
    });
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo', pageToken: 'expired' }),
      (err) => err.status === 400 && err.code === 'DISCOVERY_PAGE_TOKEN_EXPIRED'
    );

    status = 429;
    message = 'Quota exceeded for key=AIzaSyABCDEFGHIJKLMNOP';
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo' }),
      (err) => err.status === 429 && err.code === 'GOOGLE_PLACES_RATE_LIMITED'
        && !err.message.includes('AIzaSyABCDEFGHIJKLMNOP')
        && err.message.includes('[REDACTED]')
    );

    globalThis.fetch = async () => {
      const err = new Error('timeout');
      err.name = 'TimeoutError';
      throw err;
    };
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo' }),
      (err) => err.status === 504 && err.code === 'DISCOVERY_TIMEOUT'
    );
  } finally {
    globalThis.fetch = originalFetch;
    env.googlePlacesApiKey = originalKey;
  }
});

test('Google Places deduplicates places within a page and reports has_more', async () => {
  const originalKey = env.googlePlacesApiKey;
  const originalFetch = globalThis.fetch;
  env.googlePlacesApiKey = 'test-key-not-real';
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      places: [
        { id: 'dup-1', displayName: { text: 'First' } },
        { id: 'dup-1', displayName: { text: 'First again' } },
        { id: 'dup-2', displayName: { text: 'Second' } },
      ],
      nextPageToken: 'more',
    }),
  });
  try {
    const result = await searchPlacesText({ query: 'Clinics in Kololo' });
    assert.equal(result.results.length, 2);
    assert.deepEqual(result.results.map((r) => r.place_id), ['dup-1', 'dup-2']);
    assert.equal(result.has_more, true);
  } finally {
    globalThis.fetch = originalFetch;
    env.googlePlacesApiKey = originalKey;
  }
});

test('ICP prioritisation ranks results without dropping any and handles synonyms/website gap', () => {
  const results = [
    { name: 'Random Diner', category: 'Restaurant', address: 'Ntinda', rating: 4.9, user_rating_count: 100 },
    { name: 'Kololo Medical Clinic', category: 'Medical clinic', address: 'Kololo, Kampala', website_url: '', rating: 3.5, user_rating_count: 5 },
    { name: 'Ntinda Clinic No Site', category: 'Medical clinic', address: 'Ntinda', website_url: '', rating: 4.0, user_rating_count: 10 },
  ];
  const icp = { industries: ['Clinics'], locations: ['Kololo'], target_conditions: ['no_website'] };
  // Requested location differs from the ICP location so only address-matched
  // results earn the location bonus.
  const out = prioritizeResults(results, icp, { category: 'Clinics', location: 'Ntinda' });
  assert.equal(out.length, results.length); // nothing hidden
  assert.equal(out[0].name, 'Kololo Medical Clinic');
  assert.equal(out[0].priority, 'high');
  assert.equal(out[0].rank, 1);
  assert.ok(out[0].icp_match.reasons.length > 0);
  assert.equal(out.some((r) => r.name === 'Ntinda Clinic No Site' && r.icp_match.industry === true && r.priority === 'high'), true);
  assert.equal(out.some((r) => r.name === 'Random Diner' && r.priority === 'low'), true);
  assert.deepEqual(out.map((r) => r.rank), [1, 2, 3]);
});
