import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTemplateDraft, pickPortfolio, generateOutreachDraft } from '../src/services/outreach/draft-service.js';
import { validateLeadInput, validateDiscoveryInput, validateIcpInput, validateFollowUpInput } from '../src/middleware/validate.js';

const baseLead = {
  business_name: 'Ntinda Family Pharmacy',
  category: 'Pharmacies',
  area: 'Ntinda',
  phone: '+256700111222',
  email: 'info@example.com',
  website_status: 'no_website',
  verified_at: '2026-12-05T09:00:00.000Z',
  website_assessment: { mobile_usability: true },
  notes: 'Owner mentioned they want more enquiries.',
};

test('portfolio matching picks the most relevant demonstration project', () => {
  assert.equal(pickPortfolio({ category: 'Pharmacies', business_name: 'Prenam' }).name, 'Prenam Pharmacy');
  assert.equal(pickPortfolio({ category: 'Clinics', business_name: 'Mirembe Clinic' }).name, 'Mirembe Health');
  assert.equal(pickPortfolio({ category: 'Furniture shops', business_name: 'Kampala Carry' }).name, 'Kampala Carry');
  assert.equal(pickPortfolio({ category: 'Tour operator', business_name: 'Pearl Safari Tours' }).name, 'Uganda Family Tours');
  assert.equal(pickPortfolio({ category: 'Schools', business_name: 'Bright Future' }), null);
});

test('template draft uses verified facts and labels portfolio as concept work', () => {
  const score = { total: 60, classification: 'medium', recommended_service: 'business_website' };
  const { drafts, portfolio, provider, recommendedDemo } = buildTemplateDraft(baseLead, { industries: ['Pharmacies'] }, score);
  assert.equal(provider, 'template');
  assert.equal(portfolio.name, 'Prenam Pharmacy');
  assert.equal(recommendedDemo.name, 'Prenam Pharmacy');
  assert.match(drafts.whatsapp_initial, /does not have a website/i);
  assert.match(drafts.whatsapp_initial, /demonstration project/i);
  assert.match(drafts.email_professional, /^Subject:/);
  assert.match(drafts.whatsapp_short, /Prenam Pharmacy/);
  assert.match(drafts.email_professional, /prescription or refill requests/i);
  assert.match(drafts.why_good_prospect, /Verified observations/i);
  for (const key of ['whatsapp_initial', 'whatsapp_short', 'email_professional', 'follow_up', 'suggested_service', 'why_good_prospect']) {
    assert.ok(typeof drafts[key] === 'string' && drafts[key].length > 10, `${key} should be present`);
  }
});

test('template draft never claims a missing website for unverified or unverified-status leads', () => {
  const unverified = { ...baseLead, verified_at: null };
  const a = buildTemplateDraft(unverified, null, { total: 10, classification: 'low', recommended_service: 'business_website' });
  assert.doesNotMatch(a.drafts.whatsapp_initial, /does not have a website|no website/i);
  assert.match(a.drafts.why_good_prospect, /not marked as verified/i);

  const notChecked = { ...baseLead, website_status: 'not_verified', verified_at: null };
  const b = buildTemplateDraft(notChecked, null, { total: 10, classification: 'low', recommended_service: 'business_website' });
  assert.doesNotMatch(b.drafts.whatsapp_short, /no website|does not have a website/i);
});

test('generateOutreachDraft falls back to templates when AI is not configured', async () => {
  const result = await generateOutreachDraft({ lead: baseLead, icp: { industries: ['Pharmacies'] } });
  assert.equal(result.provider, 'template');
  assert.match(result.fallback_reason, /not configured/i);
  assert.ok(result.drafts.whatsapp_initial);
});

test('lead validation whitelists fields and rejects invalid input', () => {
  const bad = validateLeadInput({ business_name: '', category: 'Clinics', area: 'Kololo', email: 'nope', website_url: 'ftp://x', stage: 'Bogus' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.business_name);
  assert.ok(bad.errors.email);
  assert.ok(bad.errors.website_url);
  assert.ok(bad.errors.stage);

  const good = validateLeadInput({
    business_name: 'Acme Clinic', category: 'Clinics', area: 'Kololo',
    owner_id: 'attacker-id', opportunity_score: 100, score_reasons: { total: 100 }, website_status: 'exists',
  });
  assert.equal(good.ok, true);
  assert.equal('owner_id' in good.value, false);
  assert.equal('opportunity_score' in good.value, false);
  assert.equal('score_reasons' in good.value, false);
  assert.equal(good.value.website_status, 'exists');
});

test('discovery validation builds query and requires custom values for Other', () => {
  const res = validateDiscoveryInput({ category: 'Other', location: 'Ntinda', custom_category: 'Bakeries' });
  assert.equal(res.ok, true);
  assert.equal(res.value.query, 'Bakeries in Ntinda, Kampala, Uganda');
  const bad = validateDiscoveryInput({ category: 'Other', location: 'Other' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.custom_category);
  assert.ok(bad.errors.custom_location);
});

test('ICP and follow-up validation enforce allowed values', () => {
  const icp = validateIcpInput({ profile_name: 'Test', industries: ['Pharmacies'], target_services: ['business_website'], target_conditions: ['bad_value'] });
  assert.equal(icp.ok, false);
  assert.ok(icp.errors.target_conditions);

  const fu = validateFollowUpInput({ lead_id: 'not-a-uuid', title: '', due_at: 'not-a-date' });
  assert.equal(fu.ok, false);
  assert.ok(fu.errors.lead_id && fu.errors.title && fu.errors.due_at);
});
