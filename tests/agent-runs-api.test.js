import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createJsonStore } from '../src/database/json-store.js';

// API integration tests for /api/agent-runs using the real JSON store on an
// isolated temp file. Source handlers are injected so no live network calls
// are ever made.

const OWNER = '11111111-1111-4111-8111-111111111111';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-agent-'));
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

test('GET and PATCH /api/agent-runs/settings return defaults and validate updates', async () => {
  const initial = await request('/api/agent-runs/settings');
  assert.equal(initial.status, 200);
  assert.equal(initial.json.data.enabled, false);
  assert.equal(initial.json.data.run_time, '08:00');
  assert.equal(initial.json.data.timezone, 'Africa/Nairobi');
  assert.equal(initial.json.data.max_candidates, 25);
  assert.ok(Array.isArray(initial.json.data.sources));

  const updated = await request('/api/agent-runs/settings', {
    method: 'PATCH',
    body: { enabled: true, run_time: '07:30', max_candidates: 10, sources: ['web_search', 'rss_intent'] },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.data.enabled, true);
  assert.equal(updated.json.data.run_time, '07:30');
  assert.equal(updated.json.data.max_candidates, 10);
  assert.deepEqual(updated.json.data.sources, ['web_search', 'rss_intent']);

  const reread = await request('/api/agent-runs/settings');
  assert.equal(reread.json.data.run_time, '07:30');

  for (const bad of [
    { run_time: '25:99' },
    { max_candidates: 0 },
    { max_candidates: 9999 },
    { enabled: 'yes' },
    { sources: ['not-a-source'] },
  ]) {
    const res = await request('/api/agent-runs/settings', { method: 'PATCH', body: bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('POST /api/agent-runs/run-now logs a run, saves signals and dedupes leads/dismissed signals', async () => {
  // Existing lead: should block candidate with the same business name/phone.
  await store.from('leads').insert({
    owner_id: OWNER,
    business_name: 'Kampala Existing Pharmacy',
    category: 'Pharmacies',
    area: 'Kampala',
    phone: '+256700000001',
    website_status: 'not_verified',
  });
  // Dismissed signal: must never be resurfaced.
  await store.from('lead_signals').insert({
    owner_id: OWNER,
    source_type: 'web_search',
    source_name: 'Old run',
    title: 'Dismissed Hotel',
    source_url: 'https://example.com/dismissed-hotel',
    contact_hints: { phones: ['+256700000002'], emails: [], whatsapp_links: [] },
    status: 'dismissed',
    dismiss_reason: 'Has good website',
  });

  app.locals.agentSourceHandlers = {
    async web_search() {
      return {
        candidates: [
          {
            source_type: 'web_search',
            source_name: 'DuckDuckGo',
            source_url: 'https://example.com/result/new-clinic',
            title: 'Ntinda New Clinic',
            snippet: 'Need a website for our clinic in Ntinda, Kampala. Call +256700000003',
            signal_date: new Date(Date.now() - 60000).toISOString(),
            contact_hints: { phones: ['+256700000003'], emails: [], whatsapp_links: [] },
            signal_strength: 'high_intent',
          },
          // Duplicate of existing lead by name/phone.
          {
            source_type: 'web_search',
            source_name: 'DuckDuckGo',
            source_url: 'https://example.com/result/existing',
            title: 'Kampala Existing Pharmacy',
            snippet: 'Pharmacies in Kampala',
            contact_hints: { phones: ['+256700000001'], emails: [], whatsapp_links: [] },
          },
          // Duplicate of dismissed signal.
          {
            source_type: 'web_search',
            source_name: 'DuckDuckGo',
            source_url: 'https://example.com/dismissed-hotel',
            title: 'Dismissed Hotel',
            snippet: 'Hotel in Kampala',
            contact_hints: { phones: ['+256700000002'], emails: [], whatsapp_links: [] },
          },
          // Duplicate within the same run.
          {
            source_type: 'web_search',
            source_name: 'DuckDuckGo',
            source_url: 'https://example.com/result/new-clinic',
            title: 'Ntinda New Clinic',
            snippet: 'Need a website for our clinic in Ntinda, Kampala.',
            contact_hints: { phones: ['+256700000003'], emails: [], whatsapp_links: [] },
          },
        ],
      };
    },
    async rss_intent() {
      return {
        candidates: [
          {
            source_type: 'rss_intent',
            source_name: 'Feed',
            source_url: 'https://example.com/feed/job-1',
            title: 'Entebbe Tour Company',
            snippet: 'Looking for a web developer in Entebbe, Uganda',
            signal_date: new Date(Date.now() - 60000).toISOString(),
            contact_hints: { phones: ['+256700000004'], emails: [], whatsapp_links: [] },
          },
        ],
      };
    },
  };

  const res = await request('/api/agent-runs/run-now', { method: 'POST' });
  assert.equal(res.status, 200);
  const run = res.json.data;
  assert.equal(run.trigger, 'manual');
  assert.equal(run.status, 'completed');
  assert.equal(run.sources_checked, 2);
  assert.equal(run.candidates_found, 2);
  assert.equal(run.duplicates_skipped, 3);
  assert.deepEqual(run.errors, []);
  assert.ok(run.started_at && run.finished_at);

  const signals = (await store.from('lead_signals').select('*').eq('owner_id', OWNER)).data;
  const newTitles = signals.filter((s) => s.status === 'new').map((s) => s.title).sort();
  assert.deepEqual(newTitles, ['Entebbe Tour Company', 'Ntinda New Clinic']);
  assert.equal(signals.some((s) => s.title === 'Dismissed Hotel' && s.status === 'new'), false);

  const runs = await request('/api/agent-runs');
  assert.equal(runs.status, 200);
  assert.ok(runs.json.data.some((r) => r.id === run.id));
});

test('run-now records partial status when a source errors and respects max_candidates', async () => {
  await request('/api/agent-runs/settings', {
    method: 'PATCH',
    body: { max_candidates: 1, sources: ['web_search', 'rss_intent'] },
  });
  app.locals.agentSourceHandlers = {
    async web_search() {
      return {
        candidates: [
          {
            title: 'First Unique Biz',
            source_url: 'https://example.com/a',
            source_type: 'web_search',
            snippet: 'Need a website',
            signal_date: new Date(Date.now() - 60000).toISOString(),
          },
          {
            title: 'Second Unique Biz',
            source_url: 'https://example.com/b',
            source_type: 'web_search',
            snippet: 'Need a website',
            signal_date: new Date(Date.now() - 60000).toISOString(),
          },
        ],
      };
    },
    async rss_intent() {
      throw new Error('feed unavailable');
    },
  };
  const res = await request('/api/agent-runs/run-now', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.status, 'partial');
  assert.equal(res.json.data.candidates_found, 1);
  assert.equal(res.json.data.errors.length, 1);
  assert.match(res.json.data.errors[0], /rss_intent: feed unavailable/);
});
