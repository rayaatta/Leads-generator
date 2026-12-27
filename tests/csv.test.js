import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, analyzeImport, commitImport } from '../src/services/imports/csv-service.js';
import { createFakeSupabase } from './helpers/fake-supabase.js';

const OWNER = '11111111-1111-4111-8111-111111111111';

test('parseCSV handles BOM, quoted commas, escaped quotes and embedded newlines', () => {
  const csv = '\uFEFFbusiness_name,category,area,notes\r\n"Acme, Ltd","Pharmacies","Ntinda","He said ""hello""\nsecond line"\r\nSimple,Salons,Kololo,\r\n';
  const { headers, dataRows } = parseCSV(csv);
  assert.deepEqual(headers, ['business_name', 'category', 'area', 'notes']);
  assert.equal(dataRows.length, 2);
  assert.equal(dataRows[0].record.business_name, 'Acme, Ltd');
  assert.equal(dataRows[0].record.notes, 'He said "hello"\nsecond line');
  assert.equal(dataRows[1].record.business_name, 'Simple');
});

test('parseCSV rejects unclosed quotes and empty files', () => {
  assert.throws(() => parseCSV('business_name,category,area\n"Broken,Pharmacies,Ntinda'), /unclosed quote/i);
  assert.throws(() => parseCSV('   \n  '), /empty/i);
});

test('analyzeImport validates columns, rows, and duplicates without writing', async () => {
  const fake = createFakeSupabase({
    leads: [
      { id: 'existing-1', owner_id: OWNER, business_name: 'Acme Pharmacy', phone: '0700000001', website_url: 'https://acme.ug', archived_at: null },
    ],
  });
  const csv = [
    'business_name,category,area,phone,email,website_url,website_status',
    'Acme Pharmacy,Pharmacies,Ntinda,0700000001,,,not_verified', // duplicate by name/phone
    'New Clinic,Clinics,Kololo,0777000002,bad-email,,not_verified', // invalid email
    'New Salon,Salons,Bugolobi,0777000003,hi@example.com,https://newsalon.ug,exists',
    'New Salon 2,Salons,Bugolobi,0777000004,,https://newsalon.ug,exists', // duplicate within file by website
  ].join('\n');

  const preview = await analyzeImport(fake, OWNER, { csv_text: csv, file_name: 'test.csv', source_description: 'unit test' });
  assert.equal(preview.total_rows, 4);
  assert.equal(preview.valid_count, 1);
  assert.equal(preview.invalid_count, 1);
  assert.equal(preview.duplicate_count, 2);
  assert.equal(preview.invalid_rows[0].row_number, 3);
  assert.ok(preview.invalid_rows[0].errors.email);
  assert.equal(fake.rows.leads.length, 1); // preview wrote nothing
  assert.equal(fake.rows.import_batches, undefined);
});

test('analyzeImport rejects missing required columns', async () => {
  const fake = createFakeSupabase({ leads: [] });
  await assert.rejects(
    analyzeImport(fake, OWNER, { csv_text: 'business_name,phone\nA,0700', file_name: 'x.csv' }),
    (err) => err.code === 'INVALID_CSV_COLUMNS' && err.details.missing_columns.includes('category')
  );
});

test('commitImport imports valid non-duplicate rows and records batch history', async () => {
  const fake = createFakeSupabase({ leads: [], icp_profiles: [], lead_activities: [], import_batches: [] });
  const csv = [
    'business_name,category,area,phone,website_status',
    'Good Shop,Boutiques,Ntinda,0700111222,not_verified',
    'Bad Row,Boutiques,,0700111333,not_verified',
  ].join('\n');
  const result = await commitImport(fake, OWNER, { csv_text: csv, file_name: 'batch.csv', source_description: 'test source' });
  assert.equal(result.imported_count, 1);
  assert.equal(result.invalid_count, 1);
  assert.equal(fake.rows.leads.length, 1);
  assert.equal(fake.rows.leads[0].owner_id, OWNER);
  assert.equal(fake.rows.leads[0].source_type, 'csv');
  assert.equal(fake.rows.leads[0].opportunity_score, 10); // category fit only, nothing verified
  assert.equal(fake.rows.import_batches.length, 1);
  assert.equal(fake.rows.import_batches[0].rows_imported, 1);
  assert.equal(fake.rows.import_batches[0].rows_rejected, 1);
});
