import test from 'node:test';
import assert from 'node:assert/strict';
import { auditHtmlForRayaatta, runHomepageAudit } from '../src/services/leads/website-audit-service.js';

const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
const NOW = new Date('2026-12-25T10:00:00.000Z');

function htmlResponse(html, { status = 200, contentType = 'text/html; charset=utf-8' } = {}) {
  return new Response(html, { status, headers: { 'content-type': contentType } });
}


test('Rayaatta audit hooks distinguish HTTP, hosted domains, absent WhatsApp, mobile markup, WP bloat and spam', () => {
  const html = `<html><head></head><body><p>ghostwriter</p><div class="wp-content elementor">${'content '.repeat(40000)}</div></body></html>`;
  const result = auditHtmlForRayaatta('http://studio-demo.netlify.app', html, 3100);
  const keys = result.items.map((item) => item.key);
  for (const key of ['free_domain', 'https', 'whatsapp', 'wordpress_bloat', 'viewport', 'seo_spam']) {
    assert.ok(keys.includes(key), `expected ${key} to be detected`);
  }
  assert.ok(result.bonusScore >= 90);
  assert.equal(result.metrics.is_wordpress, true);
});

test('Rayaatta audit does not flag custom HTTPS sites with WhatsApp and valid viewport', () => {
  const html = `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><a href="https://wa.me/256700000001">WhatsApp</a></body></html>`;
  const result = auditHtmlForRayaatta('https://custom.example.ug', html, 600);
  assert.deepEqual(result.items, []);
  assert.equal(result.bonusScore, 0);
});

test('plain WhatsApp text does not count as a working booking or contact route', () => {
  const html = '<html><body><footer>Contact us on WhatsApp</footer></body></html>';
  const result = auditHtmlForRayaatta('https://custom.example.ug', html, 600);
  assert.ok(result.items.some((item) => item.key === 'whatsapp'));
});

test('actionable WhatsApp buttons are recognised as contact routes', async () => {
  const audit = await runHomepageAudit('https://example.ug', {
    lookup,
    now: () => NOW,
    fetchImpl: async () => htmlResponse('<html><head><meta name="viewport" content="width=device-width"></head><body><h1>Example</h1><button class="whatsapp-button">WhatsApp us</button></body></html>'),
  });
  assert.equal(audit.metrics.has_whatsapp, true);
  assert.equal(audit.checks.find((item) => item.key === 'contact').status, 'pass');
});

test('homepage audit reports observable HTML, security and enquiry signals without claiming a browser test', async () => {
  const html = `<!doctype html>
    <html lang="en"><head><title>Mirembe Clinic | Kampala</title>
    <meta name="description" content="Family healthcare in Kampala.">
    <meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body><h1>Welcome to Mirembe Clinic</h1>
    <a href="/contact">Contact our team</a><a href="tel:+256700000001">Call</a>
    <a href="https://wa.me/256700000001">WhatsApp us</a>
    <form action="/enquiry"><button type="submit">Request an appointment</button></form>
    <img src="clinic.jpg" alt="Reception at the clinic"></body></html>`;
  const audit = await runHomepageAudit('https://example.ug', {
    lookup,
    now: () => NOW,
    fetchImpl: async () => htmlResponse(html),
  });

  assert.equal(audit.version, '2026-12-v1');
  assert.equal(audit.technical_score, 100);
  assert.equal(audit.title, 'Mirembe Clinic | Kampala');
  assert.equal(audit.metrics.has_whatsapp, true);
  assert.equal(audit.metrics.has_form, true);
  assert.equal(audit.metrics.images_missing_alt, 0);
  assert.equal(audit.checked_at, NOW.toISOString());
  assert.match(audit.limitations.join(' '), /not a browser-based visual or responsive test/i);
});

test('homepage audit flags missing metadata, viewport and enquiry routes', async () => {
  const audit = await runHomepageAudit('http://example.ug', {
    lookup,
    now: () => NOW,
    fetchImpl: async () => htmlResponse('<html><head></head><body><h1>Business</h1><img src="one.jpg"></body></html>'),
  });
  const warningKeys = audit.checks.filter((item) => item.status === 'warning').map((item) => item.key);
  assert.ok(warningKeys.includes('https'));
  assert.ok(warningKeys.includes('title'));
  assert.ok(warningKeys.includes('description'));
  assert.ok(warningKeys.includes('viewport'));
  assert.ok(warningKeys.includes('contact'));
  assert.ok(warningKeys.includes('cta'));
  assert.ok(warningKeys.includes('image_alt'));
  assert.equal(audit.technical_score < 60, true);
});

test('homepage audit rejects private URLs and messaging-only profiles before fetching', async () => {
  let fetchCount = 0;
  await assert.rejects(
    runHomepageAudit('http://127.0.0.1/admin', { fetchImpl: async () => { fetchCount += 1; } }),
    (error) => error.code === 'WEBSITE_URL_BLOCKED' && error.status === 400,
  );
  await assert.rejects(
    runHomepageAudit('https://www.linkedin.com/company/example', { fetchImpl: async () => { fetchCount += 1; } }),
    (error) => error.code === 'WEBSITE_URL_BLOCKED' && error.status === 400,
  );
  assert.equal(fetchCount, 0);
});

test('homepage audit refuses non-HTML content instead of pretending to inspect it', async () => {
  await assert.rejects(
    runHomepageAudit('https://example.ug/document.pdf', {
      lookup,
      fetchImpl: async () => htmlResponse('%PDF-1.4', { contentType: 'application/pdf' }),
    }),
    (error) => error.code === 'WEBSITE_NOT_HTML' && error.status === 422,
  );
});

test('website audit persists a timestamped report and a timeline entry for the lead owner', async () => {
  const { createFakeSupabase } = await import('./helpers/fake-supabase.js');
  const { runAndSaveWebsiteAudit } = await import('../src/services/leads/lead-service.js');
  const leadId = '88888888-8888-4888-8888-888888888888';
  const db = createFakeSupabase({
    leads: [{
      id: leadId, owner_id: 'owner-1', business_name: 'Audit Test Ltd',
      category: 'Professional services', area: 'Kampala',
      website_url: 'https://example.ug', website_status: 'exists', stage: 'New',
    }],
    icp_profiles: [],
    lead_activities: [],
  });
  const result = await runAndSaveWebsiteAudit(db, 'owner-1', leadId, {
    lookup,
    now: () => NOW,
    fetchImpl: async () => htmlResponse('<html lang="en"><head><title>Example</title><meta name="viewport" content="width=device-width"></head><body><h1>Example</h1><a href="/contact">Contact</a></body></html>'),
  });

  assert.equal(result.lead.website_audit_at, NOW.toISOString());
  assert.equal(db.rows.leads[0].website_audit.technical_score, result.audit.technical_score);
  assert.equal(db.rows.leads[0].sales_intelligence.version, '2026-12-v6');
  assert.equal(db.rows.lead_activities[0].activity_type, 'website_audit');
  assert.equal(db.rows.lead_activities[0].owner_id, 'owner-1');
});
