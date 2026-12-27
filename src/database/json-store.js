import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/environment.js';

// ---------------------------------------------------------------------------
// JSON-file storage layer
// ---------------------------------------------------------------------------
// All application data lives in ONE human-readable JSON file (data/db.json by
// default). The file is created automatically from an empty template on first
// run. Writes are serialized through an in-process queue and saved atomically
// (write to a temporary file, then rename over the real file) so a crash or
// two concurrent requests can never leave a half-written database.
//
// The small query-builder below mirrors the subset of the old Supabase client
// API used by the routes/services (.from(table).select/insert/update/delete
// with filters, ordering, pagination and single/maybeSingle). That keeps the
// business logic readable and makes ownership checks explicit in each route.

const SCHEMA_VERSION = 1;

// Empty template — NO seed or fake business records are included.
function emptyData() {
  const now = new Date().toISOString();
  return {
    schema_version: SCHEMA_VERSION,
    meta: {
      app: 'Rayaatta Leads',
      description: 'Local JSON data file. Back up this file to keep a copy of your CRM data.',
      created_at: now,
      updated_at: now,
    },
    tables: {
      users: [], // local accounts: id, name, email, password_hash, timestamps
      sessions: [], // hashed login session tokens (httpOnly cookie holds raw token)
      leads: [],
      lead_activities: [],
      lead_feedback: [],
      follow_up_tasks: [],
      google_place_refs: [],
      import_batches: [],
      icp_profiles: [],
      discovery_presets: [],
      saved_discovery_searches: [],
      lead_signals: [],
      agent_runs: [],
      agent_settings: [],
    },
  };
}

const TABLE_NAMES = Object.keys(emptyData().tables);

// Write text to a file atomically when the filesystem supports rename(2).
// Some network/FUSE-backed filesystems (including the workspace mount this app
// may run from) return ENOSYS/EXDEV/EPERM for rename; fall back to a direct
// write so the app still starts and persists data there.
function writeFileSafeSync(filePath, text) {
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      if (!['ENOSYS', 'EXDEV', 'EPERM', 'EACCES', 'EINVAL'].includes(err?.code)) throw err;
      fs.writeFileSync(filePath, text, 'utf8');
      try { fs.unlinkSync(tmp); } catch { /* best effort */ }
      return;
    }
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    fs.writeFileSync(filePath, text, 'utf8');
  }
}

async function writeFileSafeAsync(filePath, text) {
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, text, 'utf8');
    try {
      await fsp.rename(tmp, filePath);
      return;
    } catch (err) {
      if (!['ENOSYS', 'EXDEV', 'EPERM', 'EACCES', 'EINVAL'].includes(err?.code)) throw err;
      await fsp.writeFile(filePath, text, 'utf8');
      try { await fsp.unlink(tmp); } catch { /* best effort */ }
      return;
    }
  } catch (err) {
    try { await fsp.unlink(tmp); } catch { /* ignore */ }
    await fsp.writeFile(filePath, text, 'utf8');
  }
}

// Tables with unique constraints (matching the old SQL schema's intent).
const UNIQUE_CONSTRAINTS = {
  users: [['email']],
  discovery_presets: [['owner_id', 'name']],
  saved_discovery_searches: [['owner_id', 'name']],
  agent_settings: [['owner_id']],
};

function clone(value) {
  return structuredClone(value);
}

// Optional lead columns introduced with the signals / agent-runs upgrade.
// Existing lead rows are migrated in place on load with safe defaults.
const LEAD_OPTIONAL_DEFAULTS = {
  source_type: 'manual',
  source_url: null,
  intent_signal: null,
  signal_date: null,
  intent_score: null,
  not_a_fit_reason: null,
  category_group: null,
  phone_normalized: null,
  has_whatsapp: false,
  last_review_date: null,
  license_status: null,
  contact_verified_at: null,
  decision_maker_name: null,
  decision_maker_title: null,
  decision_maker_source_url: null,
  decision_maker_verified_at: null,
  sales_intelligence: null,
  website_audit: null,
  website_audit_at: null,
};

function normalizeLoadedData(raw) {
  const template = emptyData();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('JSON data file is not a valid object.');
  }
  let migrated = false;
  const data = {
    schema_version: Number(raw.schema_version) || SCHEMA_VERSION,
    meta: { ...template.meta, ...(raw.meta && typeof raw.meta === 'object' ? raw.meta : {}) },
    tables: {},
  };
  const rawTables = raw.tables && typeof raw.tables === 'object' ? raw.tables : {};
  for (const name of TABLE_NAMES) {
    if (!Array.isArray(rawTables[name])) migrated = true;
    data.tables[name] = Array.isArray(rawTables[name]) ? rawTables[name] : [];
  }
  // Preserve any extra custom tables someone may add manually.
  for (const [name, rows] of Object.entries(rawTables)) {
    if (!(name in data.tables)) data.tables[name] = Array.isArray(rows) ? rows : [];
  }

  // Backfill new optional lead fields without touching existing values.
  data.tables.leads = data.tables.leads.map((lead) => {
    if (!lead || typeof lead !== 'object' || Array.isArray(lead)) return lead;
    const next = { ...lead };
    for (const [key, fallback] of Object.entries(LEAD_OPTIONAL_DEFAULTS)) {
      if (next[key] === undefined) {
        next[key] = fallback;
        migrated = true;
      }
    }
    return next;
  });

  return { data, migrated };
}

function checkUnique(state, table, candidate, ignoreIndex = -1) {
  const constraints = UNIQUE_CONSTRAINTS[table];
  if (!constraints) return null;
  const rows = state.tables[table] || [];
  for (const cols of constraints) {
    if (cols.some((c) => candidate[c] === undefined || candidate[c] === null)) continue;
    for (let i = 0; i < rows.length; i += 1) {
      if (i === ignoreIndex) continue;
      const row = rows[i];
      if (cols.every((c) => row[c] === candidate[c])) {
        return {
          code: '23505',
          message: `Duplicate value for ${table} (${cols.join(', ')})`,
        };
      }
    }
  }
  return null;
}

function matchesFilter(row, filter) {
  const value = row[filter.col];
  switch (filter.type) {
    case 'eq':
      return value === filter.val;
    case 'is':
      return filter.val === null ? value === null || value === undefined : value === filter.val;
    case 'not':
      if (filter.op === 'is') {
        return filter.val === null ? value !== null && value !== undefined : value !== filter.val;
      }
      return true;
    case 'gte':
      return Number(value) >= Number(filter.val);
    case 'lt':
      return Number(value) < Number(filter.val);
    case 'in':
      return Array.isArray(filter.vals) && filter.vals.includes(value);
    case 'or':
      return filter.terms.some((term) => {
        if (term.type === 'ilike') {
          const haystack = String(value ?? '').toLowerCase();
          const needle = String(term.pattern || '').replace(/%/g, '').toLowerCase();
          return haystack.includes(needle);
        }
        if (term.type === 'eq') return value === term.val;
        return false;
      });
    default:
      return true;
  }
}

function matchesAll(row, filters) {
  return filters.every((filter) => {
    if (filter.type !== 'or') return matchesFilter(row, filter);
    // OR filters have their own list of column conditions, evaluated against row.
    return filter.terms.some((term) => {
      const cell = row[term.col];
      if (term.type === 'ilike') {
        const haystack = String(cell ?? '').toLowerCase();
        const needle = String(term.pattern || '').replace(/%/g, '').toLowerCase();
        return haystack.includes(needle);
      }
      if (term.type === 'eq') return cell === term.val;
      return false;
    });
  });
}

function compareValues(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return a > b ? 1 : -1;
}

class JsonQuery {
  constructor(store, table) {
    this.store = store;
    this.table = table;
    this.action = 'select';
    this.payload = null;
    this.filters = [];
    this.orderBy = null;
    this.rangeArgs = null;
    this.limitN = null;
    this.singleMode = null;
    this.wantCount = false;
  }

  select(_columns = '*', opts = {}) {
    if (opts && opts.count === 'exact') this.wantCount = true;
    return this;
  }

  insert(payload) { this.action = 'insert'; this.payload = payload; return this; }
  update(payload) { this.action = 'update'; this.payload = payload; return this; }
  delete() { this.action = 'delete'; return this; }

  eq(col, val) { this.filters.push({ type: 'eq', col, val }); return this; }
  is(col, val) { this.filters.push({ type: 'is', col, val }); return this; }
  not(col, op, val) { this.filters.push({ type: 'not', col, op, val }); return this; }
  gte(col, val) { this.filters.push({ type: 'gte', col, val }); return this; }
  lt(col, val) { this.filters.push({ type: 'lt', col, val }); return this; }
  in(col, vals) { this.filters.push({ type: 'in', col, vals }); return this; }

  // Supports the simple PostgREST OR string used for lead search:
  // "business_name.ilike.%term%,category.ilike.%term%,..."
  or(expression) {
    const terms = String(expression || '')
      .split(',')
      .map((part) => {
        const match = part.match(/^([A-Za-z0-9_]+)\.([a-z]+)\.(.*)$/s);
        if (!match) return null;
        const [, col, op, raw] = match;
        if (op === 'ilike') return { col, type: 'ilike', pattern: raw };
        if (op === 'eq') return { col, type: 'eq', val: raw };
        return null;
      })
      .filter(Boolean);
    this.filters.push({ type: 'or', terms });
    return this;
  }

  order(col, opts = {}) { this.orderBy = { col, ascending: opts.ascending !== false }; return this; }
  limit(n) { this.limitN = Number(n); return this; }
  range(from, to) { this.rangeArgs = [Number(from), Number(to)]; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybeSingle'; return this; }

  then(resolve, reject) {
    return this.store._execute(this).then(resolve, reject);
  }
}

export class JsonStore {
  constructor(filePath = env.dataFile) {
    this.filePath = path.resolve(filePath);
    this.state = this._loadOrCreateSync();
    this._queue = Promise.resolve();
  }

  _loadOrCreateSync() {
    try {
      if (fs.existsSync(this.filePath)) {
        const rawText = fs.readFileSync(this.filePath, 'utf8');
        if (rawText.trim()) {
          const { data, migrated } = normalizeLoadedData(JSON.parse(rawText));
          // Persist automatic schema upgrades once on load so the data file
          // always contains the new tables/fields even before the next write.
          if (migrated) {
            data.meta = data.meta || {};
            data.meta.updated_at = new Date().toISOString();
            try {
              const dir = path.dirname(this.filePath);
              fs.mkdirSync(dir, { recursive: true });
              writeFileSafeSync(this.filePath, `${JSON.stringify(data, null, 2)}\n`);
            } catch {
              // Read-only mount: migrated data is still valid in memory and
              // will be written on the next successful save.
            }
          }
          return data;
        }
      }
    } catch (err) {
      throw new Error(`Could not read JSON data file at ${this.filePath}: ${err.message}`);
    }

    // First run (or empty file): create the data directory and template file.
    const data = emptyData();
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    writeFileSafeSync(this.filePath, `${JSON.stringify(data, null, 2)}\n`);
    return data;
  }

  async _saveAtomic(state) {
    const dir = path.dirname(this.filePath);
    await fsp.mkdir(dir, { recursive: true });
    const text = `${JSON.stringify(state, null, 2)}\n`;
    // Rename is atomic on the same filesystem, so readers never see partial JSON;
    // writeFileSafeAsync falls back to a direct write where rename is unsupported.
    await writeFileSafeAsync(this.filePath, text);
  }

  // Serialize every operation (reads and writes) through one queue.
  _enqueue(fn) {
    const run = this._queue.then(fn);
    this._queue = run.catch(() => {});
    return run;
  }

  _execute(query) {
    return this._enqueue(async () => {
      if (query.action === 'select') {
        return this._select(query, this.state);
      }
      // Mutations work on a cloned copy and only replace in-memory state after
      // the atomic file write succeeds. If the write fails, nothing changes.
      const snapshot = clone(this.state);
      const working = clone(this.state);
      let result;
      try {
        result = this._mutate(query, working);
      } catch (err) {
        return { data: null, error: { code: 'DB_ERROR', message: err.message } };
      }
      if (result.error) return result;
      if (result.changed) {
        working.meta = working.meta || {};
        working.meta.updated_at = new Date().toISOString();
        try {
          await this._saveAtomic(working);
        } catch (err) {
          this.state = snapshot;
          return { data: null, error: { code: 'STORAGE_WRITE_FAILED', message: err.message } };
        }
        this.state = working;
      }
      delete result.changed;
      return result;
    });
  }

  _select(query, state) {
    const rows = state.tables[query.table] || [];
    let result = rows.filter((row) => matchesAll(row, query.filters)).map((row) => clone(row));
    const count = result.length;

    if (query.orderBy) {
      const { col, ascending } = query.orderBy;
      result.sort((a, b) => {
        const cmp = compareValues(a[col], b[col]);
        return ascending ? cmp : -cmp;
      });
    }
    if (query.rangeArgs) {
      const [from, to] = query.rangeArgs;
      result = result.slice(from, to + 1);
    }
    if (query.limitN !== null && !Number.isNaN(query.limitN)) {
      result = result.slice(0, query.limitN);
    }
    if (query.singleMode === 'single') {
      if (result.length === 0) {
        return { data: null, error: { code: 'PGRST116', message: 'No rows found' }, count };
      }
      return { data: result[0], error: null, count };
    }
    if (query.singleMode === 'maybeSingle') {
      return { data: result[0] || null, error: null, count };
    }
    return { data: result, error: null, ...(query.wantCount ? { count } : { count }) };
  }

  _mutate(query, state) {
    if (!state.tables[query.table]) state.tables[query.table] = [];
    const rows = state.tables[query.table];
    const now = new Date().toISOString();

    if (query.action === 'insert') {
      const list = Array.isArray(query.payload) ? query.payload : [query.payload];
      const inserted = [];
      // Validate unique constraints against existing rows AND the batch itself.
      for (const item of list) {
        const row = {
          id: item?.id || crypto.randomUUID(),
          created_at: item?.created_at || now,
          updated_at: item?.updated_at || now,
          ...item,
        };
        if (!row.id) row.id = crypto.randomUUID();
        if (!row.created_at) row.created_at = now;
        if (!row.updated_at) row.updated_at = now;
        const uniqueError = checkUnique(state, query.table, row);
        if (uniqueError) return { data: null, error: uniqueError };
        const batchConflict = inserted.find((other) => {
          const constraints = UNIQUE_CONSTRAINTS[query.table] || [];
          return constraints.some((cols) => cols.every((c) => row[c] !== undefined && row[c] === other[c]));
        });
        if (batchConflict) {
          return { data: null, error: { code: '23505', message: `Duplicate value for ${query.table}` } };
        }
        inserted.push(row);
      }
      rows.push(...inserted);
      const data = query.singleMode ? clone(inserted[0]) : clone(inserted);
      return { data, error: null, changed: inserted.length > 0 };
    }

    if (query.action === 'update') {
      const updated = [];
      for (let i = 0; i < rows.length; i += 1) {
        if (!matchesAll(rows[i], query.filters)) continue;
        const candidate = { ...rows[i], ...query.payload };
        const uniqueError = checkUnique(state, query.table, candidate, i);
        if (uniqueError) return { data: null, error: uniqueError };
        rows[i] = candidate;
        updated.push(clone(candidate));
      }
      if (query.singleMode === 'single' && updated.length === 0) {
        return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
      }
      const data = query.singleMode ? (updated[0] || null) : updated;
      return { data, error: null, changed: updated.length > 0 };
    }

    if (query.action === 'delete') {
      const removed = [];
      const kept = [];
      for (const row of rows) {
        if (matchesAll(row, query.filters)) removed.push(clone(row));
        else kept.push(row);
      }
      state.tables[query.table] = kept;
      return { data: removed, error: null, changed: removed.length > 0 };
    }

    return { data: null, error: { code: 'INVALID_ACTION', message: 'Unknown query action.' } };
  }

  from(table) {
    return new JsonQuery(this, table);
  }

  // Secret-free status used by Settings and /api/health.
  async getStatus() {
    await this._queue;
    let stat = null;
    try {
      stat = await fsp.stat(this.filePath);
    } catch {
      stat = null;
    }
    const tables = {};
    for (const [name, rows] of Object.entries(this.state.tables)) {
      tables[name] = Array.isArray(rows) ? rows.length : 0;
    }
    return {
      type: 'json-file',
      path: this.filePath,
      exists: Boolean(stat),
      size_bytes: stat ? stat.size : 0,
      schema_version: this.state.schema_version,
      updated_at: this.state.meta?.updated_at || null,
      tables,
    };
  }
}

let defaultStore = null;

export function getDefaultStore() {
  if (!defaultStore) defaultStore = new JsonStore(env.dataFile);
  return defaultStore;
}

// Used by tests that want an isolated temporary data file.
export function createJsonStore(filePath) {
  return new JsonStore(filePath);
}
