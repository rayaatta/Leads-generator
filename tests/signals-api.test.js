import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createJsonStore } from '../src/database/json-store.js';

// Route-level integration tests using the real local JSON store (isolated
// temp file) and a stub auth middleware. No real credentials, no live network.

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-signals-'));
const store = createJsonStore(path.join(tmpDir, 'db.json'));

const app = createApp({
  store,
  enableRateLimit: false,
  authMiddleware: (req, _res, next) => {
    req.user = { id: OWNER, email: 'owner@example.com' };
    req.supabase = store;
    next();
  },
});

const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const realFetch = globalThis.fetch;

async function request(p, { method = 'GET', body } = {}) {
  const res = await realFetch(`${baseUrl}${p}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-json */ }
  return { status: res.status, json };
}

test('POST /api/capture requires auth when no session is present', async () => {
  const unauthApp = createApp({ store, enableRateLimit: false });
  const s = await new Promise((resolve) => {
    const srv = unauthApp.listen(0, () => resolve(srv));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${s.address().port}/api/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'need a website' }),
    });
    assert.equal(res.status, 401);
  } finally {
    await new Promise((resolve) => s.close(resolve));
  }
});

test('POST /api/capture raw text extracts Uganda contacts and scores intent', async () => {
  const { status, json } = await request('/api/capture', {
    method: 'POST',
    body: {
      text: 'Need a website for my clinic in Kampala. Call +256 772 123456 or WhatsApp wa.me/256772123456. Email hello@clinic.example',
      source_url: 'https://facebook.com/groups/uganda/123',
      source_type: 'quick_capture',
    },
  });
  assert.equal(status, 201);
  assert.ok(json.data.id);
  assert.equal(json.data.source_type, 'quick_capture');
  assert.equal(json.data.status, 'new');
  assert.equal(json.data.source_url, 'https://facebook.com/groups/uganda/123');
  assert.ok(json.data.contact_hints.phones.includes('+256772123456'));
  assert.ok(json.data.contact_hints.emails.includes('hello@clinic.example'));
  assert.ok(json.data.contact_hints.whatsapp_links.length >= 1);
  assert.equal(json.data.signal_strength, 'high_intent');
  assert.ok(json.candidate.intent_score >= 70 && json.candidate.intent_score <= 100);
  assert.ok(Array.isArray(json.candidate.intent_reasons) && json.candidate.intent_reasons.length > 0);
  assert.equal(json.candidate.intent_label, 'high_intent');
});

test('POST /api/capture URL fetches public page metadata (fetch mocked, no real network)', async () => {
  const originalFetch = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async (url) => {
    called += 1;
    assert.equal(url, 'http://93.184.216.34/listing');
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      text: async () => `<html><head><title>Ntinda Dental Clinic</title>
        <meta name="description" content="Family dental clinic in Ntinda, Kampala. Looking for a website."></head>
        <body><a href="tel:+256700111222">Call</a><a href="mailto:info@ntindadental.example">Email</a></body></html>`,
    };
  };
  try {
    const { status, json } = await request('/api/capture', {
      method: 'POST',
      body: { url: 'http://93.184.216.34/listing' },
    });
    assert.equal(status, 201);
    assert.equal(called, 1);
    assert.equal(json.data.title, 'Ntinda Dental Clinic');
    assert.equal(json.fetch.fetched, true);
    assert.ok(json.data.contact_hints.phones.includes('+256700111222'));
    assert.ok(json.data.contact_hints.emails.includes('info@ntindadental.example'));
    assert.equal(json.data.website_url, 'http://93.184.216.34/listing');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/capture rejects invalid input and SSRF targets', async () => {
  const empty = await request('/api/capture', { method: 'POST', body: {} });
  assert.equal(empty.status, 400);
  assert.ok(empty.json.error);

  const badScheme = await request('/api/capture', { method: 'POST', body: { url: 'javascript:alert(1)' } });
  assert.equal(badScheme.status, 400);

  const badSource = await request('/api/capture', {
    method: 'POST',
    body: { text: 'hello', source_type: 'not-a-source' },
  });
  assert.equal(badSource.status, 400);

  const ssrf = await request('/api/capture', {
    method: 'POST',
    body: { url: 'http://169.254.169.254/latest/meta-data/' },
  });
  assert.equal(ssrf.status, 400);

  const gated = await request('/api/capture', {
    method: 'POST',
    body: { url: 'https://www.facebook.com/groups/123/posts/456' },
  });
  assert.equal(gated.status, 400);
  assert.match(gated.json.error.message, /Gated social platforms/i);
});

test('signals list/get enforce ownership and filters', async () => {
  const own = await store.from('lead_signals').insert({
    owner_id: OWNER, source_type: 'manual', source_name: 'test', title: 'Own signal',
    signal_strength: 'medium_intent', status: 'new',
  }).select('*').single();
  const other = await store.from('lead_signals').insert({
    owner_id: OTHER_OWNER, source_type: 'manual', source_name: 'test', title: 'Other owner signal',
    signal_strength: 'high_intent', status: 'new',
  }).select('*').single();

  const list = await request('/api/signals');
  assert.equal(list.status, 200);
  const ids = list.json.data.map((s) => s.id);
  assert.ok(ids.includes(own.data.id));
  assert.equal(ids.includes(other.data.id), false);

  const otherGet = await request(`/api/signals/${other.data.id}`);
  assert.equal(otherGet.status, 404);

  const badFilter = await request('/api/signals?status=bogus');
  assert.equal(badFilter.status, 400);

  const filtered = await request('/api/signals?signal_strength=medium_intent&status=new');
  assert.equal(filtered.status, 200);
  assert.ok(filtered.json.data.every((s) => s.signal_strength === 'medium_intent' && s.status === 'new'));

  const badId = await request('/api/signals/not-a-uuid');
  assert.equal(badId.status, 400);
});

test('POST /api/signals/:id/dismiss stores reason and not-a-fit alias works', async () => {
  const created = await store.from('lead_signals').insert({
    owner_id: OWNER, source_type: 'quick_capture', source_name: 'test', title: 'Dismiss me',
    signal_strength: 'medium_intent', status: 'new',
  }).select('*').single();

  const dismissed = await request(`/api/signals/${created.data.id}/dismiss`, {
    method: 'POST',
    body: { reason: 'Has good website' },
  });
  assert.equal(dismissed.status, 200);
  assert.equal(dismissed.json.data.status, 'dismissed');
  assert.equal(dismissed.json.data.dismiss_reason, 'Has good website');

  const created2 = await store.from('lead_signals').insert({
    owner_id: OWNER, source_type: 'quick_capture', source_name: 'test', title: 'Not a fit me',
    signal_strength: 'medium_intent', status: 'new',
  }).select('*').single();
  const notFit = await request(`/api/signals/${created2.data.id}/not-a-fit`, {
    method: 'POST',
    body: { reason: 'Outside Uganda' },
  });
  assert.equal(notFit.status, 200);
  assert.equal(notFit.json.data.status, 'dismissed');
  assert.equal(notFit.json.data.dismiss_reason, 'Outside Uganda');
});

test('POST /api/signals/:id/add-to-crm creates a lead, links it and blocks duplicates', async () => {
  const created = await store.from('lead_signals').insert({
    owner_id: OWNER,
    source_type: 'quick_capture',
    source_name: 'Facebook group',
    source_url: 'https://facebook.com/groups/uganda/posts/1',
    title: 'Mirembe Dental Clinic',
    snippet: 'Looking for a web designer in Kampala for my clinic. Call +256772999888',
    contact_hints: { phones: ['+256772999888'], emails: ['mirembe@clinic.example'], whatsapp_links: [] },
    signal_strength: 'high_intent',
    status: 'new',
  }).select('*').single();

  const added = await request(`/api/signals/${created.data.id}/add-to-crm`, {
    method: 'POST',
    body: { business_name: 'Mirembe Dental Clinic', category: 'Clinics', area: 'Ntinda' },
  });
  assert.equal(added.status, 201);
  assert.equal(added.json.data.lead.business_name, 'Mirembe Dental Clinic');
  assert.equal(added.json.data.lead.phone, '+256772999888');
  assert.equal(added.json.data.lead.email, 'mirembe@clinic.example');
  assert.equal(added.json.data.lead.source_type, 'quick_capture');
  assert.equal(added.json.data.lead.source_url, 'https://facebook.com/groups/uganda/posts/1');
  assert.ok(added.json.data.lead.intent_signal.includes('Looking for a web designer'));
  assert.ok(added.json.data.lead.intent_score >= 50);
  assert.equal(added.json.data.signal.status, 'saved');
  assert.equal(added.json.data.signal.lead_id, added.json.data.lead.id);

  const again = await request(`/api/signals/${created.data.id}/add-to-crm`, {
    method: 'POST',
    body: {},
  });
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'SIGNAL_ALREADY_ADDED');

  // A different signal for the same business should trigger duplicate warning.
  const second = await store.from('lead_signals').insert({
    owner_id: OWNER, source_type: 'quick_capture', source_name: 'test', title: 'Mirembe Dental Clinic',
    contact_hints: { phones: ['+256772999888'], emails: [], whatsapp_links: [] },
    signal_strength: 'high_intent', status: 'new',
  }).select('*').single();
  const dup = await request(`/api/signals/${second.data.id}/add-to-crm`, {
    method: 'POST',
    body: { business_name: 'Mirembe Dental Clinic', category: 'Clinics', area: 'Ntinda' },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error.code, 'DUPLICATE_WARNING');
});
