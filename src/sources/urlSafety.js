import dns from 'node:dns/promises';
import net from 'node:net';

// ---------------------------------------------------------------------------
// Safe outbound fetching for public pages / feeds.
// ---------------------------------------------------------------------------
// The app never uses a headless browser and never fetches gated social
// platforms. Every user-supplied URL must pass these checks before a request
// is made, and every redirect target is re-validated (SSRF protection).

export const USER_AGENT = 'RayaattaLeadsBot/1.0 (+https://rayaatta.example/leads-bot; public lead research; contact: hello@rayaatta.example)';

export class UrlSafetyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'UrlSafetyError';
    this.code = code;
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.onion',
];

const GATED_SOCIAL_HOSTS = [
  'linkedin.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'threads.net',
  'snapchat.com',
  'wa.me', // WhatsApp click links are parsed as hints, never fetched as pages
];

function stripBrackets(host) {
  return String(host || '').replace(/^\[|\]$/g, '');
}

export function isGatedSocialHost(hostname) {
  const host = stripBrackets(hostname).toLowerCase().replace(/\.$/, '');
  return GATED_SOCIAL_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

function parseIpv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

function isPrivateIpv4(ip) {
  const nums = parseIpv4(ip);
  if (!nums) return true;
  const [a, b, c] = nums;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // documentation
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // documentation
  if (a === 203 && b === 0 && c === 113) return true; // documentation
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function isPrivateIpv6(rawIp) {
  const ip = stripBrackets(rawIp).toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  // IPv4-mapped / IPv4-compatible forms (::ffff:127.0.0.1 or ::ffff:7f00:1)
  const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDotted) return isPrivateIpv4(mappedDotted[1]);
  if (ip.startsWith('::ffff:')) {
    const hex = ip.slice(7);
    const m = hex.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (m) {
      const hi = parseInt(m[1], 16);
      const lo = parseInt(m[2], 16);
      const v4 = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
      return isPrivateIpv4(v4);
    }
    return true;
  }
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
  if (ip.startsWith('ff')) return true; // multicast
  if (ip.startsWith('2001:db8:')) return true; // documentation
  if (ip.startsWith('64:ff9b:')) return true; // NAT64
  if (ip.startsWith('100::')) return true; // discard
  return false;
}

export function isPrivateIp(ip) {
  const value = stripBrackets(ip).trim();
  const version = net.isIP(value);
  if (version === 4) return isPrivateIpv4(value);
  if (version === 6) return isPrivateIpv6(value);
  return true; // anything unparseable is treated as unsafe
}

/**
 * Synchronous structural validation. Resolves nothing; use validatePublicUrl
 * before actually making a network request.
 */
export function assertSafeUrl(rawUrl, { allowGated = false, maxLength = 2000 } = {}) {
  if (typeof rawUrl !== 'string') {
    throw new UrlSafetyError('INVALID_URL', 'URL must be text.');
  }
  const raw = rawUrl.trim();
  if (!raw || raw.length > maxLength) {
    throw new UrlSafetyError('INVALID_URL', 'URL is empty or too long.');
  }
  // Reject control characters and embedded whitespace early.
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) {
    throw new UrlSafetyError('INVALID_URL', 'URL contains invalid characters.');
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlSafetyError('INVALID_URL', 'Enter a valid http(s) URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlSafetyError('INVALID_SCHEME', 'Only http and https URLs are allowed.');
  }
  if (url.username || url.password) {
    throw new UrlSafetyError('INVALID_URL', 'URLs with embedded credentials are not allowed.');
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new UrlSafetyError('BLOCKED_PORT', 'Only standard web ports (80/443) are allowed.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) throw new UrlSafetyError('INVALID_URL', 'URL is missing a hostname.');
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new UrlSafetyError('BLOCKED_HOST', 'Local or internal hostnames are not allowed.');
  }
  if (net.isIP(stripBrackets(host))) {
    if (isPrivateIp(host)) {
      throw new UrlSafetyError('BLOCKED_PRIVATE_ADDRESS', 'Private or internal IP addresses are not allowed.');
    }
  }
  if (!allowGated && isGatedSocialHost(host)) {
    throw new UrlSafetyError('GATED_PLATFORM', 'Gated social platforms are not fetched. Paste the text or a public page instead.');
  }
  return url;
}

function normalizeLookupResult(result) {
  if (!result) return [];
  if (Array.isArray(result)) return result.map((r) => (typeof r === 'string' ? r : r?.address)).filter(Boolean);
  if (typeof result === 'string') return [result];
  if (result.address) return [result.address];
  return [];
}

/**
 * Validate URL structure AND resolve DNS, rejecting any private/internal
 * address (including hostnames that resolve to loopback/metadata).
 */
export async function validatePublicUrl(rawUrl, {
  lookup = dns.lookup,
  allowGated = false,
  maxLength = 2000,
} = {}) {
  const url = assertSafeUrl(rawUrl, { allowGated, maxLength });
  const host = stripBrackets(url.hostname);
  if (net.isIP(host)) {
    return { url, addresses: [host] };
  }
  let addresses;
  try {
    addresses = normalizeLookupResult(await lookup(host, { all: true, verbatim: true }));
  } catch (err) {
    throw new UrlSafetyError('DNS_FAILED', `Could not resolve host: ${err.message}`);
  }
  if (addresses.length === 0) {
    throw new UrlSafetyError('DNS_FAILED', 'Host did not resolve to any address.');
  }
  if (addresses.some((addr) => isPrivateIp(addr))) {
    throw new UrlSafetyError('BLOCKED_PRIVATE_ADDRESS', 'Host resolves to a private or internal address.');
  }
  return { url, addresses };
}

async function readLimitedBody(response, maxBytes) {
  const body = response?.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks = [];
    let total = 0;
    let truncated = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.slice(0, Math.max(0, value.byteLength - (total - maxBytes))));
          truncated = true;
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
        chunks.push(value);
      }
    } finally {
      try { reader.releaseLock?.(); } catch { /* ignore */ }
    }
    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { text: merged.toString('utf8'), truncated };
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    return { text: text.slice(0, maxBytes), truncated: true };
  }
  return { text, truncated: false };
}

/**
 * Fetch a public URL with SSRF protection, manual redirect validation,
 * strict timeout and a bounded response size. Throws UrlSafetyError on
 * unsafe URLs/redirects; throws Error on network/timeout failures.
 */
export async function safeFetch(rawUrl, {
  fetchImpl = globalThis.fetch,
  lookup = dns.lookup,
  timeoutMs = 8000,
  maxBytes = 512 * 1024,
  maxRedirects = 3,
  method = 'GET',
  body = undefined,
  accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.1',
  headers = {},
  allowGated = false,
  maxUrlLength = 2000,
  now = () => Date.now(),
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available.');
  }
  let currentUrl = String(rawUrl || '').trim();
  let redirects = 0;

  for (;;) {
    await validatePublicUrl(currentUrl, { lookup, allowGated, maxLength: maxUrlLength });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(100, timeoutMs));
    let response;
    try {
      const requestOptions = {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept,
          'Accept-Language': 'en',
          ...headers,
        },
      };
      if (body !== undefined && method !== 'GET' && method !== 'HEAD') requestOptions.body = body;
      response = await fetchImpl(currentUrl, requestOptions);
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new UrlSafetyError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`);
      }
      throw new Error(`Request failed: ${err?.message || 'network error'}`);
    }

    const status = Number(response.status) || 0;
    if (status >= 300 && status < 400) {
      clearTimeout(timer);
      const location = response.headers?.get?.('location') || response.headers?.location;
      // Drain/cancel body so sockets are released.
      try { await response.body?.cancel?.(); } catch { /* ignore */ }
      if (!location) throw new Error('Redirect response was missing a Location header.');
      if (redirects >= maxRedirects) {
        throw new UrlSafetyError('TOO_MANY_REDIRECTS', 'Too many redirects.');
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new UrlSafetyError('INVALID_URL', 'Redirect target is not a valid URL.');
      }
      // Re-validate scheme/host before following on the next loop iteration.
      assertSafeUrl(nextUrl, { allowGated, maxLength: maxUrlLength });
      currentUrl = nextUrl;
      redirects += 1;
      continue;
    }

    try {
      const contentType = response.headers?.get?.('content-type') || response.headers?.contentType || '';
      const declaredLength = Number(response.headers?.get?.('content-length') || response.headers?.contentLength || 0);
      if (declaredLength && declaredLength > maxBytes) {
        try { await response.body?.cancel?.(); } catch { /* ignore */ }
        throw new UrlSafetyError('RESPONSE_TOO_LARGE', 'Response exceeds the allowed size.');
      }
      const { text, truncated } = await readLimitedBody(response, maxBytes);
      clearTimeout(timer);
      return {
        ok: status >= 200 && status < 300,
        status,
        url: currentUrl,
        contentType,
        body: text,
        truncated,
        redirects,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new UrlSafetyError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`);
      }
      throw err;
    }
  }
}
