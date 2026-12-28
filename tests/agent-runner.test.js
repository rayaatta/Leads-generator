import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createJsonStore } from '../src/database/json-store.js';
import {
  defaultAgentSettings,
  getAgentSettings,
  updateAgentSettings,
  runAgent,
  runAgentNow,
  listAgentRuns,
  isRunDue,
  computeNextRun,
  runDueAgents,
  startAgentScheduler,
  stopAgentScheduler,
  parseRunTime,
} from '../src/services/agentRunner.js';

let tmpDir;
let store;
const OWNER = '11111111-1111-4111-8111-111111111111';

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-agent-test-'));
  store = createJsonStore(path.join(tmpDir, 'db.json'));
});

after(() => {
  stopAgentScheduler();
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('agent settings default, update and persist per owner', async () => {
  const defaults = await getAgentSettings(store, OWNER);
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.run_time, '08:00');
  assert.ok(defaults.sources.includes('web_search'));

  const updated = await updateAgentSettings(store, OWNER, {
    enabled: true,
    run_time: '09:30',
    max_candidates: 5,
    sources: ['web_search', 'rss_intent'],
  });
  assert.equal(updated.enabled, true);
  assert.equal(updated.run_time, '09:30');
  assert.equal(updated.max_candidates, 5);

  const loaded = await getAgentSettings(store, OWNER);
  assert.equal(loaded.run_time, '09:30');
  assert.deepEqual(loaded.sources, ['web_search', 'rss_intent']);
  // Reset to disabled for later tests that manage their own settings.
  await updateAgentSettings(store, OWNER, { enabled: false });
});

test('runAgent logs runs, saves signals and dedupes against leads and dismissed signals', async () => {
  const owner = '22222222-2222-4222-8222-222222222222';
  await store.from('leads').insert({
    owner_id: owner,
    business_name: 'Acme Clinic',
    phone: '+256772123456',
    website_url: 'https://acmeclinic.ug',
  });
  await store.from('lead_signals').insert({
    owner_id: owner,
    title: 'Dismissed Salon',
    source_url: 'https://dismissed.example/listing',
    status: 'dismissed',
    dismiss_reason: 'Has good website',
    contact_hints: { phones: [], emails: [], whatsapp_links: [], urls: [] },
  });

  const settings = {
    ...defaultAgentSettings(owner),
    enabled: false,
    sources: ['web_search'],
    max_candidates: 10,
  };

  const candidates = [
    // Duplicate of existing lead by phone.
    {
      source_type: 'web_search',
      title: 'Acme Clinic',
      snippet: 'Need a website in Kampala',
      contact_hints: { phones: ['+256772123456'] },
      source_url: 'https://another.example/acme',
    },
    // Duplicate of dismissed signal by source URL — must never resurface.
    {
      source_type: 'web_search',
      title: 'Dismissed Salon',
      snippet: 'Need a website Kampala',
      source_url: 'https://dismissed.example/listing',
    },
    // New candidate.
    {
      source_type: 'web_search',
      title: 'New Salon Ntinda',
      snippet: 'Looking for a web developer in Kampala. Call 0701234567.',
      signal_date: new Date(Date.now() - 60000).toISOString(),
      source_url: 'https://newsalon.example/post',
      contact_hints: { phones: ['+256701234567'] },
    },
  ];

  const run = await runAgent(store, owner, {
    trigger: 'manual',
    settings,
    sourceHandlers: {
      web_search: async () => ({ candidates, errors: [] }),
    },
  });

  assert.equal(run.status, 'completed');
  assert.equal(run.trigger, 'manual');
  assert.equal(run.sources_checked, 1);
  assert.equal(run.candidates_found, 1);
  assert.equal(run.duplicates_skipped, 2);
  assert.deepEqual(run.errors, []);
  assert.ok(run.finished_at);

  const signals = (await store.from('lead_signals').select('*').eq('owner_id', owner)).data;
  const saved = signals.find((s) => s.title === 'New Salon Ntinda');
  assert.ok(saved, 'new candidate should be saved as a signal');
  assert.equal(saved.status, 'new');
  assert.equal(saved.source_type, 'web_search');
  assert.equal(saved.signal_strength, 'high_intent');
  assert.ok(saved.contact_hints.phones.includes('+256701234567'));

  // A second run with the same candidates should skip everything.
  const second = await runAgent(store, owner, {
    trigger: 'manual',
    settings,
    sourceHandlers: { web_search: async () => ({ candidates }) },
  });
  assert.equal(second.candidates_found, 0);
  assert.equal(second.duplicates_skipped, 3);

  const runs = await listAgentRuns(store, owner);
  assert.equal(runs.length, 2);
});


test('agent enriches a missing-website candidate with a search-derived URL and homepage audit', async () => {
  const owner = '55555555-5555-4555-8555-555555555555';
  const settings = { ...defaultAgentSettings(owner), sources: ['web_search'], max_candidates: 5 };
  const searchHtml = `<html><body>
    <a class="result__a" href="https://casehospital.ug/">Case Hospital | Specialist healthcare in Kampala</a>
    <div class="result__snippet">Official Case Hospital website in Kampala, Uganda.</div>
  </body></html>`;
  const homepageHtml = `<html><head><title>Case Hospital</title></head><body>
    <h1>Case Hospital</h1><p>Specialist healthcare in Kampala.</p>
  </body></html>`;
  const fetchImpl = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'html.duckduckgo.com') {
      return new Response(searchHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (url.hostname === 'casehospital.ug') {
      return new Response(homepageHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    throw new Error(`Unexpected URL in test: ${url.hostname}`);
  };
  const run = await runAgent(store, owner, {
    settings,
    sourceHandlers: {
      web_search: async () => ({ candidates: [{
        source_type: 'google_places',
        title: 'Case Hospital',
        business_name: 'Case Hospital',
        category: 'Hospital',
        area: 'Kampala',
        contact_hints: { phones: ['+256772123456'], emails: [], whatsapp_links: [], urls: [] },
        website_status: 'no_website',
      }] }),
    },
    fetchImpl,
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    enableAutoResearch: true,
  });

  assert.equal(run.candidates_found, 1);
  const saved = (await store.from('lead_signals').select('*').eq('owner_id', owner)).data[0];
  assert.equal(saved.website_url, 'https://casehospital.ug');
  assert.equal(saved.website_lookup.status, 'candidate_found');
  assert.equal(saved.website_lookup.confidence, 'inferred');
  assert.ok(saved.website_audit.rayaatta_sales_hooks.items.some((item) => item.key === 'viewport'));
  assert.equal(saved.website_status, 'active');
  assert.ok(saved.lead_score > 0);
});

test('runAgent respects max_candidates and reports source errors as partial', async () => {
  const owner = '33333333-3333-4333-8333-333333333333';
  const settings = { ...defaultAgentSettings(owner), sources: ['web_search', 'rss_intent'], max_candidates: 2 };
  const makeCandidate = (i) => ({
    source_type: 'web_search',
    title: `Candidate ${i}`,
    snippet: `Need a website in Kampala ${i}`,
    signal_date: new Date(Date.now() - 60000).toISOString(),
    source_url: `https://candidates.example/${i}`,
  });

  const run = await runAgent(store, owner, {
    settings,
    sourceHandlers: {
      web_search: async () => ({ candidates: [makeCandidate(1), makeCandidate(2), makeCandidate(3)] }),
      rss_intent: async () => { throw new Error('feed timeout'); },
    },
  });
  assert.equal(run.status, 'partial');
  assert.equal(run.candidates_found, 2);
  assert.equal(run.sources_checked, 2);
  assert.ok(run.errors.some((e) => /feed timeout/.test(e)));
});

test('runAgentNow triggers a manual run and default handlers do not call live network in tests', async () => {
  const owner = '44444444-4444-4444-8444-444444444444';
  await updateAgentSettings(store, owner, {
    enabled: false,
    sources: ['rss_intent', 'uganda_directory'],
    max_candidates: 5,
  });
  const run = await runAgentNow(store, owner);
  assert.equal(run.trigger, 'manual');
  assert.equal(run.status, 'completed');
  assert.equal(run.candidates_found, 0);
  assert.equal(run.sources_checked, 2);
});

test('EAT run-time scheduling: isRunDue, computeNextRun and parseRunTime', () => {
  assert.deepEqual(parseRunTime('08:15'), { hour: 8, minute: 15, minutes: 495 });
  assert.equal(parseRunTime('25:00'), null);

  const settings = { enabled: true, run_time: '08:00' };
  // 07:59 EAT (04:59 UTC) — not due yet.
  assert.equal(isRunDue(settings, [], new Date('2026-12-23T04:59:00Z')), false);
  // 08:00 EAT (05:00 UTC) — due.
  assert.equal(isRunDue(settings, [], new Date('2026-12-23T05:00:00Z')), true);
  // Same slot already ran today — not due again.
  const ranToday = [{ trigger: 'scheduled', started_at: '2026-12-23T05:01:00Z', status: 'completed' }];
  assert.equal(isRunDue(settings, ranToday, new Date('2026-12-23T09:00:00Z')), false);
  // A manual run does not consume the scheduled slot.
  const manualToday = [{ trigger: 'manual', started_at: '2026-12-23T05:01:00Z', status: 'completed' }];
  assert.equal(isRunDue(settings, manualToday, new Date('2026-12-23T05:30:00Z')), true);
  // Next day is due again.
  assert.equal(isRunDue(settings, ranToday, new Date('2026-12-24T05:00:00Z')), true);
  // Disabled setting is never due.
  assert.equal(isRunDue({ enabled: false, run_time: '08:00' }, [], new Date('2026-12-23T09:00:00Z')), false);

  assert.equal(
    computeNextRun(settings, new Date('2026-12-23T04:00:00Z')).toISOString(),
    '2026-12-23T05:00:00.000Z'
  );
  assert.equal(
    computeNextRun(settings, new Date('2026-12-23T06:00:00Z')).toISOString(),
    '2026-12-24T05:00:00.000Z'
  );
  assert.equal(computeNextRun({ enabled: false, run_time: '08:00' }, new Date()), null);
});

test('runDueAgents runs enabled due owners once and scheduler starts/stops cleanly', async () => {
  const owner = '55555555-5555-4555-8555-555555555555';
  await updateAgentSettings(store, owner, {
    enabled: true,
    run_time: '08:00',
    sources: ['rss_intent'],
    max_candidates: 5,
  });

  const now = new Date('2026-12-23T06:00:00Z'); // 09:00 EAT
  const results = await runDueAgents({ store, now, logger: { warn() {} } });
  const mine = results.find((r) => r.owner_id === owner);
  assert.ok(mine && mine.run, 'due owner should have a scheduled run');
  assert.equal(mine.run.trigger, 'scheduled');
  assert.equal(mine.run.status, 'completed');

  // Same day, same slot: should not run again.
  const second = await runDueAgents({ store, now, logger: { warn() {} } });
  assert.equal(second.some((r) => r.owner_id === owner), false);

  // Disable again and verify scheduler lifecycle helpers.
  await updateAgentSettings(store, owner, { enabled: false });
  const handle = startAgentScheduler({ store, intervalMs: 60000, runOnStart: false, logger: { warn() {} } });
  assert.ok(handle.timer);
  stopAgentScheduler();
  stopAgentScheduler();
});
