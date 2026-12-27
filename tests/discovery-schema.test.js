import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { createFakeSupabase } from './helpers/fake-supabase.js';

// Mock-only tests for migration 002 API surface: discovery presets, saved
// discovery searches, and lead source/qualification metadata.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';
const OTHER_PRESET_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_SEARCH_ID = '55555555-5555-4555-8555-555555555555';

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

async function request(p, { method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json };
}

test('GET /api/discovery/presets returns built-in presets, criteria and owner custom presets', async () => {
  currentFake = createFakeSupabase({
    discovery_presets: [{
      id: '66666666-6666-4666-8666-666666666666', owner_id: OWNER, name: 'My Pharmacies',
      category: 'Pharmacies', location: 'Ntinda', keywords: ['pharmacy'],
      qualification_rules: {}, is_active: true, updated_at: new Date().toISOString(),
    }],
  });
  const res = await request('/api/discovery/presets');
  assert.equal(res.status, 200);
  const { presets, qualification_criteria } = res.json.data;
  assert.ok(presets.some((p) => p.built_in === true && p.id === 'pharmacies--ntinda'));
  assert.ok(presets.some((p) => p.built_in === false && p.name === 'My Pharmacies'));
  assert.ok(presets.find((p) => p.id === 'pharmacies--ntinda').query.includes('Ntinda'));
  assert.ok(qualification_criteria.length > 0);

  const filtered = await request('/api/discovery/presets?category=Pharmacies&location=Ntinda');
  assert.equal(filtered.status, 200);
  assert.ok(filtered.json.data.presets.every((p) => p.category === 'Pharmacies' && p.location === 'Ntinda'));
});

test('custom discovery presets validate input, enforce ownership and CRUD', async () => {
  currentFake = createFakeSupabase({
    discovery_presets: [{
      id: OTHER_PRESET_ID, owner_id: OTHER_OWNER, name: 'Not Mine',
      category: 'Clinics', location: 'Kololo', keywords: [], qualification_rules: {},
      is_active: true, updated_at: new Date().toISOString(),
    }],
  });
  const bad = await request('/api/discovery/presets', { method: 'POST', body: { name: '', category: '' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'VALIDATION_ERROR');
  assert.ok(bad.json.error.details.fields.name);
  assert.ok(bad.json.error.details.fields.category);

  const created = await request('/api/discovery/presets', {
    method: 'POST',
    body: { name: 'Kampala Clinics', category: 'Clinics', location: 'Bugolobi', keywords: ['clinic'] },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.owner_id, OWNER);
  assert.equal(created.json.data.built_in, false);
  const id = created.json.data.id;

  const patched = await request(`/api/discovery/presets/${id}`, {
    method: 'PATCH', body: { location: 'Kololo' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.location, 'Kololo');
  assert.ok(patched.json.data.query.includes('Kololo'));

  const otherPatch = await request(`/api/discovery/presets/${OTHER_PRESET_ID}`, {
    method: 'PATCH', body: { location: 'Ntinda' },
  });
  assert.equal(otherPatch.status, 404);
  assert.equal(otherPatch.json.error.code, 'PRESET_NOT_FOUND');

  const otherDelete = await request(`/api/discovery/presets/${OTHER_PRESET_ID}`, { method: 'DELETE' });
  assert.equal(otherDelete.status, 404);

  const removed = await request(`/api/discovery/presets/${id}`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal(currentFake.rows.discovery_presets.filter((p) => p.id === id).length, 0);
});

test('saved discovery searches validate, resolve preset queries, record runs and enforce ownership', async () => {
  currentFake = createFakeSupabase({
    saved_discovery_searches: [{
      id: OTHER_SEARCH_ID, owner_id: OTHER_OWNER, name: 'Other search',
      category: 'Clinics', location: 'Kololo', query: 'Clinics in Kololo, Kampala, Uganda',
      filters: {}, is_pinned: false, updated_at: new Date().toISOString(),
    }],
  });
  const bad = await request('/api/discovery/searches', {
    method: 'POST', body: { name: 'Missing', category: 'Pharmacies', location: 'Ntinda' },
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.error.details.fields.query);

  const unknownPreset = await request('/api/discovery/searches', {
    method: 'POST',
    body: { name: 'Bad preset', category: 'Pharmacies', location: 'Ntinda', preset_id: 'no-such-preset' },
  });
  assert.equal(unknownPreset.status, 400);

  const created = await request('/api/discovery/searches', {
    method: 'POST',
    body: { name: 'Ntinda pharmacies', category: 'Pharmacies', location: 'Ntinda', preset_id: 'pharmacies--ntinda', is_pinned: true },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.owner_id, OWNER);
  assert.equal(created.json.data.query, 'pharmacies in Ntinda, Kampala, Uganda');
  assert.equal(created.json.data.is_pinned, true);
  const id = created.json.data.id;

  const list = await request('/api/discovery/searches');
  assert.equal(list.status, 200);
  assert.equal(list.json.data.length, 1);
  assert.equal(list.json.data[0].id, id);

  const patched = await request(`/api/discovery/searches/${id}`, {
    method: 'PATCH', body: { name: 'Ntinda chemists' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.name, 'Ntinda chemists');

  const runBad = await request(`/api/discovery/searches/${id}/run`, {
    method: 'POST', body: { result_count: -3 },
  });
  assert.equal(runBad.status, 400);

  const run = await request(`/api/discovery/searches/${id}/run`, {
    method: 'POST', body: { result_count: 12 },
  });
  assert.equal(run.status, 200);
  assert.equal(run.json.data.last_result_count, 12);
  assert.ok(run.json.data.last_run_at);

  const otherGet = await request(`/api/discovery/searches/${OTHER_SEARCH_ID}`);
  assert.equal(otherGet.status, 404);
  assert.equal(otherGet.json.error.code, 'SAVED_SEARCH_NOT_FOUND');
  const otherRun = await request(`/api/discovery/searches/${OTHER_SEARCH_ID}/run`, { method: 'POST', body: {} });
  assert.equal(otherRun.status, 404);
  const otherDelete = await request(`/api/discovery/searches/${OTHER_SEARCH_ID}`, { method: 'DELETE' });
  assert.equal(otherDelete.status, 404);

  const removed = await request(`/api/discovery/searches/${id}`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal(currentFake.rows.saved_discovery_searches.filter((s) => s.id === id).length, 0);
});

test('leads store sanitized source metadata and server-computed qualification metadata', async () => {
  currentFake = createFakeSupabase({ leads: [], lead_activities: [], google_place_refs: [], icp_profiles: [] });
  const bad = await request('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Ntinda Chemist', category: 'Pharmacies', area: 'Ntinda',
      qualification_status: 'definitely_maybe',
    },
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.error.details.fields.qualification_status);

  const created = await request('/api/leads', {
    method: 'POST',
    body: {
      business_name: 'Ntinda Chemist',
      category: 'Pharmacies',
      area: 'Ntinda',
      phone: '+256700000001',
      website_status: 'no_website',
      verified_at: '2026-12-01T10:00:00.000Z',
      source_type: 'google_places',
      source_preset_id: 'pharmacies-ntinda',
      source_query: 'Pharmacies in Ntinda, Kampala, Uganda',
      source_metadata: {
        preset_id: 'pharmacies-ntinda',
        preset_name: 'Pharmacies in Ntinda',
        query: 'Pharmacies in Ntinda, Kampala, Uganda',
        place_name: 'Google content that must not be stored',
      },
      qualification_score: 100,
      qualification_status: 'unlikely',
    },
  });
  assert.equal(created.status, 201);
  const lead = created.json.data;
  assert.equal(lead.owner_id, OWNER);
  assert.equal(lead.source_preset_id, 'pharmacies-ntinda');
  assert.equal(lead.source_metadata.preset_id, 'pharmacies-ntinda');
  assert.equal(lead.source_metadata.place_name, undefined);
  // Client-supplied qualification_score is ignored; status override is honoured.
  assert.equal(lead.qualification_status, 'unlikely');
  assert.notEqual(lead.qualification_score, 100);
  assert.ok(lead.qualification_score > 0);
  assert.equal(lead.qualification_reasons.rule_version, '2026-12-v1');
  assert.ok(lead.qualification_updated_at);

  const patched = await request(`/api/leads/${lead.id}`, {
    method: 'PATCH', body: { qualification_status: 'likely_needs_website' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.data.qualification_status, 'likely_needs_website');

  const qualified = await request(`/api/leads/${lead.id}/qualify`, { method: 'POST', body: {} });
  assert.equal(qualified.status, 200);
  assert.equal(qualified.json.data.lead.qualification_status, 'likely_needs_website');
  assert.ok(qualified.json.data.qualification.reasons.some((r) => r.key === 'no_website_verified'));

  const badQualify = await request(`/api/leads/${lead.id}/qualify`, {
    method: 'POST', body: { qualification_status: 'nope' },
  });
  assert.equal(badQualify.status, 400);
});

test('migration 002 adds discovery/qualification tables and columns without rewriting 001', () => {
  const migrationsDir = path.resolve(__dirname, '..', 'supabase', 'migrations');
  const initial = fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8');
  const upgrade = fs.readFileSync(path.join(migrationsDir, '002_discovery_qualification_upgrades.sql'), 'utf8');

  assert.match(initial, /create table if not exists public\.leads/);
  assert.doesNotMatch(initial, /saved_discovery_searches/);

  assert.match(upgrade, /alter table public\.leads/);
  for (const col of ['source_preset_id', 'source_query', 'source_metadata', 'qualification_status', 'qualification_score', 'qualification_reasons', 'qualification_updated_at']) {
    assert.match(upgrade, new RegExp(col));
  }
  assert.match(upgrade, /create table if not exists public\.discovery_presets/);
  assert.match(upgrade, /create table if not exists public\.saved_discovery_searches/);
  assert.match(upgrade, /alter table public\.discovery_presets enable row level security/);
  assert.match(upgrade, /alter table public\.saved_discovery_searches enable row level security/);
  assert.match(upgrade, /owner_id = auth\.uid\(\)/);
  assert.match(upgrade, /revoke all on public\.discovery_presets from anon/);
});
