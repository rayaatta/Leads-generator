import { ApiError } from '../../utils/http.js';
import { safeFetch, UrlSafetyError } from '../../sources/urlSafety.js';

const MAX_HTML_BYTES = 450 * 1024;
const FETCH_TIMEOUT_MS = 7000;
const AUDIT_USER_AGENT = 'RayaattaLeadsWebsiteAudit/1.0 (+public homepage checks)';

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_match, code) => { const point = Number(code); return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''; })
    .replace(/&#x([\da-f]+);/gi, (_match, code) => { const point = parseInt(code, 16); return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''; });
}

function stripTags(value) {
  return decodeEntities(String(value || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function metaContent(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta\\b[^>]*\\bname=["']${escaped}["'][^>]*\\bcontent=["']([^"']*)["'][^>]*>`, 'i'),
    new RegExp(`<meta\\b[^>]*\\bcontent=["']([^"']*)["'][^>]*\\bname=["']${escaped}["'][^>]*>`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return decodeEntities(match[1]).trim();
  }
  return '';
}

function check(key, label, status, observation, recommendation = '') {
  return { key, label, status, observation, recommendation };
}

function buildChecks({ html, finalUrl, httpStatus, truncated }) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 300) : '';
  const description = metaContent(html, 'description');
  const viewport = /<meta\b[^>]*name=["']viewport["'][^>]*>/i.test(html)
    || /<meta\b[^>]*content=["'][^"']*width\s*=\s*device-width[^"']*["'][^>]*name=["']viewport["']/i.test(html);
  const lang = /<html\b[^>]*\blang=["'][^"']+["']/i.test(html);
  const h1Count = [...html.matchAll(/<h1\b[^>]*>/gi)].length;
  const images = [...html.matchAll(/<img\b([^>]*)>/gi)].map((match) => match[1]);
  const missingAlt = images.filter((attributes) => !/\balt\s*=/i.test(attributes)
    || /\balt\s*=\s*["']\s*["']/i.test(attributes)).length;
  const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
  const ctaText = [...anchors, ...buttons].map((match) => stripTags(match[2])).join(' ');
  const hrefs = anchors.map((match) => {
    const href = match[1].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    return href ? href[1].trim() : '';
  }).filter(Boolean);
  const hasContactLink = hrefs.some((href) => /^(?:mailto:|tel:)/i.test(href)
    || /(?:contact|book|booking|quote|enquir|inquir|call|appointment)/i.test(href));
  const hasWhatsapp = hrefs.some((href) => /wa\.me|api\.whatsapp\.com/i.test(href));
  const hasForm = /<form\b/i.test(html);
  const hasCta = /\b(contact|book|booking|quote|enquir|inquir|call|appointment|order|reserve|get started|request)\b/i.test(ctaText);
  const secure = new URL(finalUrl).protocol === 'https:';

  const checks = [
    check('availability', 'Homepage response', httpStatus >= 200 && httpStatus < 300 ? 'pass' : 'fail',
      `Homepage returned HTTP ${httpStatus}.`, httpStatus >= 400 ? 'Review the hosting configuration and confirm the page is publicly accessible.' : ''),
    check('https', 'HTTPS connection', secure ? 'pass' : 'warning',
      secure ? 'The final page URL uses HTTPS.' : 'The final page URL uses HTTP, not HTTPS.', secure ? '' : 'Enable HTTPS and redirect HTTP traffic to the secure version.'),
    check('title', 'Page title', title ? 'pass' : 'warning',
      title ? `Title found: “${title}”.` : 'No HTML title was found.', title ? '' : 'Add a concise, descriptive title for the business and its main service.'),
    check('description', 'Search description', description ? 'pass' : 'warning',
      description ? 'A meta description is present.' : 'No meta description was found.', description ? '' : 'Add a clear description of the business and the action visitors can take.'),
    check('viewport', 'Mobile viewport declaration', viewport ? 'pass' : 'warning',
      viewport ? 'A viewport meta tag is present.' : 'No standard viewport meta tag was found.', viewport ? '' : 'Add a responsive viewport declaration. This is a markup signal, not a real-device layout test.'),
    check('language', 'Document language', lang ? 'pass' : 'info',
      lang ? 'The HTML document declares a language.' : 'No language attribute was found on the HTML element.', lang ? '' : 'Set the document language, for example lang="en", to help assistive technology.'),
    check('heading', 'Main page heading', h1Count === 1 ? 'pass' : 'warning',
      h1Count === 0 ? 'No H1 heading was found.' : `${h1Count} H1 heading${h1Count === 1 ? '' : 's'} found.`, h1Count === 1 ? '' : 'Use one clear primary page heading and structure supporting content with H2/H3 headings.'),
    check('contact', 'Contact or enquiry route', hasContactLink || hasWhatsapp || hasForm ? 'pass' : 'warning',
      hasContactLink || hasWhatsapp || hasForm
        ? `A contact route was detected${hasWhatsapp ? ' (including WhatsApp)' : ''}${hasForm ? ' (form detected)' : ''}.`
        : 'No obvious contact link, WhatsApp link or form was detected.', hasContactLink || hasWhatsapp || hasForm ? '' : 'Make it easy to call, message or submit an enquiry from the homepage.'),
    check('cta', 'Clear call to action', hasCta ? 'pass' : 'warning',
      hasCta ? 'A link or button contains a common action phrase.' : 'No common action phrase was found in link or button text.', hasCta ? '' : 'Add a specific action such as Call, Book, Request a quote or WhatsApp.'),
  ];

  if (images.length > 0) {
    checks.push(check('image_alt', 'Image alternative text', missingAlt === 0 ? 'pass' : 'warning',
      missingAlt === 0 ? `${images.length} image${images.length === 1 ? '' : 's'} include alt attributes.` : `${missingAlt} of ${images.length} images have missing or empty alt attributes.`,
      missingAlt === 0 ? '' : 'Add meaningful alternative text to informative images. Use empty alt text only for decorative images.'));
  } else {
    checks.push(check('image_alt', 'Image alternative text', 'info', 'No image elements were found in the inspected homepage HTML.'));
  }

  if (truncated) {
    checks.push(check('inspection_limit', 'Inspection coverage', 'warning',
      'The homepage HTML exceeded the inspection size limit and was truncated.',
      'Review the full page manually. Some links, images or markup may not have been inspected.'));
  } else {
    checks.push(check('inspection_limit', 'Inspection coverage', 'pass',
      'The homepage HTML was inspected within the configured response limit.'));
  }

  return {
    title,
    description,
    checks,
    secure,
    metrics: {
      h1_count: h1Count,
      image_count: images.length,
      images_missing_alt: missingAlt,
      has_contact_link: hasContactLink,
      has_whatsapp: hasWhatsapp,
      has_form: hasForm,
      has_cta: hasCta,
    },
  };
}

export async function runHomepageAudit(rawUrl, {
  fetchImpl = globalThis.fetch,
  lookup,
  now = () => new Date(),
  timeoutMs = FETCH_TIMEOUT_MS,
  maxBytes = MAX_HTML_BYTES,
} = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new ApiError(400, 'WEBSITE_URL_REQUIRED', 'Add a website URL before running the homepage audit.');
  }

  let response;
  try {
    response = await safeFetch(rawUrl, {
      fetchImpl,
      lookup,
      timeoutMs,
      maxBytes,
      headers: { 'User-Agent': AUDIT_USER_AGENT },
    });
  } catch (error) {
    if (error instanceof UrlSafetyError && [
      'INVALID_URL', 'INVALID_SCHEME', 'BLOCKED_PORT', 'BLOCKED_HOST',
      'BLOCKED_PRIVATE_ADDRESS', 'GATED_PLATFORM',
    ].includes(error.code)) {
      const gated = error.code === 'GATED_PLATFORM';
      throw new ApiError(400, 'WEBSITE_URL_BLOCKED', gated
        ? 'Social and messaging profile URLs cannot be audited as business websites.'
        : 'This URL could not be fetched safely. Check that it is a public website using a standard HTTP or HTTPS port.');
    }
    throw new ApiError(422, 'WEBSITE_AUDIT_FAILED', 'The public homepage could not be inspected. It may be offline, too large, slow to respond or redirect too many times.');
  }

  if (!/text\/html|application\/xhtml/i.test(response.contentType || '')) {
    throw new ApiError(422, 'WEBSITE_NOT_HTML', 'The URL did not return an HTML homepage that can be audited.');
  }
  const html = String(response.body || '');
  if (!html.trim()) throw new ApiError(422, 'WEBSITE_EMPTY', 'The homepage returned an empty HTML response.');

  const inspected = buildChecks({
    html,
    finalUrl: response.url,
    httpStatus: response.status,
    truncated: response.truncated,
  });
  const scorable = inspected.checks.filter((item) => !['info'].includes(item.status));
  const passed = scorable.filter((item) => item.status === 'pass').length;
  const score = scorable.length ? Math.round((passed / scorable.length) * 100) : 0;

  return {
    version: '2026-12-v1',
    scope: 'Public homepage HTML only',
    requested_url: rawUrl.trim(),
    final_url: response.url,
    checked_at: now().toISOString(),
    http_status: response.status,
    response_bytes_inspected: Buffer.byteLength(html, 'utf8'),
    truncated: Boolean(response.truncated),
    technical_score: score,
    title: inspected.title,
    description: inspected.description,
    secure: inspected.secure,
    metrics: inspected.metrics,
    checks: inspected.checks,
    limitations: [
      'This is a static HTML inspection, not a browser-based visual or responsive test.',
      'It does not run Lighthouse, measure Core Web Vitals, inspect authenticated pages or crawl the full site.',
      'A detected link or form is not proof that the enquiry flow works end to end.',
    ],
  };
}
