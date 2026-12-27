import { throwDbError } from '../../database/db-errors.js';
import { ApiError } from '../../utils/http.js';
import { validateLeadInput } from '../../middleware/validate.js';
import { computeScore } from '../leads/scoring-service.js';
import { getLatestIcp, normalizeDomain, normalizeName, normalizePhone } from '../leads/lead-service.js';

// ---------------------------------------------------------------------------
// Safe CSV parser (RFC 4180-style). Handles quoted fields, escaped quotes,
// embedded commas/newlines, CRLF and a UTF-8 BOM. Never evaluates formulas.
// ---------------------------------------------------------------------------
export function parseCSV(text, { maxRows = 2000, maxBytes = 1_000_000 } = {}) {
  if (typeof text !== 'string') throw new ApiError(400, 'INVALID_CSV', 'CSV content must be text.');
  let input = text.replace(/^\uFEFF/, '');
  if (input.length > maxBytes) throw new ApiError(413, 'CSV_TOO_LARGE', `CSV file is too large (max ${Math.round(maxBytes / 1000)} KB).`);

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new ApiError(400, 'INVALID_CSV', 'CSV contains an unclosed quote.');
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
  if (nonEmpty.length === 0) throw new ApiError(400, 'INVALID_CSV', 'CSV file is empty.');
  if (nonEmpty.length - 1 > maxRows) {
    throw new ApiError(413, 'CSV_TOO_MANY_ROWS', `CSV has too many rows (max ${maxRows}).`);
  }

  const headerRow = nonEmpty[0].map((h) => String(h).trim().toLowerCase().replace(/\s+/g, '_'));
  const headers = headerRow.map((h) => (h === 'location' ? 'area' : h === 'name' ? 'business_name' : h));

  const RESERVED_HEADERS = new Set(['__proto__', 'constructor', 'prototype']);
  const seen = new Set();
  for (const h of headers) {
    if (RESERVED_HEADERS.has(h)) {
      throw new ApiError(400, 'INVALID_CSV', `Column name "${h}" is not allowed.`);
    }
    if (seen.has(h)) throw new ApiError(400, 'INVALID_CSV', `Duplicate column "${h}" in CSV header.`);
    seen.add(h);
  }

  const dataRows = nonEmpty.slice(1).map((cells, idx) => {
    // Null-prototype record so hostile header names cannot touch Object.prototype.
    const record = Object.create(null);
    headers.forEach((h, i) => {
      record[h] = String(cells[i] ?? '').trim();
    });
    return { row_number: idx + 2, record };
  });

  return { headers, dataRows };
}

const ALLOWED_COLUMNS = [
  'business_name', 'category', 'area', 'address', 'phone', 'email',
  'website_url', 'social_url', 'source_url', 'notes', 'website_status',
];
const REQUIRED_COLUMNS = ['business_name', 'category', 'area'];

function validateCsvRow(record) {
  // Ignore unknown columns; only whitelisted fields are validated/stored.
  const payload = {};
  for (const col of ALLOWED_COLUMNS) {
    if (record[col] !== undefined && record[col] !== '') payload[col] = record[col];
  }
  if (!payload.website_status) payload.website_status = 'not_verified';
  const result = validateLeadInput(payload, { partial: false });
  return { ok: result.ok, errors: result.errors, value: result.value };
}

async function loadExistingIndex(supabase, ownerId) {
  const { data, error } = await supabase
    .from('leads')
    .select('id, business_name, phone, website_url, archived_at')
    .eq('owner_id', ownerId);
  if (error) throwDbError(error, 'Could not check existing leads.');
  const names = new Map();
  const phones = new Map();
  const domains = new Map();
  for (const lead of data || []) {
    if (lead.archived_at) continue;
    const n = normalizeName(lead.business_name);
    const p = normalizePhone(lead.phone);
    const d = normalizeDomain(lead.website_url);
    if (n && !names.has(n)) names.set(n, lead);
    if (p && !phones.has(p)) phones.set(p, lead);
    if (d && !domains.has(d)) domains.set(d, lead);
  }
  return { names, phones, domains };
}

function matchExisting(index, data) {
  const matches = [];
  const n = normalizeName(data.business_name);
  const p = normalizePhone(data.phone);
  const d = normalizeDomain(data.website_url);
  if (n && index.names.has(n)) matches.push({ id: index.names.get(n).id, business_name: index.names.get(n).business_name, matched_on: ['name'] });
  if (p && index.phones.has(p)) matches.push({ id: index.phones.get(p).id, business_name: index.phones.get(p).business_name, matched_on: ['phone'] });
  if (d && index.domains.has(d)) matches.push({ id: index.domains.get(d).id, business_name: index.domains.get(d).business_name, matched_on: ['website'] });
  return matches;
}

export async function analyzeImport(supabase, ownerId, { csv_text, file_name, source_description }) {
  const { headers, dataRows } = parseCSV(csv_text);
  const missingColumns = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missingColumns.length > 0) {
    throw new ApiError(400, 'INVALID_CSV_COLUMNS',
      `CSV is missing required column(s): ${missingColumns.join(', ')}. Required columns: business_name, category, area.`,
      { missing_columns: missingColumns, found_columns: headers });
  }

  const existing = await loadExistingIndex(supabase, ownerId);
  const validRows = [];
  const invalidRows = [];
  const duplicates = [];
  const seenNames = new Map();
  const seenPhones = new Map();
  const seenDomains = new Map();

  for (const { row_number, record } of dataRows) {
    const result = validateCsvRow(record);
    if (!result.ok) {
      invalidRows.push({
        row_number,
        business_name: record.business_name || '',
        errors: result.errors,
        data: record,
      });
      continue;
    }

    const value = result.value;
    const existingMatches = matchExisting(existing, value);
    const withinFileMatches = [];
    const n = normalizeName(value.business_name);
    const p = normalizePhone(value.phone);
    const d = normalizeDomain(value.website_url);
    if (n && seenNames.has(n)) withinFileMatches.push({ row_number: seenNames.get(n), matched_on: 'name' });
    if (p && seenPhones.has(p)) withinFileMatches.push({ row_number: seenPhones.get(p), matched_on: 'phone' });
    if (d && seenDomains.has(d)) withinFileMatches.push({ row_number: seenDomains.get(d), matched_on: 'website' });

    if (existingMatches.length > 0 || withinFileMatches.length > 0) {
      duplicates.push({
        row_number,
        business_name: value.business_name,
        existing_matches: existingMatches,
        within_file_matches: withinFileMatches,
      });
      continue;
    }

    if (n) seenNames.set(n, row_number);
    if (p) seenPhones.set(p, row_number);
    if (d) seenDomains.set(d, row_number);
    validRows.push({ row_number, data: value });
  }

  return {
    file_name: String(file_name || 'import.csv').slice(0, 200),
    source_description: String(source_description || '').slice(0, 500),
    headers,
    unknown_columns: headers.filter((h) => !ALLOWED_COLUMNS.includes(h) && h !== ''),
    total_rows: dataRows.length,
    valid_count: validRows.length,
    invalid_count: invalidRows.length,
    duplicate_count: duplicates.length,
    valid_rows: validRows,
    invalid_rows: invalidRows,
    duplicates,
  };
}

export async function commitImport(supabase, ownerId, { csv_text, file_name, source_description }) {
  const analysis = await analyzeImport(supabase, ownerId, { csv_text, file_name, source_description });
  const icp = await getLatestIcp(supabase, ownerId);

  const rows = analysis.valid_rows.map(({ data }) => {
    const row = {
      owner_id: ownerId,
      business_name: data.business_name,
      category: data.category,
      area: data.area,
      address: data.address ?? null,
      phone: data.phone ?? null,
      email: data.email ?? null,
      website_url: data.website_url ?? null,
      social_url: data.social_url ?? null,
      source_type: 'csv',
      source_url: data.source_url ?? null,
      website_status: data.website_status || 'not_verified',
      verified_at: null,
      stage: 'New',
      notes: data.notes ?? null,
      do_not_contact: false,
      website_assessment: {},
    };
    const score = computeScore(row, icp);
    row.opportunity_score = score.total;
    row.score_reasons = score;
    return row;
  });

  let importedLeads = [];
  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { data, error } = await supabase.from('leads').insert(chunk).select('id, business_name');
    if (error) throwDbError(error, 'Could not import leads.');
    importedLeads = importedLeads.concat(data || []);
  }

  if (importedLeads.length > 0) {
    const activities = importedLeads.map((l) => ({
      owner_id: ownerId,
      lead_id: l.id,
      activity_type: 'lead_created',
      channel: 'csv',
      description: `Lead imported from CSV${analysis.file_name ? ` (${analysis.file_name})` : ''}.`,
    }));
    await supabase.from('lead_activities').insert(activities);
  }

  const rowsRejected = analysis.invalid_count + analysis.duplicate_count;
  const { data: batch, error: batchError } = await supabase
    .from('import_batches')
    .insert({
      owner_id: ownerId,
      file_name: analysis.file_name,
      source_description: analysis.source_description || null,
      rows_imported: importedLeads.length,
      rows_rejected: rowsRejected,
    })
    .select('*')
    .single();
  if (batchError) throwDbError(batchError, 'Leads were imported but the import history record could not be saved.');

  return {
    batch,
    imported_count: importedLeads.length,
    rejected_count: rowsRejected,
    invalid_count: analysis.invalid_count,
    duplicate_count: analysis.duplicate_count,
    total_rows: analysis.total_rows,
    invalid_rows: analysis.invalid_rows,
    duplicates: analysis.duplicates,
  };
}
