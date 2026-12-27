import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScore, classifyScore, recommendedServiceFor, SCORE_WEIGHTS } from '../src/services/leads/scoring-service.js';

const verifiedLead = {
  business_name: 'Test Pharmacy',
  category: 'Pharmacies',
  area: 'Ntinda',
  website_status: 'no_website',
  verified_at: '2026-12-01T10:00:00.000Z',
  website_assessment: {
    mobile_usability: true,
    missing_business_info: true,
    missing_contact_options: true,
    no_product_catalogue: true,
  },
  phone: '+256700000000',
  email: 'hello@example.com',
};

test('scoring awards all configured points for fully verified observations', () => {
  const icp = { industries: ['Pharmacies'], locations: ['Ntinda'], target_services: ['business_website'] };
  const score = computeScore(verifiedLead, icp);
  assert.equal(score.total, 100);
  assert.equal(score.classification, 'high');
  assert.equal(score.reasons.length, 6);
  assert.equal(score.weights.no_website, SCORE_WEIGHTS.no_website);
  assert.equal(score.recommended_service, 'business_website');
  assert.ok(score.reasons.every((r) => r.points > 0 && r.evidence));
});

test('unverified observations earn zero points', () => {
  const score = computeScore({ ...verifiedLead, verified_at: null }, { industries: ['Pharmacies'] });
  // Only service fit (+10) can apply without verification; all website observations score 0.
  assert.equal(score.total, 10);
  assert.equal(score.reasons.length, 1);
  assert.equal(score.reasons[0].key, 'service_fit');
  assert.ok(score.missing_information.some((m) => /not been marked as verified/i.test(m)));
});

test('missing or not-verified website data does not claim a missing website', () => {
  const score = computeScore({ business_name: 'X', category: 'Salons', area: 'Kololo', website_status: 'not_verified' }, null);
  assert.equal(score.total, 10); // category present, no ICP -> general fit only
  assert.equal(score.reasons.some((r) => r.key === 'no_website'), false);
  assert.ok(score.missing_information.some((m) => /Website status has not been verified/i.test(m)));
});

test('service fit respects ICP target industries', () => {
  const icp = { industries: ['Clinics'] };
  const score = computeScore({ ...verifiedLead, category: 'Restaurants', website_assessment: {} }, icp);
  assert.equal(score.reasons.some((r) => r.key === 'service_fit'), false);
  assert.ok(score.missing_information.some((m) => /not in the current ICP target industries/i.test(m)));
});

test('classification thresholds are 70 high, 40 medium, below 40 low', () => {
  assert.equal(classifyScore(70), 'high');
  assert.equal(classifyScore(69), 'medium');
  assert.equal(classifyScore(40), 'medium');
  assert.equal(classifyScore(39), 'low');
});

test('recommended service reflects observed issues', () => {
  assert.equal(recommendedServiceFor({ website_status: 'no_website' }), 'business_website');
  assert.equal(recommendedServiceFor({ website_status: 'exists', website_assessment: { no_product_catalogue: true } }), 'ecommerce_catalogue');
  assert.equal(recommendedServiceFor({ website_status: 'exists', website_assessment: { outdated_design: true } }), 'website_redesign');
});
