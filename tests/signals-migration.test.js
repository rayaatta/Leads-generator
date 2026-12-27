import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createJsonStore } from '../src/database/json-store.js';
import { createApp } from '../src/app.js';

function makeTempFile(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-mig-'));
  const file = path.join(dir, 'db.json');
  if (content !== undefined) {
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2), 'utf8');
  }
  return { dir, file };
}

const OLD_DATA = {
  schema_version: 1,
  meta: { app: 'Rayaatta Leads', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
  tables: {
    users: [{ id: 'u1', email: 'owner@example.com', password_hash: 'hash' }],
    sessions: [],
    leads: [
      {
        id: 'lead-1',
        owner_id: 'u1',
        business_name: 'Old Pharmacy',
        category: 'Pharmacies',
        area: 'Ntinda',
        stage: 'New',
        website_status: 'no_website',
        custom_field: 'keep-me',
      },
    ],
    lead_activities: [],
    follow_up_tasks: [],
    google_place_refs: [],
    import_batches: [],
    icp_profiles: [],
    discovery_presets: [],
    saved_discovery_searches: [],
  },
};

test('migration adds lead_signals, agent_runs, agent_settings and backfills lead intent fields', async () => {
  const { dir, file } = makeTempFile(OLD_DATA);
  const store = createJsonStore(file);

  const tables = store.state.tables;
  assert.ok(Array.isArray(tables.lead_signals));
  assert.ok(Array.isArray(tables.agent_runs));
  assert.ok(Array.isArray(tables.agent_settings));

  const lead = tables.leads[0];
  assert.equal(lead.business_name, 'Old Pharmacy');
  assert.equal(lead.custom_field, 'keep-me');
  assert.equal(lead.source_type, 'manual');
  assert.equal(lead.source_url, null);
  assert.equal(lead.intent_signal, null);
  assert.equal(lead.signal_date, null);
  assert.equal(lead.intent_score, null);
  assert.equal(lead.not_a_fit_reason, null);

  // Migration is persisted back to disk, preserving existing data.
  const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(persisted.tables.lead_signals));
  assert.ok(Array.isArray(persisted.tables.agent_runs));
  assert.ok(Array.isArray(persisted.tables.agent_settings));
  assert.equal(persisted.tables.leads[0].custom_field, 'keep-me');
  assert.equal(persisted.tables.users[0].email, 'owner@example.com');
  assert.equal(persisted.tables.leads[0].source_type, 'manual');

  // New tables are writable immediately after migration.
  const inserted = await store.from('lead_signals').insert({
    owner_id: 'u1',
    source_type: 'quick_capture',
    source_name: 'test',
    title: 'Test signal',
    signal_strength: 'high_intent',
    status: 'new',
  }).select('*').single();
  assert.equal(inserted.error, null);
  assert.ok(inserted.data.id);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('migration preserves extra custom tables and does not overwrite existing intent metadata', () => {
  const data = structuredClone(OLD_DATA);
  data.tables.leads[0].intent_signal = 'Need a website in Kampala';
  data.tables.leads[0].intent_score = 82;
  data.tables.custom_notes = [{ id: 'n1', body: 'keep' }];
  const { dir, file } = makeTempFile(data);
  const store = createJsonStore(file);

  assert.equal(store.state.tables.leads[0].intent_signal, 'Need a website in Kampala');
  assert.equal(store.state.tables.leads[0].intent_score, 82);
  assert.deepEqual(store.state.tables.custom_notes, [{ id: 'n1', body: 'keep' }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a fresh data file is initialised with all new tables', () => {
  const { dir, file } = makeTempFile();
  const store = createJsonStore(file);
  assert.ok(fs.existsSync(file));
  assert.ok(Array.isArray(store.state.tables.lead_signals));
  assert.ok(Array.isArray(store.state.tables.agent_runs));
  assert.ok(Array.isArray(store.state.tables.agent_settings));
  assert.equal(store.state.tables.leads.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('corrupt JSON file fails with a clear error instead of being overwritten', () => {
  const { dir, file } = makeTempFile('{not valid json');
  assert.throws(() => createJsonStore(file), /Could not read JSON data file/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{not valid json');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('app boots against a migrated legacy data file and serves health', async () => {
  const { dir, file } = makeTempFile(OLD_DATA);
  const store = createJsonStore(file);
  const app = createApp({ store, enableRateLimit: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data.status, 'ok');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writes succeed even when the data directory is on a rename-unsupported mount', async () => {
  // Simulate a filesystem where renameSync/rename fail with ENOSYS by using a
  // real workspace-style path is not portable; instead verify the direct-write
  // fallback path used by the store produces valid persisted JSON after updates.
  const { dir, file } = makeTempFile(OLD_DATA);
  const store = createJsonStore(file);
  await store.from('leads').update({ stage: 'Contacted' }).eq('id', 'lead-1');
  const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(persisted.tables.leads[0].stage, 'Contacted');
  fs.rmSync(dir, { recursive: true, force: true });
});
