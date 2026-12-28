import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeUrl,
  validatePublicUrl,
  safeFetch,
  UrlSafetyError,
  USER_AGENT,
} from '../src/sources/urlSafety.js';
import {
  extractContactHints,
  normalizeUgandaPhone,
  extractPhones,
  extractEmails,
  extractWhatsappLinks,
} from '../src/sources/contact-parser.js';
import { parseRawText, captureFromUrl, quickCapture } from '../src/sources/quickCapture.js';
import {
  buildQueries,
  parseDuckDuckGoHtml,
  fetchDuckDuckGoQuery,
  parseFeedXml,
  feedItemsToCandidates,
  collectWebSearchCandidates,
} from '../src/sources/webSearchAdapter.js';
import {
  parseDirectoryListingHtml,
  importDirectoryUrl,
  normalizeDirectoryEntry,
} from '../src/sources/ugandaDirectoryAdapter.js';

const PUBLIC_LOOKUP = async () => [{ address: '93.184.216.34', family: 4 }];
const PRIVATE_LOOKUP = async () => [{ address: '10.0.0.8', family: 4 }];

function fakeResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(body, { status, headers });
}

// ---------------------------------------------------------------------------
// URL safety / SSRF
// ---------------------------------------------------------------------------

test('assertSafeUrl blocks private, internal, credential and non-http URLs', () => {
  const blocked = [
    'http://localhost/admin',
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://172.16.0.1/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://metadata.google.internal/',
    'http://user:pass@example.com/',
    'http://example.com:8080/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://www.linkedin.com/company/test',
    'https://www.facebook.com/groups/123',
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafeUrl(url), UrlSafetyError, `should block ${url}`);
  }
  assert.ok(assertSafeUrl('https://example.com/page'));
});

test('validatePublicUrl blocks hostnames resolving to private IPs and allows public ones', async () => {
  await assert.rejects(
    validatePublicUrl('https://evil.example.com/', { lookup: PRIVATE_LOOKUP }),
    (err) => err instanceof UrlSafetyError && err.code === 'BLOCKED_PRIVATE_ADDRESS'
  );
  const ok = await validatePublicUrl('https://example.com/', { lookup: PUBLIC_LOOKUP });
  assert.equal(ok.url.hostname, 'example.com');
});

test('safeFetch validates redirects, blocks redirects to private IPs, and sends bot User-Agent', async () => {
  let capturedOptions = null;
  const fetchImpl = async (url, options) => {
    capturedOptions = options;
    if (url === 'https://example.com/start') {
      return fakeResponse('', { status: 302, headers: { location: 'https://example.com/final' } });
    }
    return fakeResponse('<html><title>OK</title></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  };
  const res = await safeFetch('https://example.com/start', { fetchImpl, lookup: PUBLIC_LOOKUP });
  assert.equal(res.ok, true);
  assert.equal(res.url, 'https://example.com/final');
  assert.equal(res.redirects, 1);
  assert.equal(capturedOptions.redirect, 'manual');
  assert.equal(capturedOptions.headers['User-Agent'], USER_AGENT);

  const evilFetch = async (url) => {
    if (url === 'https://example.com/start') {
      return fakeResponse('', { status: 302, headers: { location: 'http://127.0.0.1/internal' } });
    }
    throw new Error('should never fetch the private redirect target');
  };
  await assert.rejects(
    safeFetch('https://example.com/start', { fetchImpl: evilFetch, lookup: PUBLIC_LOOKUP }),
    (err) => err instanceof UrlSafetyError && err.code === 'BLOCKED_PRIVATE_ADDRESS'
  );
});

test('safeFetch enforces strict timeout and refuses gated social platforms', async () => {
  const hangingFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    });
  });
  await assert.rejects(
    safeFetch('https://example.com/', { fetchImpl: hangingFetch, lookup: PUBLIC_LOOKUP, timeoutMs: 25 }),
    (err) => err instanceof UrlSafetyError && err.code === 'TIMEOUT'
  );
  await assert.rejects(
    safeFetch('https://www.instagram.com/p/123', { fetchImpl: hangingFetch, lookup: PUBLIC_LOOKUP }),
    (err) => err instanceof UrlSafetyError && err.code === 'GATED_PLATFORM'
  );
});

// ---------------------------------------------------------------------------
// Contact parsing / Quick-Capture
// ---------------------------------------------------------------------------

test('contact parser extracts Uganda phones, emails, WhatsApp and website hints', () => {
  assert.equal(normalizeUgandaPhone('0772 123 456'), '+256772123456');
  assert.equal(normalizeUgandaPhone('+256 701 234 567'), '+256701234567');
  assert.equal(normalizeUgandaPhone('0414 123 456'), '+256414123456');

  const text = 'Need a website in Kampala. Call 0772123456 or +256 701 234 567, email hello@acme.ug. WhatsApp https://wa.me/256772123456. Site: https://acme.ug and facebook.com/acme';
  const phones = extractPhones(text);
  assert.ok(phones.includes('+256772123456'));
  assert.ok(phones.includes('+256701234567'));
  assert.deepEqual(extractEmails(text), ['hello@acme.ug']);
  assert.ok(extractWhatsappLinks(text)[0].includes('wa.me/256772123456'));

  const hints = extractContactHints(text, { baseUrl: 'https://directory.example/listing/1' });
  assert.equal(hints.website_url, 'https://acme.ug');
  assert.ok(hints.social_urls.some((u) => u.includes('facebook.com')));
});

test('Quick-Capture raw text creates an intent-scored candidate without fetching anything', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const candidate = parseRawText(
    'Looking for a web developer in Kampala for my clinic. Need a website. Call 0772123456 or email clinic@example.ug',
    { source_url: 'https://www.facebook.com/groups/kampala/123', now }
  );
  assert.equal(candidate.source_type, 'quick_capture');
  assert.equal(candidate.signal_strength, 'high_intent');
  assert.ok(candidate.intent_score >= 65);
  assert.ok(candidate.contact_hints.phones.includes('+256772123456'));
  assert.ok(candidate.contact_hints.emails.includes('clinic@example.ug'));
  assert.ok(candidate.why_matched.length > 0);
  assert.equal(candidate.signal_date, null, 'capture time is not the original publication date');
});

test('Quick-Capture URL fetch extracts metadata and contact links; gated social URLs are not fetched', async () => {
  const html = `<!doctype html><html><head>
    <title>Acme Salon &amp; Spa</title>
    <meta name="description" content="Hair salon in Ntinda, Kampala">
    </head><body>
    <h1>Acme Salon</h1>
    <a href="tel:+256772123456">Call us</a>
    <a href="mailto:hello@acmesalon.ug">Email</a>
    <a href="https://wa.me/256772123456">WhatsApp</a>
    <a href="https://acmesalon.ug">Website</a>
    </body></html>`;
  let fetched = 0;
  const fetchImpl = async () => {
    fetched += 1;
    return fakeResponse(html, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const candidate = await captureFromUrl('https://blog.example.com/acme-salon', {
    fetchImpl,
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(fetched, 1);
  assert.equal(candidate.title, 'Acme Salon & Spa');
  assert.match(candidate.website_url, /^https:\/\/acmesalon\.ug\/?$/);
  assert.ok(candidate.contact_hints.phones.includes('+256772123456'));
  assert.ok(candidate.contact_hints.emails.includes('hello@acmesalon.ug'));
  assert.ok(candidate.contact_hints.whatsapp_links.some((u) => u.includes('wa.me/256772123456')));
  assert.equal(candidate.source_meta.fetched, true);

  let socialFetchCalled = false;
  const socialCandidate = await quickCapture({
    url: 'https://www.facebook.com/groups/kampala/posts/1',
  }, {
    fetchImpl: async () => { socialFetchCalled = true; return fakeResponse(''); },
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(socialFetchCalled, false);
  assert.equal(socialCandidate.source_type, 'quick_capture');
  assert.ok(socialCandidate.source_meta.warnings.some((w) => /Gated social platform/i.test(w)));

  await assert.rejects(
    quickCapture({ url: 'http://127.0.0.1/secret' }, { lookup: PUBLIC_LOOKUP }),
    (err) => err instanceof UrlSafetyError
  );
});

// ---------------------------------------------------------------------------
// Web search adapter
// ---------------------------------------------------------------------------

test('web search adapter builds ICP Uganda queries with Google/DuckDuckGo/Bing launch links', () => {
  const queries = buildQueries({
    industries: ['pharmacies'],
    locations: ['Ntinda'],
    target_business_types: ['clinics'],
  }, { customQueries: ['custom query Uganda'] });
  assert.ok(queries.length > 5);
  const icp = queries.find((q) => q.query.includes('pharmacies') && q.query.includes('Ntinda'));
  assert.ok(icp, 'ICP-tailored query should be generated');
  for (const key of ['google', 'duckduckgo', 'bing', 'searxng']) {
    assert.match(icp.launch_links[key], /^https:\/\//);
    assert.ok(icp.launch_links[key].includes(encodeURIComponent('pharmacies')));
  }
  assert.ok(queries.some((q) => q.query === 'custom query Uganda'));
  assert.ok(queries.some((q) => /facebook\.com\/groups|reddit\.com/.test(q.query)));
  assert.ok(queries.some((q) => /-"?https"?/.test(q.query)));
});

test('DuckDuckGo HTML parser unwraps redirect links and extracts snippets', () => {
  const html = `<div class="result">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpost">Need a website in Kampala</a>
    <a class="result__snippet" href="#">Looking for a web developer call 0772123456</a>
  </div>`;
  const results = parseDuckDuckGoHtml(html);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://example.com/post');
  assert.match(results[0].title, /Need a website/);
  assert.match(results[0].snippet, /0772123456/);
});

test('DuckDuckGo fetch falls back gracefully on rate limits and parses public results', async () => {
  const blocked = await fetchDuckDuckGoQuery('need website Kampala', {
    fetchImpl: async () => fakeResponse('anomaly captcha', { status: 202, headers: { 'content-type': 'text/html' } }),
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.fallback, 'Open & paste results');
  assert.equal(blocked.candidates.length, 0);

  const ok = await fetchDuckDuckGoQuery('need website Kampala', {
    fetchImpl: async () => fakeResponse(
      '<a class="result__a" href="https://example.com/a">Need a website Kampala</a><a class="result__snippet">Call 0772123456</a>',
      { status: 200, headers: { 'content-type': 'text/html' } }
    ),
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.candidates.length, 1);
  assert.ok(ok.candidates[0].contact_hints.phones.includes('+256772123456'));
});

test('RSS/Atom feed parser turns public feed items into normalized candidates', () => {
  const rss = `<rss><channel><title>Uganda Business Feed</title>
    <item>
      <title>Looking for a web developer in Kampala</title>
      <link>https://example.com/post-1</link>
      <description><![CDATA[Need a website for my clinic. Call 0772123456.]]></description>
      <pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate>
    </item>
  </channel></rss>`;
  const parsed = parseFeedXml(rss, { feedUrl: 'https://example.com/feed.xml' });
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.feedTitle, 'Uganda Business Feed');
  const candidates = feedItemsToCandidates(parsed.items);
  assert.equal(candidates[0].source_type, 'rss_intent');
  assert.equal(candidates[0].signal_strength, 'high_intent');
  assert.ok(candidates[0].contact_hints.phones.includes('+256772123456'));

  const atom = `<feed><title>Atom Feed</title><entry>
    <title>Website redesign Kampala</title>
    <link rel="alternate" href="https://example.com/atom-1"/>
    <summary>We want a website redesign. Email hi@example.ug</summary>
    <updated>2026-12-22T10:00:00Z</updated>
  </entry></feed>`;
  const atomParsed = parseFeedXml(atom, { feedUrl: 'https://example.com/atom.xml' });
  assert.equal(atomParsed.items.length, 1);
  assert.equal(atomParsed.items[0].url, 'https://example.com/atom-1');
  assert.equal(atomParsed.items[0].snippet.includes('website redesign'), true);
});

test('collectWebSearchCandidates returns fallback without crashing when all sources fail', async () => {
  const result = await collectWebSearchCandidates({
    queries: [{ query: 'need website Kampala' }],
    feeds: [{ url: 'https://feeds.example.com/rss', name: 'Bad feed' }],
    maxQueriesToFetch: 1,
    fetchImpl: async () => { throw new Error('network down'); },
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(result.candidates.length, 0);
  assert.equal(result.fallback, 'Open & paste results');
  assert.ok(result.errors.length >= 1);
});

// ---------------------------------------------------------------------------
// Uganda directory adapter
// ---------------------------------------------------------------------------

test('directory listing parser extracts title/meta/contacts and flags missing websites', () => {
  const html = `<html><head>
    <title>Acme Clinic - Yellow Uganda</title>
    <meta name="description" content="Family clinic in Ntinda">
    </head><body>
    <h1>Acme Clinic</h1>
    <a href="tel:+256772123456">Call</a>
    <a href="mailto:info@acmeclinic.ug">Email</a>
    <a href="https://wa.me/256772123456">WhatsApp</a>
    <a href="https://acmeclinic.ug">Visit site</a>
    </body></html>`;
  const withSite = parseDirectoryListingHtml(html, 'https://yellow.ug/company/123/acme-clinic');
  assert.equal(withSite.source_type, 'uganda_directory');
  assert.match(withSite.website_url, /^https:\/\/acmeclinic\.ug\/?$/);
  assert.equal(withSite.website_status, 'exists');
  assert.ok(withSite.contact_hints.phones.includes('+256772123456'));

  const noSiteHtml = `<html><head><title>Acme Clinic</title></head><body>
    <h1>Acme Clinic</h1><a href="tel:+256772123456">Call</a></body></html>`;
  const noSite = parseDirectoryListingHtml(noSiteHtml, 'https://yellow.ug/company/123/acme-clinic');
  assert.equal(noSite.website_url, null);
  assert.equal(noSite.website_status, 'missing');
  assert.equal(noSite.signal_strength, 'business_prospect');
});

test('directory importer flags broken websites and rejects private URLs', async () => {
  const listingHtml = `<html><head><title>Broken Site Salon</title></head><body>
    <h1>Broken Site Salon</h1><a href="tel:+256772123456">Call</a>
    <a href="https://broken-site.example">Website</a></body></html>`;
  const fetchImpl = async (url) => {
    if (url.startsWith('https://yellow.ug/')) {
      return fakeResponse(listingHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    return fakeResponse('not found', { status: 404, headers: { 'content-type': 'text/html' } });
  };
  const candidate = await importDirectoryUrl('https://yellow.ug/company/55/broken-site-salon', {
    fetchImpl,
    lookup: PUBLIC_LOOKUP,
  });
  assert.equal(candidate.website_status, 'broken');
  assert.equal(candidate.signal_strength, 'business_prospect');
  assert.ok(candidate.source_meta.website_health);
  assert.equal(candidate.source_meta.website_health.status, 'broken');

  await assert.rejects(
    importDirectoryUrl('http://192.168.0.5/listing', { lookup: PUBLIC_LOOKUP }),
    (err) => err instanceof UrlSafetyError && err.code === 'BLOCKED_PRIVATE_ADDRESS'
  );
});

test('structured directory intake normalizes entries and flags missing website', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const candidate = normalizeDirectoryEntry({
    name: 'Ntinda Hardware',
    phone: '0772123456',
    email: 'sales@ntindahardware.ug',
    snippet: 'Hardware store in Ntinda Kampala',
    source_url: 'https://yellow.ug/company/9/ntinda-hardware',
  }, { now });
  assert.equal(candidate.source_type, 'uganda_directory');
  assert.equal(candidate.website_status, 'missing');
  assert.equal(candidate.signal_strength, 'business_prospect');
  assert.ok(candidate.contact_hints.phones.includes('+256772123456'));
});
