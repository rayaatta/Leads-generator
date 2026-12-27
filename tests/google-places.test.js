import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPlacesText, prioritizeResults, GOOGLE_ATTRIBUTION } from '../src/services/discovery/google-places.js';
import { buildDiscoveryQuery } from '../src/services/discovery/query-builder.js';
import { env } from '../src/config/environment.js';

function withMockFetch(handler, fn) {
  const originalKey = env.googlePlacesApiKey;
  const originalFetch = globalThis.fetch;
  env.googlePlacesApiKey = 'test-key-not-real';
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
      env.googlePlacesApiKey = originalKey;
    });
}

test('Google Places discovery reports not configured when key is missing', async () => {
  const original = env.googlePlacesApiKey;
  env.googlePlacesApiKey = '';
  try {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo, Kampala, Uganda' }),
      (err) => err.status === 503 && err.code === 'DISCOVERY_NOT_CONFIGURED'
    );
  } finally {
    env.googlePlacesApiKey = original;
  }
});

test('query builder expands presets, custom terms and avoids duplicate location suffixes', () => {
  assert.equal(buildDiscoveryQuery('Pharmacies', 'Ntinda'), 'pharmacies in Ntinda, Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('Clinics', 'Kampala CBD'), 'clinics in Kampala CBD, Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('Other', 'Entebbe Road'), 'Other in Entebbe Road, Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('bakeries', 'Entebbe Road'), 'bakeries in Entebbe Road, Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('bakeries', 'Kampala'), 'bakeries in Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('bakeries', 'Kampala, Uganda'), 'bakeries in Kampala, Uganda');
  assert.equal(buildDiscoveryQuery('', 'Ntinda'), '');
});

test('Google Places mapping with mocked fetch (no live API call)', async () => {
  let captured = null;
  await withMockFetch(async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        places: [{
          id: 'ChIJ-test-place',
          displayName: { text: 'Mock Clinic' },
          formattedAddress: 'Plot 1, Kololo, Kampala',
          nationalPhoneNumber: '0700000000',
          websiteUri: 'https://mock-clinic.example',
          googleMapsUri: 'https://maps.google.com/?cid=123',
          primaryTypeDisplayName: { text: 'Medical clinic' },
          rating: 4.5,
          userRatingCount: 12,
          businessStatus: 'OPERATIONAL',
        }],
        nextPageToken: 'next-token',
      }),
    };
  }, async () => {
    const result = await searchPlacesText({ query: 'Clinics in Kololo, Kampala, Uganda' });
    assert.equal(captured.url, 'https://places.googleapis.com/v1/places:searchText');
    assert.equal(captured.options.headers['X-Goog-Api-Key'], 'test-key-not-real');
    assert.match(captured.options.headers['X-Goog-FieldMask'], /places\.id/);
    const body = JSON.parse(captured.options.body);
    assert.equal(body.textQuery, 'Clinics in Kololo, Kampala, Uganda');
    assert.equal(body.pageSize, 20);
    assert.equal(body.regionCode, 'UG');
    assert.equal('pageToken' in body, false);
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].place_id, 'ChIJ-test-place');
    assert.equal(result.results[0].name, 'Mock Clinic');
    assert.equal(result.results[0].phone, '0700000000');
    assert.equal(result.next_page_token, 'next-token');
    assert.equal(result.has_more, true);
    assert.equal(result.attribution, GOOGLE_ATTRIBUTION);
  });
});

test('pagination sends the page token and deduplicates places within a page', async () => {
  let capturedBody = null;
  await withMockFetch(async (_url, options) => {
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        places: [
          { id: 'place-1', displayName: { text: 'Alpha' } },
          { id: 'place-1', displayName: { text: 'Alpha duplicate' } },
          { id: 'place-2', displayName: { text: 'Beta' } },
        ],
      }),
    };
  }, async () => {
    const result = await searchPlacesText({ query: 'Clinics in Kololo', pageToken: 'page-token-2' });
    assert.equal(capturedBody.pageToken, 'page-token-2');
    assert.equal(result.results.length, 2);
    assert.deepEqual(result.results.map((r) => r.place_id), ['place-1', 'place-2']);
    assert.equal(result.next_page_token, null);
    assert.equal(result.has_more, false);
  });
});

test('expired or invalid page tokens return a clear pagination error', async () => {
  await withMockFetch(async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: 'Invalid page token.' } }),
  }), async () => {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo', pageToken: 'expired-token' }),
      (err) => err.status === 400 && err.code === 'DISCOVERY_PAGE_TOKEN_EXPIRED'
    );
  });
});

test('malformed page tokens are rejected before calling Google', async () => {
  let called = false;
  await withMockFetch(async () => { called = true; return { ok: true, json: async () => ({}) }; }, async () => {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo', pageToken: { bad: true } }),
      (err) => err.status === 400 && err.code === 'INVALID_PAGE_TOKEN'
    );
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo', pageToken: 'x'.repeat(3000) }),
      (err) => err.status === 400 && err.code === 'INVALID_PAGE_TOKEN'
    );
    assert.equal(called, false);
  });
});

test('Google Places error responses are surfaced without leaking the API key', async () => {
  await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: { message: 'API key not valid?key=secret-test-key' } }),
  }), async () => {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo' }),
      (err) => err.status === 502
        && err.code === 'GOOGLE_PLACES_AUTH_ERROR'
        && !err.message.includes('secret-test-key')
        && /Places API \(New\)/.test(err.message)
    );
  });
});

test('Google Places rate limits return a distinct 429 error', async () => {
  await withMockFetch(async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: { message: 'Quota exceeded for quota metric' } }),
  }), async () => {
    await assert.rejects(
      searchPlacesText({ query: 'Clinics in Kololo' }),
      (err) => err.status === 429 && err.code === 'GOOGLE_PLACES_RATE_LIMITED'
    );
  });
});

test('ICP prioritisation labels and sorts results by industry and location match', () => {
  const results = [
    { name: 'B', category: 'Restaurant', rating: 4.9, user_rating_count: 100 },
    { name: 'A', category: 'Medical clinic', rating: 4.1, user_rating_count: 10 },
    { name: 'C', category: 'Pharmacy', rating: 4.8, user_rating_count: 50 },
  ];
  const icp = { industries: ['Clinics'], locations: ['Kololo'] };
  const out = prioritizeResults(results, icp, { category: 'Clinics', location: 'Kololo' });
  // Medical clinic matches industry + searched ICP location -> high, ranked first.
  assert.equal(out[0].name, 'A');
  assert.equal(out[0].priority, 'high');
  assert.equal(out[0].rank, 1);
  assert.equal(out[0].icp_match.industry, true);
  assert.equal(out[0].icp_match.location, true);
  assert.ok(out[0].icp_match.reasons.length >= 2);
  // Others only match the searched location -> medium, sorted by rating.
  assert.equal(out[1].priority, 'medium');
  assert.equal(out[2].priority, 'medium');
  assert.equal(out[1].rating >= out[2].rating, true);
  // No ICP -> everything is returned unprioritized (never hidden).
  const none = prioritizeResults(results, null, { category: 'Clinics', location: 'Kololo' });
  assert.equal(none.length, 3);
  assert.ok(none.every((r) => r.priority === 'unprioritized'));
});

test('ICP no-website target condition boosts results without a listed website', () => {
  const results = [
    { name: 'Has site', category: 'Pharmacy', website_url: 'https://example.com', rating: 4.9, user_rating_count: 80 },
    { name: 'No site listed', category: 'Pharmacy', website_url: '', rating: 4.0, user_rating_count: 10 },
  ];
  const icp = { industries: ['Pharmacies'], locations: [], target_conditions: ['no_website'] };
  const out = prioritizeResults(results, icp, { category: 'Pharmacies', location: 'Ntinda' });
  assert.equal(out[0].name, 'No site listed');
  assert.equal(out[0].icp_match.website_gap, true);
  assert.equal(out[0].priority, 'high');
  assert.equal(out[1].icp_match.website_gap, false);
  assert.equal(out[1].priority, 'high');
  assert.equal(out[0].icp_score > out[1].icp_score, true);
});
