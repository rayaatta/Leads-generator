import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchExaQuery,
  fetchSearXNGQuery,
  parseExaSearchResponse,
  parseSearXNGHtml,
  parseSearXNGJson,
} from '../src/sources/federatedSearchAdapter.js';
import { collectWebSearchCandidates } from '../src/sources/webSearchAdapter.js';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function htmlResponse(value, status = 200) {
  return new Response(value, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

test('Exa results retain source provenance, highlights and publication dates', () => {
  const candidates = parseExaSearchResponse({ results: [{
    title: 'Kampala Clinic requests a website redesign',
    url: 'https://example.ug/news/clinic-redesign',
    publishedDate: '2026-12-25T09:00:00.000Z',
    highlights: ['The clinic is seeking a website developer.'],
  }] }, { query: 'clinic website redesign Kampala', now: NOW });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].source_type, 'web_search');
  assert.equal(candidates[0].source_name, 'Exa Search (Free Starter)');
  assert.equal(candidates[0].source_meta.search_provider, 'exa_free_starter');
  assert.equal(candidates[0].signal_date, '2026-12-25T09:00:00.000Z');
  assert.match(candidates[0].snippet, /website developer/);
});

test('Exa adapter sends a single Lite request and safely skips when no key is supplied', async () => {
  let request = null;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return jsonResponse({ results: [{
      title: 'Dental practice seeking a website',
      url: 'https://clinic.example.ug/',
      highlights: ['Looking for a web developer.'],
    }] });
  };
  const result = await fetchExaQuery('dental clinic seeking a website Kampala', {
    apiKey: 'test-free-starter-key', fetchImpl, lookup: publicLookup, now: NOW,
  });

  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 1);
  assert.equal(request.url, 'https://api.exa.ai/search');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer test-free-starter-key');
  const body = JSON.parse(request.options.body);
  assert.equal(body.type, 'lite');
  assert.equal(body.numResults, 6);
  assert.deepEqual(body.contents, { highlights: true });

  const skipped = await fetchExaQuery('any query', { apiKey: '', fetchImpl, lookup: publicLookup });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.candidates.length, 0);
});

test('SearXNG JSON results are normalized and attributed', () => {
  const candidates = parseSearXNGJson({ results: [{
    title: 'Uganda clinic advertising appointments',
    url: 'https://clinic.example.ug/services',
    content: 'Recent clinic service promotion.',
    publishedDate: '2026-12-26T00:00:00Z',
  }] }, { query: 'clinic Kampala', now: NOW });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].source_name, 'SearXNG public search');
  assert.equal(candidates[0].source_meta.search_provider, 'searxng');
  assert.equal(candidates[0].signal_date, '2026-12-26T00:00:00.000Z');
});

test('SearXNG HTML parser handles instances that disable JSON output', () => {
  const html = `<html><body><article class="result result-default">
    <h3><a href="https://clinic.example.ug/">Clinic website upgrade</a></h3>
    <p class="content">A Kampala clinic is improving its booking website.</p>
  </article></body></html>`;
  const candidates = parseSearXNGHtml(html, { query: 'clinic website Kampala', now: NOW });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].source_url, 'https://clinic.example.ug/');
  assert.match(candidates[0].snippet, /booking website/);
});

test('SearXNG retries HTML when a public instance disables the JSON format', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('format=json')) return htmlResponse('JSON format disabled', 403);
    return htmlResponse(`<article class="result result-default"><h3><a href="https://clinic.example.ug/">Clinic Kampala</a></h3><p class="content">New appointment page needed.</p></article>`);
  };
  const result = await fetchSearXNGQuery('clinic website Kampala', {
    instances: ['https://search.example'], fetchImpl, lookup: publicLookup, now: NOW,
  });

  assert.equal(result.ok, true);
  assert.equal(result.format, 'html');
  assert.equal(result.candidates.length, 1);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('format=json'));
  assert.ok(!calls[1].includes('format=json'));
});

test('federated search merges same URL found by Exa, SearXNG and DuckDuckGo', async () => {
  const sameUrl = 'https://clinic.example.ug/website-project';
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value === 'https://api.exa.ai/search') {
      return jsonResponse({ results: [{
        title: 'Clinic looking for a website developer', url: sameUrl,
        highlights: ['The clinic is looking for a web developer in Kampala.'],
      }] });
    }
    if (value.includes('search.example') && value.includes('format=json')) {
      return jsonResponse({ results: [{ title: 'Clinic website project', url: sameUrl, content: 'Clinic web project in Kampala.' }] });
    }
    if (value.includes('html.duckduckgo.com')) {
      return htmlResponse(`<div class="result"><a class="result__a" href="${sameUrl}">Clinic website project</a><div class="result__snippet">Clinic web project in Kampala.</div></div>`);
    }
    throw new Error(`Unexpected provider URL: ${value}`);
  };

  const result = await collectWebSearchCandidates({
    queries: [{ query: 'clinic website project Kampala' }],
    maxQueriesToFetch: 1,
    maxCandidates: 10,
    enableDuckDuckGo: true,
    enableSearXNG: true,
    enableExa: true,
    exaApiKey: 'test-free-starter-key',
    searxngInstances: ['https://search.example'],
    fetchImpl,
    lookup: publicLookup,
    now: NOW,
  });

  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].source_url, sameUrl);
  const providers = new Set([result.candidates[0].source_meta.search_provider, ...result.candidates[0].source_meta.also_found_by]);
  assert.deepEqual(providers, new Set(['exa_free_starter', 'searxng', 'duckduckgo']));
  assert.equal(result.errors.length, 0);
});
