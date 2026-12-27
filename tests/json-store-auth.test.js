import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createJsonStore } from '../src/database/json-store.js';
import { hashPassword, verifyPassword } from '../src/services/auth/auth-service.js';

// End-to-end tests against the real local JSON store and local auth — no
// Supabase, no mocks, and no external network calls. Each test run uses an
// isolated temporary data file so it never touches data/db.json.

let tmpDir;
let dataFile;
let store;
let server;
let baseUrl;
let cookie = '';

async function req(p, { method = 'GET', body, withCookie = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (withCookie && cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const pair = setCookie.split(';')[0];
    if (pair.endsWith('=')) cookie = '';
    else cookie = pair;
  }
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-leads-test-'));
  dataFile = path.join(tmpDir, 'db.json');
  store = createJsonStore(dataFile);
  const app = createApp({ store, enableRateLimit: false });
  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('JSON store auto-creates a well-structured empty data file with all collections', () => {
  assert.equal(fs.existsSync(dataFile), true);
  const raw = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(raw.schema_version, 1);
  assert.ok(raw.meta.updated_at);
  for (const table of [
    'users', 'sessions', 'leads', 'lead_activities', 'follow_up_tasks',
    'google_place_refs', 'import_batches', 'icp_profiles',
    'discovery_presets', 'saved_discovery_searches',
    'lead_signals', 'agent_runs', 'agent_settings',
  ]) {
    assert.ok(Array.isArray(raw.tables[table]), `${table} should be an array`);
    assert.equal(raw.tables[table].length, 0);
  }
});

test('password hashing uses scrypt with random salt and verifies correctly', () => {
  const a = hashPassword('correct horse battery');
  const b = hashPassword('correct horse battery');
  assert.notEqual(a, b);
  assert.match(a, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.equal(verifyPassword('correct horse battery', a), true);
  assert.equal(verifyPassword('wrong password', a), false);
  assert.equal(verifyPassword('anything', 'not-a-hash'), false);
});

test('signup, session cookie, /me and logout work without Supabase', async () => {
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: { name: 'Local Owner', email: 'owner@example.com', password: 'password123' },
    withCookie: false,
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.json.data.user.email, 'owner@example.com');
  assert.equal(signup.json.data.user.name, 'Local Owner');
  assert.equal('password_hash' in signup.json.data.user, false);
  assert.ok(cookie.startsWith('rayaatta_session='));

  const me = await req('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.json.data.user.name, 'Local Owner');

  const duplicate = await req('/api/auth/signup', {
    method: 'POST',
    body: { name: 'Second', email: 'owner@example.com', password: 'password123' },
    withCookie: false,
  });
  assert.equal(duplicate.status, 400);
  assert.equal(duplicate.json.error.code, 'SIGNUP_FAILED');

  const saved = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(saved.tables.users.length, 1);
  assert.match(saved.tables.users[0].password_hash, /^scrypt\$/);
  assert.equal(saved.tables.sessions.length, 1);
  assert.notEqual(saved.tables.sessions[0].token_hash, cookie.split('=')[1]);
  assert.equal(JSON.stringify(saved).includes('password123'), false);

  const logout = await req('/api/auth/logout', { method: 'POST', body: {} });
  assert.equal(logout.status, 200);
  const meAfter = await req('/api/auth/me', { withCookie: false });
  assert.equal(meAfter.status, 401);
});

test('login rejects wrong password and succeeds with correct credentials', async () => {
  const bad = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@example.com', password: 'wrong-password' },
    withCookie: false,
  });
  assert.equal(bad.status, 401);
  assert.equal(bad.json.error.code, 'INVALID_CREDENTIALS');

  const good = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@example.com', password: 'password123' },
    withCookie: false,
  });
  assert.equal(good.status, 200);
  assert.ok(cookie.startsWith('rayaatta_session='));
});

async function loginAsOwner() {
  const res = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'owner@example.com', password: 'password123' },
    withCookie: false,
  });
  assert.equal(res.status, 200);
}

test('leads CRUD, duplicate detection, scoring, archive, activities and persistence work', async () => {
  await loginAsOwner();
  const empty = await req('/api/leads', { method: 'POST', body: { business_name: '', category: '', area: '' } });
  assert.equal(empty.status, 400);

  const created = await req('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Ntinda Test Pharmacy', category: 'Pharmacies', area: 'Ntinda',
      phone: '+256700111222', website_status: 'no_website',
      verified_at: '2026-12-01T10:00:00.000Z',
      website_assessment: { mobile_usability: true },
      owner_id: 'attacker', opportunity_score: 100,
    },
  });
  assert.equal(created.status, 201);
  const lead = created.json.data;
  assert.equal(lead.opportunity_score, 60);
  assert.notEqual(lead.owner_id, 'attacker');
  assert.ok(lead.id);

  const dup = await req('/api/leads', {
    method: 'POST',
    body: { business_name: '  ntinda test pharmacy ', category: 'Pharmacies', area: 'Ntinda' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'DUPLICATE_WARNING');

  const confirmed = await req('/api/leads', {
    method: 'POST',
    body: { business_name: 'Ntinda Test Pharmacy', category: 'Pharmacies', area: 'Ntinda', confirm_duplicate: true },
  });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.json.duplicate_warnings.length, 1);

  const list = await req('/api/leads?search=ntinda&sort=score&order=desc');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 2);
  assert.equal(list.json.data[0].id, lead.id);

  const patched = await req(`/api/leads/${lead.id}`, { method: 'PATCH', body: { stage: 'Researching', notes: 'Updated note' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.stage, 'Researching');

  const activity = await req(`/api/leads/${lead.id}/activities`, {
    method: 'POST',
    body: { activity_type: 'call', description: 'Called the owner.' },
  });
  assert.equal(activity.status, 201);

  const detail = await req(`/api/leads/${lead.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.data.activities.length, 3); // created + updated + call
  assert.ok(detail.json.data.lead.last_contact_at);

  const archived = await req(`/api/leads/${lead.id}/archive`, { method: 'POST', body: {} });
  assert.equal(archived.status, 200);
  assert.ok(archived.json.data.archived_at);
  const activeList = await req('/api/leads');
  assert.equal(activeList.json.data.some((l) => l.id === lead.id), false);
  const restored = await req(`/api/leads/${lead.id}/restore`, { method: 'POST', body: {} });
  assert.equal(restored.json.data.archived_at, null);

  // Reopen the same JSON file with a fresh store instance to prove persistence.
  const reopened = createJsonStore(dataFile);
  const { data: persisted } = await reopened.from('leads').select('*').eq('id', lead.id).maybeSingle();
  assert.equal(persisted.notes, 'Updated note');
  assert.equal(persisted.opportunity_score, 60);
});

test('CSV import preview/commit and import history persist in JSON', async () => {
  await loginAsOwner();
  const csv = 'business_name,category,area,phone\nAlpha Test Shop,Boutiques,Ntinda,0700111999\n';
  const preview = await req('/api/leads/import', {
    method: 'POST',
    body: { file_name: 'test.csv', mode: 'preview', csv_text: csv },
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.data.valid_count, 1);

  const commit = await req('/api/leads/import', {
    method: 'POST',
    body: { file_name: 'test.csv', mode: 'commit', csv_text: csv },
  });
  assert.equal(commit.status, 201);
  assert.equal(commit.json.data.imported_count, 1);

  const history = await req('/api/imports');
  assert.equal(history.status, 200);
  assert.equal(history.json.data.length, 1);
  assert.equal(history.json.data[0].rows_imported, 1);
});

test('follow-ups, DNC blocking, outreach fallback and suppress work on JSON store', async () => {
  await loginAsOwner();
  const leadRes = await req('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Kololo Test Clinic', category: 'Clinics', area: 'Kololo',
      phone: '+256700222333', website_status: 'no_website',
      verified_at: '2026-12-02T10:00:00.000Z', website_assessment: {},
    },
  });
  assert.equal(leadRes.status, 201);
  const leadId = leadRes.json.data.id;

  const future = new Date(Date.now() + 86400000).toISOString();
  const fu = await req('/api/follow-ups', {
    method: 'POST',
    body: { lead_id: leadId, title: 'Call clinic', due_at: future },
  });
  assert.equal(fu.status, 201);
  const completed = await req(`/api/follow-ups/${fu.json.data.id}`, {
    method: 'PATCH', body: { status: 'completed' },
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.json.data.status, 'completed');

  const draft = await req(`/api/leads/${leadId}/outreach-draft`, { method: 'POST', body: {} });
  assert.equal(draft.status, 200);
  assert.equal(draft.json.data.provider, 'template');
  assert.ok(draft.json.data.drafts.whatsapp_initial);

  const suppressed = await req(`/api/leads/${leadId}/suppress`, {
    method: 'POST', body: { reason: 'Asked not to be contacted' },
  });
  assert.equal(suppressed.status, 200);
  assert.equal(suppressed.json.data.do_not_contact, true);
  assert.equal(suppressed.json.data.stage, 'Do Not Contact');

  const blockedFollowUp = await req('/api/follow-ups', {
    method: 'POST',
    body: { lead_id: leadId, title: 'Should be blocked', due_at: future },
  });
  assert.equal(blockedFollowUp.status, 409);
  assert.equal(blockedFollowUp.json.error.code, 'DO_NOT_CONTACT');

  const blockedDraft = await req(`/api/leads/${leadId}/outreach-draft`, { method: 'POST', body: {} });
  assert.equal(blockedDraft.status, 403);
  assert.equal(blockedDraft.json.error.code, 'DO_NOT_CONTACT');

  const summary = await req('/api/dashboard/summary');
  assert.equal(summary.status, 200);
  assert.ok(summary.json.data.metrics.total_leads >= 3);
});

test('data is owner-scoped: a second local user cannot read the first user\'s leads', async () => {
  await loginAsOwner();
  const firstCookie = cookie;
  const signup2 = await req('/api/auth/signup', {
    method: 'POST',
    body: { name: 'Second Owner', email: 'second@example.com', password: 'password456' },
    withCookie: false,
  });
  assert.equal(signup2.status, 201);
  const secondCookie = cookie;
  const list = await req('/api/leads');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 0);

  // First user still sees their own data.
  cookie = firstCookie;
  const firstList = await req('/api/leads');
  assert.ok(firstList.json.data.length >= 2);
  cookie = secondCookie;

  const storage = await req('/api/storage');
  assert.equal(storage.status, 200);
  assert.equal(storage.json.data.type, 'json-file');
  assert.equal(storage.json.data.exists, true);
  assert.ok(storage.json.data.tables.users >= 2);
});
