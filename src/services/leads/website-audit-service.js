import { ApiError } from '../../utils/http.js';
import { safeFetch, UrlSafetyError } from '../../sources/urlSafety.js';

const MAX_HTML_BYTES = 450 * 1024;
const FETCH_TIMEOUT_MS = 7000;
const AUDIT_USER_AGENT = 'RayaattaLeadsWebsiteAudit/1.0 (+public homepage checks)';
const FREE_HOST_SUFFIXES = ['netlify.app', 'lovable.app', 'vercel.app', 'wixsite.com', 'blogspot.com', 'wordpress.com'];
const WORDPRESS_MARKERS = ['wp-content', 'wp-includes', 'elementor', 'revslider', 'wpbakery'];
const SEO_SPAM_TERMS = ['ghostwriter', 'masterarbeit', 'casino', 'viagra', 'cialis'];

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

function readMetaTag(html, name) {
  const tags = String(html || '').match(/<meta\b[^>]*>/gi) || [];
  const tag = tags.find((item) => {
    const match = item.match(/\bname\s*=\s*["']([^"']+)["']/i);
    return match && match[1].trim().toLowerCase() === name.toLowerCase();
  });
  if (!tag) return '';
  const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i);
  return content ? decodeEntities(content[1]).trim() : '';
}

/**
 * Identify the exact weaknesses Rayaatta can reasonably sell against from a
 * public homepage response. These are source-recorded signals, not proof of
 * conversion loss or a visual/mobile-browser audit.
 */
export function auditHtmlForRayaatta(url, html, responseTimeMs = 0) {
  const source = String(html || '');
  const lowerHtml = source.toLowerCase();
  const visibleText = stripTags(source).toLowerCase();
  const htmlSizeKb = Math.round(Buffer.byteLength(source, 'utf8') / 1024);
  let hostname = '';
  let protocol = '';
  try {
    const parsed = new URL(String(url || ''));
    hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    protocol = parsed.protocol;
  } catch { /* invalid URL is handled by the caller's safe fetch */ }

  const items = [];
  const add = (key, label, points, observation, recommendation) => {
    items.push({ key, label, points, observation, recommendation });
  };

  if (FREE_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))) {
    add('free_domain', 'Free or hosted subdomain', 25,
      `The site uses ${hostname}, a hosted subdomain rather than a custom business domain.`,
      'Offer a custom .co.ug or .com domain with hosting and a clean handover.');
  }

  if (protocol === 'http:') {
    add('https', 'HTTP-only website', 15,
      'The inspected homepage remains on HTTP rather than HTTPS.',
      'Configure an SSL certificate and redirect HTTP traffic to HTTPS.');
  }

  const hasWhatsappHref = /\bhref\s*=\s*["'][^"']*(?:wa\.me\/|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:\/\/)/i.test(source);
  const hasWhatsappAction = /<(?:a|button)\b[^>]*\b(?:whatsapp|wa-button|wa-link)[^>]*>/i.test(source)
    || /<(?:a|button)\b[^>]*>[\s\S]*?\bwhatsapp\b[\s\S]*?<\/(?:a|button)>/i.test(source);
  const hasWhatsapp = hasWhatsappHref || hasWhatsappAction;
  if (!hasWhatsapp) {
    add('whatsapp', 'No WhatsApp route detected', 15,
      'No WhatsApp link or visible WhatsApp contact route was found in the inspected HTML.',
      'Add a clear one-tap WhatsApp enquiry, booking or ordering action.');
  }

  const isWordPress = WORDPRESS_MARKERS.some((marker) => lowerHtml.includes(marker));
  if (isWordPress && (htmlSizeKb > 250 || Number(responseTimeMs) > 2500)) {
    add('wordpress_bloat', 'Heavy WordPress homepage response', 12,
      `WordPress markers were found and the homepage response was ${htmlSizeKb} KB in ${Math.round(Number(responseTimeMs) || 0)} ms.`,
      'Review theme, plugins and media weight; consider a lighter mobile-first implementation.');
  }

  const viewport = /<meta\b[^>]*>/gi;
  let hasViewport = false;
  for (const match of source.matchAll(viewport)) {
    const name = match[0].match(/\bname\s*=\s*["']([^"']+)["']/i);
    const content = match[0].match(/\bcontent\s*=\s*["']([^"']+)["']/i);
    if (name?.[1].toLowerCase() === 'viewport' && /width\s*=\s*device-width/i.test(content?.[1] || '')) {
      hasViewport = true;
      break;
    }
  }
  if (!hasViewport) {
    add('viewport', 'Missing mobile viewport declaration', 15,
      'No standard device-width viewport declaration was found in the homepage HTML.',
      'Add a responsive viewport declaration, then test the rendered site on an actual phone.');
  }

  const detectedSpam = SEO_SPAM_TERMS.filter((term) => new RegExp(`\\b${term}\\b`, 'i').test(visibleText));
  if (detectedSpam.length > 0) {
    add('seo_spam', 'Possible injected SEO spam', 20,
      `Suspicious unrelated terms were found in visible page text: ${detectedSpam.join(', ')}. This requires human review.`,
      'Inspect the page content, CMS accounts and injected links before sending an outreach claim.');
  }

  const bonusScore = Math.min(100, items.reduce((sum, item) => sum + item.points, 0));
  const grade = bonusScore >= 80 ? 'A' : bonusScore >= 65 ? 'B' : bonusScore >= 50 ? 'C' : 'D';
  return {
    signals: items.map((item) => item.label),
    items,
    bonusScore,
    grade,
    metrics: {
      hostname,
      protocol,
      html_size_kb: htmlSizeKb,
      response_time_ms: Math.max(0, Math.round(Number(responseTimeMs) || 0)),
      is_wordpress: isWordPress,
      has_whatsapp: hasWhatsapp,
      has_mobile_viewport: hasViewport,
      seo_spam_terms: detectedSpam,
    },
  };
}

function buildChecks({ html, finalUrl, httpStatus, truncated, responseTimeMs, rayaattaAudit }) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 300) : '';
  const description = metaContent(html, 'description') || readMetaTag(html, 'description');
  const viewport = Boolean(readMetaTag(html, 'viewport').match(/width\s*=\s*device-width/i));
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
  const actionElements = [...anchors, ...buttons];
  const hasWhatsapp = hrefs.some((href) => /wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|whatsapp:\/\//i.test(href))
    || actionElements.some((match) => /\bwhatsapp\b/i.test(stripTags(match[2])))
    || actionElements.some((match) => /\b(?:whatsapp|wa-button|wa-link)\b/i.test(match[1]));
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

  for (const item of rayaattaAudit.items) {
    checks.push(check(item.key, item.label, 'warning', item.observation, item.recommendation));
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
      has_whatsapp: hasWhatsapp || rayaattaAudit.metrics.has_whatsapp,
      has_form: hasForm,
      has_cta: hasCta,
      ...rayaattaAudit.metrics,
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
  const fetchStartedAt = Date.now();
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

  const responseTimeMs = Math.max(0, Date.now() - fetchStartedAt);
  const rayaattaAudit = auditHtmlForRayaatta(response.url, html, responseTimeMs);
  const inspected = buildChecks({
    html,
    finalUrl: response.url,
    httpStatus: response.status,
    truncated: response.truncated,
    responseTimeMs,
    rayaattaAudit,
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
    response_time_ms: responseTimeMs,
    response_bytes_inspected: Buffer.byteLength(html, 'utf8'),
    truncated: Boolean(response.truncated),
    technical_score: score,
    rayaatta_sales_hooks: {
      signals: rayaattaAudit.signals,
      items: rayaattaAudit.items,
      bonus_score: rayaattaAudit.bonusScore,
      grade: rayaattaAudit.grade,
      description: 'Commercial improvement signals from static HTML only; not a purchase prediction.',
    },
    title: inspected.title,
    description: inspected.description,
    secure: inspected.secure,
    metrics: inspected.metrics,
    checks: inspected.checks,
    limitations: [
      'This is a static HTML inspection, not a browser-based visual or responsive test.',
      'It does not run Lighthouse, measure Core Web Vitals, inspect authenticated pages or crawl the full site.',
      'A detected link or form is not proof that the enquiry flow works end to end.',
      'Sales-hook signals are heuristics from visible HTML and response timing. Confirm each finding before using it in outreach.',
    ],
  };
}
