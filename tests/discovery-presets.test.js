import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEIGHBOURHOODS,
  CATEGORY_PRESETS,
  SEARCH_PRESETS,
  QUICK_PRESETS,
  QUALIFICATION_RULES,
  getPresetById,
  getPresetFor,
  buildSearchQuery,
  qualifyDiscoveryResult,
  qualifyDiscoveryResults,
  getDiscoveryPresetPayload,
} from '../src/data/discovery-presets.js';

test('preset matrix covers every category x neighbourhood with unique ids and Kampala queries', () => {
  assert.equal(SEARCH_PRESETS.length, CATEGORY_PRESETS.length * NEIGHBOURHOODS.length);
  const ids = new Set(SEARCH_PRESETS.map((p) => p.id));
  assert.equal(ids.size, SEARCH_PRESETS.length);
  for (const preset of SEARCH_PRESETS) {
    assert.match(preset.query, / in .+, Kampala, Uganda$/);
    assert.ok(preset.alternate_queries.length >= 1);
    assert.ok(preset.category && preset.location);
  }
});

test('pharmacies in Ntinda and clinics in Bugolobi resolve to concrete presets', () => {
  const pharmacy = getPresetFor('Pharmacies', 'Ntinda');
  assert.equal(pharmacy.id, 'pharmacies--ntinda');
  assert.equal(pharmacy.query, 'pharmacies in Ntinda, Kampala, Uganda');
  const clinic = getPresetFor('Clinics', 'Bugolobi');
  assert.equal(clinic.id, 'clinics--bugolobi');
  assert.equal(clinic.query, 'clinics in Bugolobi, Kampala, Uganda');
  assert.equal(getPresetById('pharmacies--ntinda').location, 'Ntinda');
  assert.equal(getPresetFor('Unknown category', 'Ntinda'), null);
});

test('quick presets all point at real matrix presets', () => {
  assert.ok(QUICK_PRESETS.length > 0);
  for (const quick of QUICK_PRESETS) {
    const preset = getPresetById(quick.preset_id);
    assert.ok(preset, `missing preset ${quick.preset_id}`);
    assert.equal(quick.query, preset.query);
    assert.equal(quick.category, preset.category);
  }
});

test('buildSearchQuery uses preset terms and falls back to custom input', () => {
  assert.equal(buildSearchQuery({ category: 'Pharmacies', location: 'Ntinda' }), 'pharmacies in Ntinda, Kampala, Uganda');
  assert.equal(buildSearchQuery({ category: 'Other', location: 'Other', custom_category: 'bakeries', custom_location: 'Entebbe Road' }), 'bakeries in Entebbe Road, Kampala, Uganda');
  assert.equal(buildSearchQuery({ category: 'Clinics', location: 'Other', custom_location: 'Mengo' }), 'clinics in Mengo, Kampala, Uganda');
  assert.equal(buildSearchQuery({}), '');
});

test('qualification requires no website, operational status, 12+ reviews and a phone', () => {
  const base = {
    name: 'Example Business',
    business_status: 'OPERATIONAL',
    phone: '0700000000',
    user_rating_count: 12,
    rating: 4.2,
    website_url: '',
  };
  const qualified = qualifyDiscoveryResult(base);
  assert.equal(qualified.status, 'qualified');
  assert.equal(qualified.recommended_action, 'verify_and_add');
  assert.equal(qualified.meets_review_minimum, true);
  assert.equal(qualified.min_review_count, QUALIFICATION_RULES.min_review_count);
  assert.equal(qualified.why_might_need_website.length > 0, true);
  assert.match(qualified.missing_verification[0], /unverified/i);
});

test('qualification excludes websites, closed businesses and businesses under the review minimum', () => {
  const base = { business_status: 'OPERATIONAL', phone: '0700000000', user_rating_count: 30 };
  assert.equal(qualifyDiscoveryResult({ ...base, website_url: 'https://example.com' }).status, 'excluded');
  assert.equal(qualifyDiscoveryResult({ ...base, business_status: 'CLOSED_PERMANENTLY' }).status, 'excluded');
  assert.equal(qualifyDiscoveryResult({ ...base, user_rating_count: 11 }).status, 'excluded');
  assert.equal(qualifyDiscoveryResult({ ...base, user_rating_count: 0 }).status, 'excluded');
});

test('qualification sends missing or uncertain details to needs_review', () => {
  const base = { business_status: 'OPERATIONAL', phone: '0700000000', user_rating_count: 20, rating: 4.5 };
  assert.equal(qualifyDiscoveryResult({ ...base, phone: '' }).status, 'needs_review');
  assert.equal(qualifyDiscoveryResult({ ...base, user_rating_count: null }).status, 'needs_review');
  assert.equal(qualifyDiscoveryResult({ ...base, business_status: '' }).status, 'needs_review');
  assert.equal(qualifyDiscoveryResult({ ...base, rating: 2.9 }).status, 'needs_review');
});

test('qualifyDiscoveryResults does not mutate input and attaches qualification', () => {
  const input = [{ business_status: 'OPERATIONAL', phone: '0700000000', user_rating_count: 25 }];
  const out = qualifyDiscoveryResults(input);
  assert.equal(out.length, 1);
  assert.equal(out[0].qualification.status, 'qualified');
  assert.equal('qualification' in input[0], false);
  assert.deepEqual(qualifyDiscoveryResults(null), []);
});

test('discovery preset payload is serialisable and contains no business records', () => {
  const payload = getDiscoveryPresetPayload();
  assert.equal(payload.preset_count, SEARCH_PRESETS.length);
  assert.equal(payload.quick_presets.length, QUICK_PRESETS.length);
  assert.equal(payload.qualification_rules.min_review_count, 12);
  const json = JSON.stringify(payload);
  assert.equal(json.includes('place_id'), false);
  assert.doesNotThrow(() => JSON.parse(json));
});
