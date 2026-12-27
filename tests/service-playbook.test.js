import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProspectingPlaybook,
  computeServiceFit,
  getServicePlaybook,
  recommendServiceKey,
} from '../src/services/leads/service-playbook.js';

const ICP = { target_services: ['business_website', 'ecommerce_catalogue', 'website_redesign'] };

test('retail prospects are matched to catalogue work rather than a generic brochure site', () => {
  const lead = { business_name: 'Nansana Furniture Centre', category: 'Furniture shop', area: 'Nansana', website_status: 'no_website' };
  const playbook = getServicePlaybook(lead);
  assert.equal(recommendServiceKey(lead), 'ecommerce_catalogue');
  assert.equal(playbook.service_key, 'ecommerce_catalogue');
  assert.equal(playbook.offer_name, 'Product catalogue and online enquiries');
  assert.equal(playbook.segment_name, 'Furniture, hardware and specialist retail');
  assert.match(playbook.pitch_angle, /catalogue/i);
  assert.ok(playbook.deliverables.some((item) => /WhatsApp/i.test(item)));
});

test('existing websites with observed issues are matched to redesign work', () => {
  const lead = {
    business_name: 'Example Clinic', category: 'Clinic', website_url: 'https://example.ug', website_status: 'exists',
    website_audit: { requested_url: 'https://example.ug', checks: [{ key: 'contact', label: 'Enquiry route', status: 'warning' }] },
  };
  assert.equal(recommendServiceKey(lead), 'website_redesign');
  assert.equal(getServicePlaybook(lead).service_key, 'website_redesign');
});

test('service fit distinguishes verified evidence from a suggested category fit', () => {
  const unverified = computeServiceFit({ category: 'Hotel', website_status: 'no_website' }, ICP);
  const verified = computeServiceFit({ category: 'Hotel', website_status: 'no_website', verified_at: '2026-12-20T10:00:00.000Z' }, ICP);
  assert.ok(verified.score > unverified.score);
  assert.equal(verified.confidence, 'verified');
  assert.equal(unverified.confidence, 'source_recorded');
  assert.match(unverified.gaps.join(' '), /confirm/i);
});

test('static homepage audit flags are source-recorded, not falsely marked manually verified', () => {
  const lead = {
    category: 'Hotel', website_url: 'https://example.ug', website_status: 'exists',
    website_audit: { requested_url: 'https://example.ug', checks: [{ key: 'contact', label: 'Enquiry route', status: 'warning' }] },
  };
  const fit = computeServiceFit(lead, ICP);
  assert.equal(fit.confidence, 'source_recorded');
  assert.match(fit.gaps.join(' '), /real phone|manually/i);
  const playbook = getServicePlaybook(lead);
  assert.match(playbook.evidence_note, /static homepage HTML check/i);
});

test('prospecting playbook includes focused Uganda service segments and usable search links', () => {
  const plays = buildProspectingPlaybook();
  assert.ok(plays.length >= 5);
  assert.ok(plays.some((item) => item.id === 'retail-catalogues'));
  assert.ok(plays.every((item) => item.areas.includes('Nansana')));
  assert.ok(plays.every((item) => item.qualify_when.length > 0 && item.avoid_when.length > 0));
  assert.ok(plays.flatMap((item) => item.searches).every((search) => search.url.startsWith('https://www.google.com/search?q=') && search.maps_url.startsWith('https://www.google.com/maps/search/')));
});
