import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeUrl,
  validatePublicUrl,
  safeFetch,
  isPrivateIp,
  isGatedSocialHost,
  UrlSafetyError,
} from '../src/sources/urlSafety.js';
import { captureSignal } from '../src/services/signals/capture-service.js';

const PUBLIC_IP_URL = 'http://93.184.216.34/';
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

function htmlResponse(html, { status = 200, contentType = 'text/html; charset=utf-8', headers = {} } = {}) {
  const h = new Headers({ 'content-type': contentType, ...headers });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: h,
    text: async () => html,
  };
}

test('assertSafeUrl blocks private, loopback, link-local, CGNAT and metadata IPs', () => {
  const blocked = [
    'http://127.0.0.1/', 'http://10.0.0.1/', 'http://172.16.0.1/', 'http://172.31.255.255/',
    'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/',
    'http://0.0.0.0/', 'http://224.0.0.1/', 'http://[::1]/', 'http://[::]/',
    'http://[fc00::1]/', 'http://[fd12:3456::1]/', 'http://[fe80::1]/',
    'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/',
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafeUrl(url), (err) => err instanceof UrlSafetyError, url);
  }
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('not-an-ip'), true);
});

test('assertSafeUrl blocks internal hostnames, credentials, non-standard ports and bad schemes', () => {
  const blocked = [
    'http://localhost/', 'http://foo.localhost/', 'http://printer.local/',
    'http://metadata.google.internal/', 'http://service.internal/', 'http://intranet.lan/',
    'http://user:pass@example.com/', 'http://example.com:8080/', 'https://example.com:8443/',
    'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,<h1>x</h1>',
    'ftp://example.com/', 'gopher://example.com/', 'ws://example.com/',
    'http://example.com/\nX-Injected: 1', '', 'not a url',
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafeUrl(url), (err) => err instanceof UrlSafetyError, url);
  }
  assert.equal(assertSafeUrl('https://example.com/path').hostname, 'example.com');
  assert.equal(assertSafeUrl('http://93.184.216.34/').protocol, 'http:');
});

test('gated social platforms are refused by default and can only be flagged explicitly', () => {
  for (const host of ['facebook.com', 'www.instagram.com', 'linkedin.com', 'x.com', 'wa.me']) {
    assert.equal(isGatedSocialHost(host), true);
    assert.throws(() => assertSafeUrl(`https://${host}/post/1`), (err) => err.code === 'GATED_PLATFORM');
  }
  assert.equal(assertSafeUrl('https://facebook.com/page', { allowGated: true }).hostname, 'facebook.com');
});

test('validatePublicUrl blocks hostnames that resolve to private addresses and DNS failures', async () => {
  await assert.rejects(
    validatePublicUrl('https://rebind.example.com/', { lookup: async () => [{ address: '127.0.0.1', family: 4 }] }),
    (err) => err instanceof UrlSafetyError && err.code === 'BLOCKED_PRIVATE_ADDRESS',
  );
  await assert.rejects(
    validatePublicUrl('https://dual.example.com/', {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }],
    }),
    (err) => err.code === 'BLOCKED_PRIVATE_ADDRESS',
  );
  await assert.rejects(
    validatePublicUrl('https://nx.example.com/', { lookup: async () => { throw new Error('NXDOMAIN'); } }),
    (err) => err.code === 'DNS_FAILED',
  );
  const ok = await validatePublicUrl('https://ok.example.com/', { lookup: publicLookup });
  assert.equal(ok.addresses[0], '93.184.216.34');
});

test('safeFetch rejects redirects to private addresses and non-http schemes', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return htmlResponse('', { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  };
  await assert.rejects(
    safeFetch(PUBLIC_IP_URL, { fetchImpl, lookup: publicLookup }),
    (err) => err instanceof UrlSafetyError && err.code === 'BLOCKED_PRIVATE_ADDRESS',
  );
  assert.equal(calls, 1, 'redirect target must not be fetched');

  const fileRedirect = async () => htmlResponse('', { status: 302, headers: { location: 'file:///etc/passwd' } });
  await assert.rejects(
    safeFetch(PUBLIC_IP_URL, { fetchImpl: fileRedirect, lookup: publicLookup }),
    (err) => err.code === 'INVALID_SCHEME',
  );

  const socialRedirect = async () => htmlResponse('', { status: 301, headers: { location: 'https://facebook.com/login' } });
  await assert.rejects(
    safeFetch(PUBLIC_IP_URL, { fetchImpl: socialRedirect, lookup: publicLookup }),
    (err) => err.code === 'GATED_PLATFORM',
  );
});

test('safeFetch limits redirect hops, times out and truncates oversized bodies', async () => {
  let redirects = 0;
  const loop = async () => {
    redirects += 1;
    return htmlResponse('', { status: 302, headers: { location: PUBLIC_IP_URL } });
  };
  await assert.rejects(
    safeFetch(PUBLIC_IP_URL, { fetchImpl: loop, lookup: publicLookup, maxRedirects: 2 }),
    (err) => err.code === 'TOO_MANY_REDIRECTS',
  );
  assert.equal(redirects, 3);

  const hang = async (_url, opts) => new Promise((_resolve, reject) => {
    opts.signal.addEventListener('abort', () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    });
  });
  await assert.rejects(
    safeFetch(PUBLIC_IP_URL, { fetchImpl: hang, lookup: publicLookup, timeoutMs: 100 }),
    (err) => err instanceof UrlSafetyError && err.code === 'TIMEOUT',
  );

  const big = await safeFetch(PUBLIC_IP_URL, {
    fetchImpl: async () => htmlResponse('a'.repeat(500)),
    lookup: publicLookup,
    maxBytes: 100,
  });
  assert.equal(big.body.length, 100);
  assert.equal(big.truncated, true);

  const declared = await safeFetch(PUBLIC_IP_URL, {
    fetchImpl: async () => htmlResponse('small', { headers: { 'content-length': '999999' } }),
    lookup: publicLookup,
    maxBytes: 100,
  }).catch((e) => e);
  assert.ok(declared instanceof UrlSafetyError && declared.code === 'RESPONSE_TOO_LARGE');
});

test('safeFetch succeeds for public URLs with manual redirect validation and bot User-Agent', async () => {
  let seenUrl = null;
  let seenUa = null;
  const fetchImpl = async (url, opts) => {
    if (url.endsWith('/start')) {
      return htmlResponse('', { status: 301, headers: { location: 'http://93.184.216.34/final' } });
    }
    seenUrl = url;
    seenUa = opts.headers['User-Agent'];
    return htmlResponse('<html><title>Hello</title></html>');
  };
  const res = await safeFetch('http://93.184.216.34/start', { fetchImpl, lookup: publicLookup });
  assert.equal(res.status, 200);
  assert.equal(res.redirects, 1);
  assert.equal(seenUrl, 'http://93.184.216.34/final');
  assert.match(seenUa, /RayaattaLeadsBot/);
});

test('capture-service blocks SSRF targets before any fetch is attempted', async () => {
  let fetchCalled = false;
  const fakeSupabase = { from: () => { throw new Error('should not touch DB'); } };
  const fetchImpl = async () => { fetchCalled = true; return htmlResponse('<title>x</title>'); };
  const blocked = [
    'http://127.0.0.1/admin', 'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/', 'http://example.com:8080/',
    'file:///etc/passwd', 'https://facebook.com/post/1',
  ];
  for (const url of blocked) {
    await assert.rejects(
      captureSignal(fakeSupabase, 'owner-1', { url, source_type: 'quick_capture' }, { fetchImpl }),
      (err) => err.status === 400,
      url,
    );
  }
  assert.equal(fetchCalled, false, 'no network call may happen for blocked URLs');
});

test('capture-service URL fetch extracts metadata/contacts and respects response limits', async () => {
  let inserted = null;
  const fakeSupabase = {
    from(table) {
      return {
        insert(row) {
          inserted = { table, row };
          return {
            select() { return this; },
            async single() { return { data: { id: 'sig-1', ...row }, error: null }; },
          };
        },
      };
    },
  };
  const html = `<html><head><title>Kampala Dental Clinic</title>
    <meta name="description" content="Dental care in Ntinda, need a website">
    </head><body>
    <a href="tel:+256772123456">Call</a>
    <a href="mailto:hello@kampaladental.example">Email</a>
    <a href="https://wa.me/256772123456">WhatsApp</a>
    </body></html>`;
  const res = await captureSignal(
    fakeSupabase,
    'owner-1',
    { url: PUBLIC_IP_URL, source_type: 'quick_capture' },
    { fetchImpl: async () => htmlResponse(html), lookup: publicLookup },
  );
  assert.equal(inserted.table, 'lead_signals');
  assert.equal(res.signal.title, 'Kampala Dental Clinic');
  assert.equal(res.fetch.fetched, true);
  assert.ok(res.candidate.contact_hints.phones.includes('+256772123456'));
  assert.ok(res.candidate.contact_hints.emails.includes('hello@kampaladental.example'));
  assert.ok(res.candidate.contact_hints.whatsapp_links.some((u) => u.includes('wa.me')));
  assert.ok(res.candidate.intent_score >= 50);
});
