import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createFakeSupabase } from './helpers/fake-supabase.js';

// These tests use a clearly-marked in-memory mock Supabase client and a stub
// auth middleware. They verify routing, validation, ownership filters, score
// computation and fallback logic — NOT live Supabase, Google or AI services.

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';
const DNC_LEAD_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_LEAD_ID = '44444444-4444-4444-8444-444444444444';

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

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json, headers: res.headers };
}

test('health endpoint reports status and configuration flags without secrets', async () => {
  const { status, json } = await request('/api/health');
  assert.equal(status, 200);
  assert.equal(json.data.status, 'ok');
  assert.equal(json.data.config.storage.configured, true);
  assert.equal(json.data.config.storage.type, 'json-file');
  assert.equal(json.data.config.storage.file_backed, true);
  assert.equal(Object.hasOwn(json.data.config.storage, 'file'), false);
  assert.equal(json.data.config.googlePlaces.configured, false);
  assert.equal(json.data.config.aiOutreach.configured, false);
  assert.ok(json.data.scoring_weights.no_website === 30);
  assert.equal(JSON.stringify(json).includes('service_role'), false);
  assert.equal(JSON.stringify(json).includes('eyJ'), false);
});

test('all frontend pages and core assets are served', async () => {
  const paths = [
    '/', '/login.html', '/discover.html', '/leads.html', '/lead-details.html',
    '/pipeline.html', '/follow-ups.html', '/imports.html', '/settings.html', '/intelligence.html',
    '/css/main.css', '/css/components.css', '/css/responsive.css', '/css/polish.css',
    '/js/api.js', '/js/auth.js', '/js/ui.js', '/js/dashboard.js', '/js/discover.js',
    '/js/leads.js', '/js/lead-details.js', '/js/intelligence.js', '/js/pipeline.js', '/js/follow-ups.js',
    '/js/imports.js', '/js/settings.js', '/assets/logo.svg',
  ];
  for (const path of paths) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 200, `${path} should return 200`);
  }
  const html = await (await fetch(`${baseUrl}/index.html`)).text();
  assert.match(html, /RAYAATTA|Rayaatta/);
});

test('security headers are present and unknown API routes return 404 JSON', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.ok(res.headers.get('content-security-policy'));
  assert.equal(res.headers.get('x-powered-by'), null);
  const nf = await request('/api/does-not-exist');
  assert.equal(nf.status, 404);
  assert.equal(nf.json.error.code, 'NOT_FOUND');
});

test('POST /api/leads validates input before touching the database', async () => {
  currentFake = createFakeSupabase({ leads: [] });
  const { status, json } = await request('/api/leads', {
    method: 'POST',
    body: { business_name: '', category: '', area: '', email: 'bad', website_url: 'ftp://nope' },
  });
  assert.equal(status, 400);
  assert.equal(json.error.code, 'VALIDATION_ERROR');
  assert.ok(json.error.details.fields.business_name);
  assert.ok(json.error.details.fields.email);
  assert.equal(currentFake.rows.leads.length, 0);
});

test('POST /api/leads creates a lead with server-computed score and server owner id', async () => {
  currentFake = createFakeSupabase({
    leads: [],
    lead_activities: [],
    google_place_refs: [],
    icp_profiles: [{
      id: 'icp-1', owner_id: OWNER, profile_name: 'Test ICP', industries: ['Pharmacies'],
      locations: ['Ntinda'], target_conditions: [], target_services: ['business_website'],
      target_business_types: [], updated_at: new Date().toISOString(),
    }],
  });
  const { status, json } = await request('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Test Pharmacy',
      category: 'Pharmacies',
      area: 'Ntinda',
      phone: '+256700000000',
      website_status: 'no_website',
      verified_at: '2026-12-01T10:00:00.000Z',
      website_assessment: { mobile_usability: true },
      owner_id: 'attacker-id',
      opportunity_score: 100,
      score_reasons: { total: 100 },
    },
  });
  assert.equal(status, 201);
  assert.equal(json.data.owner_id, OWNER);
  assert.equal(json.data.opportunity_score, 60); // 30 no website + 20 mobile + 10 ICP fit
  assert.equal(json.data.score_reasons.total, 60);
  assert.ok(json.data.sales_intelligence?.dimensions?.buying_intent);
  assert.equal(currentFake.rows.leads.length, 1);
  assert.ok(currentFake.rows.lead_activities.some((a) => a.activity_type === 'lead_created'));
});

let leadId;
test('duplicate detection warns and requires explicit confirmation (never auto-merges)', async () => {
  // Reuse the fake from the previous test by setting a fresh one with the same lead.
  currentFake = createFakeSupabase({
    leads: [{
      id: '55555555-5555-4555-8555-555555555555', owner_id: OWNER, business_name: 'Test Pharmacy',
      category: 'Pharmacies', area: 'Ntinda', stage: 'New', opportunity_score: 60, archived_at: null,
    }],
    lead_activities: [],
    icp_profiles: [],
  });
  const dup = await request('/api/leads', {
    method: 'POST',
    body: { business_name: '  TEST   pharmacy ', category: 'Pharmacies', area: 'Ntinda' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'DUPLICATE_WARNING');
  assert.equal(dup.json.error.details.duplicates.length, 1);
  assert.equal(currentFake.rows.leads.length, 1);

  const confirmed = await request('/api/leads', {
    method: 'POST',
    body: { business_name: 'Test Pharmacy', category: 'Pharmacies', area: 'Ntinda', confirm_duplicate: true },
  });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.json.duplicate_warnings.length, 1);
  leadId = confirmed.json.data.id;
});

test('lead listing, detail, stage update and activity history work', async () => {
  const list = await request('/api/leads?page=1&page_size=10');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 2);
  assert.ok(list.json.pagination.total === 2);
  assert.ok(list.json.data.every((lead) => lead.sales_intelligence?.dimensions?.icp_fit), 'lead list should include fresh sales intelligence');

  const detail = await request(`/api/leads/${leadId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.lead.id, leadId);
  assert.ok(Array.isArray(detail.json.data.activities));

  const patch = await request(`/api/leads/${leadId}`, { method: 'PATCH', body: { stage: 'Researching' } });
  assert.equal(patch.status, 200);
  assert.equal(patch.json.data.stage, 'Researching');
  assert.ok(currentFake.rows.lead_activities.some((a) => a.activity_type === 'stage_change' && a.lead_id === leadId));

  const emptyPatch = await request(`/api/leads/${leadId}`, { method: 'PATCH', body: {} });
  assert.equal(emptyPatch.status, 400);
});

test('ownership is enforced: another user\'s lead returns 404', async () => {
  currentFake = createFakeSupabase({
    leads: [{ id: OTHER_LEAD_ID, owner_id: OTHER_OWNER, business_name: 'Not Mine', category: 'Clinics', area: 'Kololo', stage: 'New' }],
  });
  const res = await request(`/api/leads/${OTHER_LEAD_ID}`);
  assert.equal(res.status, 404);
  assert.equal(res.json.error.code, 'LEAD_NOT_FOUND');
});

test('follow-ups: create, block for Do Not Contact, complete, and summary', async () => {
  currentFake = createFakeSupabase({
    leads: [
      { id: leadId, owner_id: OWNER, business_name: 'Test Pharmacy', category: 'Pharmacies', area: 'Ntinda', stage: 'Researching', do_not_contact: false, archived_at: null },
      { id: DNC_LEAD_ID, owner_id: OWNER, business_name: 'No Contact Ltd', category: 'Clinics', area: 'Kololo', stage: 'Do Not Contact', do_not_contact: true, archived_at: null },
    ],
    lead_activities: [],
    follow_up_tasks: [],
  });
  const future = new Date(Date.now() + 86400000).toISOString();
  const created = await request('/api/follow-ups', {
    method: 'POST',
    body: { lead_id: leadId, title: 'Call owner', due_at: future, notes: 'Ask about website' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.status, 'pending');

  const blocked = await request('/api/follow-ups', {
    method: 'POST',
    body: { lead_id: DNC_LEAD_ID, title: 'Should fail', due_at: future },
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.error.code, 'DO_NOT_CONTACT');

  const list = await request('/api/follow-ups');
  assert.equal(list.status, 200);
  assert.equal(list.json.groups.upcoming.length, 1);
  assert.equal(list.json.data[0].lead_name, 'Test Pharmacy');

  const completed = await request(`/api/follow-ups/${created.json.data.id}`, {
    method: 'PATCH',
    body: { status: 'completed' },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.data.status, 'completed');
  assert.ok(completed.json.data.completed_at);

  const summary = await request('/api/follow-ups?summary=1');
  assert.equal(summary.status, 200);
  assert.equal(summary.json.data.counts.completed, 1);
});

test('outreach drafts use template fallback and are refused for Do Not Contact leads', async () => {
  currentFake = createFakeSupabase({
    leads: [
      {
        id: leadId, owner_id: OWNER, business_name: 'Test Pharmacy', category: 'Pharmacies', area: 'Ntinda',
        phone: '+256700000000', website_status: 'no_website', verified_at: '2026-12-01T10:00:00.000Z',
        website_assessment: {}, stage: 'Researching', do_not_contact: false, notes: null,
      },
      { id: DNC_LEAD_ID, owner_id: OWNER, business_name: 'No Contact Ltd', category: 'Clinics', area: 'Kololo', stage: 'Do Not Contact', do_not_contact: true },
    ],
    lead_activities: [],
    icp_profiles: [],
  });

  const draft = await request(`/api/leads/${leadId}/outreach-draft`, { method: 'POST', body: {} });
  assert.equal(draft.status, 200);
  assert.equal(draft.json.data.provider, 'template');
  assert.ok(draft.json.data.drafts.whatsapp_initial);
  assert.ok(draft.json.data.drafts.email_professional.startsWith('Subject:'));
  assert.ok(currentFake.rows.lead_activities.some((a) => a.activity_type === 'outreach_draft'));

  const dncDraft = await request(`/api/leads/${DNC_LEAD_ID}/outreach-draft`, { method: 'POST', body: {} });
  assert.equal(dncDraft.status, 403);
  assert.equal(dncDraft.json.error.code, 'DO_NOT_CONTACT');
});

test('suppress endpoint sets Do Not Contact flag and stage', async () => {
  currentFake = createFakeSupabase({
    leads: [{
      id: leadId, owner_id: OWNER, business_name: 'Test Pharmacy', category: 'Pharmacies', area: 'Ntinda',
      stage: 'Researching', do_not_contact: false, opportunity_score: 30, website_status: 'no_website', archived_at: null,
    }],
    lead_activities: [],
  });
  const res = await request(`/api/leads/${leadId}/suppress`, { method: 'POST', body: { reason: 'Asked not to be contacted' } });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.do_not_contact, true);
  assert.equal(res.json.data.stage, 'Do Not Contact');
});

test('nested activity routes log contact history and update last contact', async () => {
  currentFake = createFakeSupabase({
    leads: [{
      id: leadId, owner_id: OWNER, business_name: 'Test Pharmacy', category: 'Pharmacies', area: 'Ntinda',
      stage: 'Contacted', do_not_contact: false, archived_at: null, last_contact_at: null,
    }],
    lead_activities: [],
  });
  const created = await request(`/api/leads/${leadId}/activities`, {
    method: 'POST',
    body: { activity_type: 'call', description: 'Spoke to the owner about a website.' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.activity_type, 'call');
  assert.ok(currentFake.rows.leads[0].last_contact_at);
  const list = await request(`/api/leads/${leadId}/activities`);
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 1);
});

test('CSV import preview endpoint validates and reports without writing', async () => {
  currentFake = createFakeSupabase({ leads: [], lead_activities: [], import_batches: [] });
  const preview = await request('/api/leads/import', {
    method: 'POST',
    body: {
      file_name: 'preview.csv',
      source_description: 'unit test',
      mode: 'preview',
      csv_text: 'business_name,category,area\nAlpha Shop,Boutiques,Ntinda\n',
    },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.data.valid_count, 1);
  assert.equal(currentFake.rows.leads.length, 0);
  const commit = await request('/api/leads/import', {
    method: 'POST',
    body: {
      file_name: 'preview.csv',
      source_description: 'unit test',
      mode: 'commit',
      csv_text: 'business_name,category,area\nAlpha Shop,Boutiques,Ntinda\n',
    },
  });
  assert.equal(commit.status, 201);
  assert.equal(commit.json.data.imported_count, 1);
  const history = await request('/api/imports');
  assert.equal(history.status, 200);
  assert.equal(history.json.data.length, 1);
});

test('discovery returns setup error when Google Places is not configured', async () => {
  currentFake = createFakeSupabase({ icp_profiles: [] });
  const res = await request('/api/discovery/search', {
    method: 'POST',
    body: { category: 'Pharmacies', location: 'Ntinda' },
  });
  assert.equal(res.status, 503);
  assert.equal(res.json.error.code, 'DISCOVERY_NOT_CONFIGURED');
});

test('ICP endpoints validate and persist profiles', async () => {
  currentFake = createFakeSupabase({ icp_profiles: [] });
  const bad = await request('/api/icp', { method: 'POST', body: { profile_name: 'X', target_services: ['not_a_service'] } });
  assert.equal(bad.status, 400);
  const good = await request('/api/icp', {
    method: 'POST',
    body: {
      profile_name: 'Kampala Pharmacies', industries: ['Pharmacies'], locations: ['Ntinda'],
      target_services: ['business_website'], target_conditions: ['no_website'], target_business_types: ['small'],
    },
  });
  assert.equal(good.status, 201);
  assert.equal(good.json.data.owner_id, OWNER);
  const list = await request('/api/icp');
  assert.equal(list.json.data.length, 1);
  const patched = await request(`/api/icp/${good.json.data.id}`, { method: 'PATCH', body: { locations: ['Kololo'] } });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.json.data.locations, ['Kololo']);
});


test('website audit route requires a saved public website URL', async () => {
  const websiteLeadId = '77777777-7777-4777-8777-777777777777';
  currentFake = createFakeSupabase({
    leads: [{
      id: websiteLeadId, owner_id: OWNER, business_name: 'Website Missing Clinic',
      category: 'Clinics', area: 'Kampala', website_url: null, stage: 'New',
    }],
    lead_activities: [],
    icp_profiles: [],
  });
  const result = await request(`/api/leads/${websiteLeadId}/website-audit`, { method: 'POST', body: {} });
  assert.equal(result.status, 400);
  assert.equal(result.json.error.code, 'WEBSITE_URL_REQUIRED');
  assert.equal(currentFake.rows.leads[0].website_audit, undefined);
});

test('sales feedback API validates outcomes, updates stages and exposes owner-scoped learning summary', async () => {
  const feedbackLeadId = '66666666-6666-4666-8666-666666666666';
  currentFake = createFakeSupabase({
    leads: [{
      id: feedbackLeadId, owner_id: OWNER, business_name: 'Ntinda Dental', category: 'Clinics',
      area: 'Ntinda', source_type: 'google_places', stage: 'Contacted', archived_at: null,
    }],
    lead_feedback: [],
    lead_activities: [],
  });

  const invalid = await request(`/api/leads/${feedbackLeadId}/feedback`, {
    method: 'POST', body: { outcome: 'maybe' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error.code, 'VALIDATION_ERROR');

  const saved = await request(`/api/leads/${feedbackLeadId}/feedback`, {
    method: 'POST', body: { outcome: 'meeting_booked', channel: 'whatsapp', reason: 'Asked for a meeting', notes: 'Follow up next week' },
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.json.data.label, 'Meeting booked');
  assert.equal(currentFake.rows.leads[0].stage, 'Interested');
  assert.equal(currentFake.rows.lead_feedback.length, 1);

  const summary = await request('/api/intelligence/feedback-summary');
  assert.equal(summary.status, 200);
  assert.equal(summary.json.data.sample_size, 1);
  assert.equal(summary.json.data.positive_outcomes, 1);
  assert.equal(summary.json.data.by_category[0].name, 'Clinics');
});
