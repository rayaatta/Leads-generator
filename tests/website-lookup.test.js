import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupBusinessWebsite } from '../src/sources/webSearchAdapter.js';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

function ddgHtml({ url, title, snippet }) {
  return `<html><body>
    <a class="result__a" href="${url}">${title}</a>
    <div class="result__snippet">${snippet}</div>
  </body></html>`;
}

test('website fallback finds a likely business site from a relevant public search result', async () => {
  const responseHtml = ddgHtml({
    url: 'https://casehospital.ug/',
    title: 'Case Hospital | Specialist healthcare in Kampala',
    snippet: 'Official website for Case Hospital, Kampala Uganda. Services and appointments.',
  });
  const result = await lookupBusinessWebsite('Case Hospital', {
    area: 'Kampala',
    lookup: publicLookup,
    now: new Date('2026-12-27T10:00:00.000Z'),
    fetchImpl: async () => new Response(responseHtml, { status: 200, headers: { 'content-type': 'text/html' } }),
  });

  assert.equal(result.status, 'candidate_found');
  assert.equal(result.website_url, 'https://casehospital.ug');
  assert.equal(result.confidence, 'inferred');
  assert.equal(result.requires_manual_confirmation, true);
  assert.equal(result.engine, 'duckduckgo');
});

test('website fallback rejects directory and social results instead of attaching them as official sites', async () => {
  const responseHtml = ddgHtml({
    url: 'https://yellow.ug/listing/case-hospital',
    title: 'Case Hospital - Yellow Uganda directory',
    snippet: 'Contact Case Hospital Kampala.',
  });
  const result = await lookupBusinessWebsite('Case Hospital', {
    lookup: publicLookup,
    fetchImpl: async () => new Response(responseHtml, { status: 200, headers: { 'content-type': 'text/html' } }),
  });
  assert.equal(result.status, 'no_match');
});

test('website fallback does not search for blank or generic business names', async () => {
  let requests = 0;
  const result = await lookupBusinessWebsite('Hospital', {
    fetchImpl: async () => { requests += 1; return new Response('', { status: 200 }); },
  });
  assert.equal(result.status, 'not_searched');
  assert.equal(requests, 0);
});
