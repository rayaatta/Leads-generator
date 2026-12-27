import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreStoredSignal } from '../src/services/signals/signal-scoring.js';

const NOW = new Date('2026-12-27T12:00:00.000Z');

test('stored directory signals are rescored without synthetic recency and include an auditable point breakdown', () => {
  const signal = scoreStoredSignal({
    source_type: 'google_places',
    title: 'Baksmiles Dental Kampala',
    snippet: 'Dental clinic in Kampala.',
    signal_date: NOW.toISOString(), // old crawl timestamp from earlier app versions
    website_url: 'https://baksmiles.netlify.app/',
    website_status: 'exists',
    phone: '+256703893291',
    category: 'Dental clinic',
    address: 'Makerere Hill Road, Kampala',
    rating: 4.6,
    review_count: 30,
  }, { now: NOW });

  assert.equal(signal.signal_strength, 'business_prospect');
  assert.equal(signal.why_matched.some((reason) => reason.toLowerCase().includes('recent')), false);
  assert.ok(signal.score_reason_codes.includes('existing_website_baseline'));
  assert.ok(signal.score_reason_codes.includes('website_free_subdomain'));
  assert.equal(signal.score_reasons.reduce((sum, reason) => sum + Number(reason.points || 0), 0), signal.lead_score);
});

test('a clean audited website receives an explicit negative opportunity explanation', () => {
  const signal = scoreStoredSignal({
    source_type: 'google_places', title: 'Mirembe Dental Clinic', category: 'Dental clinic',
    website_url: 'https://mirembe.example.ug', website_status: 'exists',
    website_audit: {
      requested_url: 'https://mirembe.example.ug', technical_score: 100,
      checks: [{ key: 'viewport', status: 'pass' }, { key: 'contact', status: 'pass' }],
      rayaatta_sales_hooks: { items: [], signals: [], bonus_score: 0 },
    },
  }, { now: NOW });
  assert.ok(signal.score_reason_codes.includes('existing_site_reduces_opportunity'));
  assert.ok(signal.score_reasons.some((reason) => reason.points < 0 && /passed the recorded homepage checks/i.test(reason.label)));
});
