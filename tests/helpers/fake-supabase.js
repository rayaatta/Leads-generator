// TEST-ONLY in-memory mock of the small subset of the Supabase query builder
// used by the app. It is clearly NOT a real Supabase instance and is never
// imported by production code.

import crypto from 'node:crypto';

class FakeQuery {
  constructor(db, table) {
    this.db = db;
    this.table = table;
    this.action = 'select';
    this.payload = null;
    this.filters = [];
    this.orderBy = null;
    this.rangeArgs = null;
    this.limitN = null;
    this.singleMode = null;
    this.returnRows = false;
  }

  select() { this.returnRows = true; return this; }
  insert(payload) { this.action = 'insert'; this.payload = payload; return this; }
  update(payload) { this.action = 'update'; this.payload = payload; return this; }
  delete() { this.action = 'delete'; return this; }
  eq(col, val) { this.filters.push({ type: 'eq', col, val }); return this; }
  is(col, val) { this.filters.push({ type: 'is', col, val }); return this; }
  not(col, op, val) { this.filters.push({ type: 'not', col, op, val }); return this; }
  gte(col, val) { this.filters.push({ type: 'gte', col, val }); return this; }
  lt(col, val) { this.filters.push({ type: 'lt', col, val }); return this; }
  in(col, vals) { this.filters.push({ type: 'in', col, vals }); return this; }
  or() { return this; }
  order(col, opts = {}) { this.orderBy = { col, ascending: opts.ascending !== false }; return this; }
  limit(n) { this.limitN = n; return this; }
  range(from, to) { this.rangeArgs = [from, to]; return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybeSingle'; return this; }

  _matches(row) {
    return this.filters.every((f) => {
      if (f.type === 'eq') return row[f.col] === f.val;
      if (f.type === 'is') return f.val === null ? row[f.col] == null : row[f.col] === f.val;
      if (f.type === 'not') return f.val === null ? row[f.col] != null : row[f.col] !== f.val;
      if (f.type === 'gte') return Number(row[f.col]) >= Number(f.val);
      if (f.type === 'lt') return Number(row[f.col]) < Number(f.val);
      if (f.type === 'in') return f.vals.includes(row[f.col]);
      return true;
    });
  }

  _run() {
    const rows = this.db.rows[this.table] || (this.db.rows[this.table] = []);
    if (this.action === 'insert') {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = list.map((item) => {
        const row = {
          id: item.id || crypto.randomUUID(),
          created_at: item.created_at || new Date().toISOString(),
          updated_at: item.updated_at || new Date().toISOString(),
          ...item,
        };
        rows.push(row);
        return { ...row };
      });
      if (this.singleMode) return { data: inserted[0], error: null };
      return { data: inserted, error: null };
    }
    if (this.action === 'update') {
      const updated = [];
      for (const row of rows) {
        if (this._matches(row)) {
          Object.assign(row, this.payload);
          updated.push({ ...row });
        }
      }
      if (this.singleMode) {
        if (updated.length === 0) return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
        return { data: updated[0], error: null };
      }
      return { data: updated, error: null };
    }
    if (this.action === 'delete') {
      const removed = [];
      this.db.rows[this.table] = rows.filter((row) => {
        if (this._matches(row)) { removed.push(row); return false; }
        return true;
      });
      return { data: removed, error: null };
    }

    let result = rows.filter((row) => this._matches(row)).map((row) => ({ ...row }));
    const count = result.length;
    if (this.orderBy) {
      const { col, ascending } = this.orderBy;
      result.sort((a, b) => {
        const av = a[col]; const bv = b[col];
        if (av === bv) return 0;
        const cmp = av > bv ? 1 : -1;
        return ascending ? cmp : -cmp;
      });
    }
    if (this.rangeArgs) {
      const [from, to] = this.rangeArgs;
      result = result.slice(from, to + 1);
    }
    if (this.limitN !== null) result = result.slice(0, this.limitN);
    if (this.singleMode === 'single') {
      if (result.length === 0) return { data: null, error: { code: 'PGRST116', message: 'No rows found' }, count };
      return { data: result[0], error: null, count };
    }
    if (this.singleMode === 'maybeSingle') {
      return { data: result[0] || null, error: null, count };
    }
    return { data: result, error: null, count };
  }

  then(resolve, reject) {
    try {
      return Promise.resolve(this._run()).then(resolve, reject);
    } catch (err) {
      return Promise.reject(err).catch(reject);
    }
  }
}

export function createFakeSupabase(initialRows = {}) {
  const db = {
    rows: {},
    from(table) {
      return new FakeQuery(db, table);
    },
  };
  for (const [table, rows] of Object.entries(initialRows)) {
    db.rows[table] = rows.map((r) => ({ ...r }));
  }
  return db;
}
