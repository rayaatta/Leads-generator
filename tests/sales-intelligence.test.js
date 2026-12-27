import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSalesIntelligence } from '../src/services/leads/sales-intelligence-service.js';
import { getFeedbackSummary, recordLeadOutcome } from '../src/services/leads/feedback-service.js';
import { createFakeSupabase } from './helpers/fake-supabase.js';

const NOW = new Date('2026-12-25T10:00:00.000Z');

const ICP = {
  industries: ['Clinics', 'Pharmacies'],
  locations: ['Kampala', 'Ntinda'],
  target_conditions: ['no_website', 'needs_improvement'],
  target_services: ['business_website', 'website_redesign'],
};

test('sales intelligence combines the five dimensions with clear verified evidence', () => {
  const result = computeSalesIntelligence({
    business_name: 'Mirembe Dental Clinic',
    category: 'Dental clinic',
    area: 'Ntinda',
    website_status: 'no_website',
    verified_at: '2026-12-20T10:00:00.000Z',
    intent_signal: 'We are looking for a web developer to build a website for our clinic in Kampala.',
    signal_date: '2026-12-22T10:00:00.000Z',
    intent_score: 85,
    phone: '+256700000001',
    email: 'hello@example.ug',
    contact_verified_at: '2026-12-23T10:00:00.000Z',
    decision_maker_name: 'Jane Example',
    decision_maker_title: 'Managing Director',
    decision_maker_source_url: 'https://example.ug/about',
    decision_maker_verified_at: '2026-12-23T10:00:00.000Z',
    stage: 'Ready to Contact',
  }, ICP, { now: NOW });

  assert.equal(result.version, '2026-12-v6');
  assert.ok(result.overall_score >= 80);
  assert.equal(result.priority_tier, 'priority');
  assert.equal(result.dimensions.opportunity_gap.confidence, 'verified');
  assert.equal(result.dimensions.buying_intent.confidence, 'source_recorded');
  assert.equal(result.dimensions.contact_confidence.confidence, 'verified');
  assert.ok(result.dimensions.service_fit.score >= 60);
  assert.ok(result.service_opportunity_score >= 70);
  assert.equal(result.service_opportunity_tier, 'pursue');
  assert.equal(result.service_playbook.service_key, 'business_website');
  assert.ok(result.next_actions.some((action) => action.includes('audit')));
  assert.equal(result.can_contact, true);
});

test('unverified website and contact details are not described as confirmed', () => {
  const result = computeSalesIntelligence({
    business_name: 'Local Business',
    category: 'Restaurant',
    area: 'Kampala',
    website_status: 'no_website',
    phone: '+256700000001',
    stage: 'New',
  }, null, { now: NOW });

  assert.equal(result.dimensions.icp_fit.confidence, 'unknown');
  assert.equal(result.dimensions.opportunity_gap.confidence, 'inferred');
  assert.match(result.dimensions.opportunity_gap.evidence.join(' '), /not been verified/i);
  assert.equal(result.dimensions.contact_confidence.confidence, 'source_recorded');
  assert.match(result.dimensions.contact_confidence.gaps.join(' '), /not independently verified/i);
  assert.ok(result.dimensions.buying_intent.score < 35);
  assert.equal(result.confidence, 'low');
});

test('current homepage audit findings contribute evidence and can suggest a redesign', () => {
  const base = {
    website_url: 'https://example.ug',
    website_status: 'exists',
    stage: 'New',
  };
  const withoutAudit = computeSalesIntelligence(base, ICP, { now: NOW });
  const withAudit = computeSalesIntelligence({
    ...base,
    website_audit: {
      requested_url: 'https://example.ug',
      checks: [
        { key: 'viewport', label: 'Mobile viewport declaration', status: 'warning' },
        { key: 'contact', label: 'Contact or enquiry route', status: 'warning' },
      ],
    },
  }, ICP, { now: NOW });
  assert.ok(withAudit.dimensions.opportunity_gap.score > withoutAudit.dimensions.opportunity_gap.score);
  assert.equal(withAudit.suggested_service, 'website_redesign');
  assert.match(withAudit.dimensions.opportunity_gap.evidence.join(' '), /Public homepage HTML checks|not a visual or conversion test/i);
});


test('homepage audit signals differentiate active websites and institution gaps remain capped', () => {
  const base = { website_url: 'https://demo.example', website_status: 'exists', stage: 'New' };
  const clean = computeSalesIntelligence(base, ICP, { now: NOW });
  const weak = computeSalesIntelligence({
    ...base,
    website_audit: {
      requested_url: 'https://demo.example',
      checks: [
        { key: 'viewport', label: 'Mobile viewport declaration', status: 'warning' },
        { key: 'contact', label: 'Contact route', status: 'warning' },
      ],
      rayaatta_sales_hooks: {
        bonus_score: 40,
        signals: ['HTTP-only website', 'No WhatsApp route detected'],
        items: [{ key: 'https', label: 'HTTP-only website' }, { key: 'whatsapp', label: 'No WhatsApp route detected' }],
      },
    },
  }, ICP, { now: NOW });
  assert.ok(weak.dimensions.opportunity_gap.score > clean.dimensions.opportunity_gap.score);
  assert.match(weak.dimensions.opportunity_gap.evidence.join(' '), /HTTP-only website/i);

  const institution = computeSalesIntelligence({
    business_name: 'Case Hospital', category: 'Hospital', website_status: 'no_website', stage: 'New',
  }, ICP, { now: NOW });
  assert.equal(institution.dimensions.opportunity_gap.score, 40);

  const institutionWithoutStatus = computeSalesIntelligence({
    business_name: 'Case Hospital', category: 'Hospital', stage: 'New',
  }, ICP, { now: NOW });
  assert.ok(institutionWithoutStatus.dimensions.opportunity_gap.score <= 40);
});

test('service opportunity prioritises a strong website gap even without an active buying-intent post', () => {
  const base = {
    business_name: 'Nansana Furniture Centre',
    category: 'Furniture shop',
    area: 'Nansana',
    website_status: 'no_website',
    verified_at: '2026-12-20T10:00:00.000Z',
    phone: '+256700000001',
    contact_verified_at: '2026-12-23T10:00:00.000Z',
    stage: 'New',
  };
  const quiet = computeSalesIntelligence(base, { industries: ['Retail'], locations: ['Nansana'], target_services: ['ecommerce_catalogue'] }, { now: NOW });
  const active = computeSalesIntelligence({ ...base, intent_signal: 'We need a product catalogue and online shop.', signal_date: '2026-12-24T10:00:00.000Z', intent_score: 90 }, { industries: ['Retail'], locations: ['Nansana'], target_services: ['ecommerce_catalogue'] }, { now: NOW });
  assert.ok(quiet.service_opportunity_score >= 70);
  assert.equal(quiet.service_opportunity_score, active.service_opportunity_score);
  assert.ok(active.dimensions.buying_intent.score > quiet.dimensions.buying_intent.score);
  assert.equal(quiet.service_playbook.service_key, 'ecommerce_catalogue');
});

test('old signals lose buying-intent and timing priority', () => {
  const result = computeSalesIntelligence({
    category: 'Clinic', area: 'Kampala',
    intent_signal: 'We need a new website for our clinic.',
    intent_score: 75,
    signal_date: '2026-08-01T10:00:00.000Z',
    website_status: 'not_verified',
    stage: 'New',
  }, ICP, { now: NOW });
  assert.ok(result.dimensions.buying_intent.score < 90);
  assert.ok(result.dimensions.timing.score < 50);
});

test('recent contact attempts are not overridden by Ready to Contact timing', () => {
  const result = computeSalesIntelligence({
    stage: 'Ready to Contact',
    last_contact_at: '2026-12-24T15:00:00.000Z',
    intent_signal: 'We need a new website for our clinic.',
    signal_date: '2026-12-24T10:00:00.000Z',
  }, ICP, { now: NOW });
  assert.ok(result.dimensions.timing.score <= 20);
  assert.match(result.dimensions.timing.evidence.join(' '), /avoid an immediate repeat/i);
});

test('closed and Do Not Contact leads are suppressed from sales priority', () => {
  for (const state of [{ stage: 'Won' }, { stage: 'Lost' }, { stage: 'Do Not Contact' }, { stage: 'New', do_not_contact: true }]) {
    const result = computeSalesIntelligence({
      category: 'Clinic', area: 'Kampala', phone: '+256700000001', ...state,
    }, ICP, { now: NOW });
    assert.equal(result.overall_score, 0);
    assert.equal(result.priority_tier, 'suppressed');
    assert.equal(result.can_contact, false);
    assert.deepEqual(result.next_actions, []);
  }
});

test('feedback records outcome, updates pipeline and builds small-sample-safe summaries', async () => {
  const leadId = '55555555-5555-4555-8555-555555555555';
  const db = createFakeSupabase({
    leads: [{ id: leadId, owner_id: 'owner-1', business_name: 'Clinic One', category: 'Clinics', area: 'Ntinda', source_type: 'google_places', stage: 'Contacted', updated_at: NOW.toISOString() }],
    lead_activities: [],
    lead_feedback: [],
  });
  const result = await recordLeadOutcome(db, 'owner-1', leadId, {
    outcome: 'meeting_booked', channel: 'whatsapp', reason: 'Asked to see examples', notes: 'Meeting next week',
  });
  assert.equal(result.stage, 'Interested');
  assert.equal(db.rows.leads[0].stage, 'Interested');
  assert.equal(db.rows.lead_feedback.length, 1);
  assert.equal(db.rows.lead_feedback[0].suggested_service, 'business_website');
  assert.equal(db.rows.lead_activities[0].activity_type, 'sales_outcome');

  const summary = await getFeedbackSummary(db, 'owner-1');
  assert.equal(summary.sample_size, 1);
  assert.equal(summary.responded, 1);
  assert.equal(summary.positive_outcomes, 1);
  assert.equal(summary.by_category[0].sample_size_small, true);
  assert.equal(summary.by_service[0].name, 'business_website');
  assert.match(summary.guidance, /not enough feedback/i);
});

test('feedback analytics are scoped to the authenticated owner', async () => {
  const db = createFakeSupabase({
    lead_feedback: [
      { owner_id: 'owner-1', outcome: 'won', category: 'Clinics', source_type: 'manual', area: 'Kampala' },
      { owner_id: 'owner-2', outcome: 'won', category: 'Hotels', source_type: 'manual', area: 'Entebbe' },
    ],
  });
  const summary = await getFeedbackSummary(db, 'owner-1');
  assert.equal(summary.sample_size, 1);
  assert.equal(summary.by_category[0].name, 'Clinics');
});

test('optional SQL migration adds audit evidence and owner-scoped outcome storage', async () => {
  const { readFile } = await import('node:fs/promises');
  const sql = await readFile(new URL('../supabase/migrations/003_sales_intelligence_feedback.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists website_audit jsonb/i);
  assert.match(sql, /add column if not exists sales_intelligence jsonb/i);
  assert.match(sql, /create table if not exists public\.lead_feedback/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /owner_id = auth\.uid\(\)/i);
});


test('directory discovery date is not treated as a fresh buying signal or timing event', () => {
  const result = computeSalesIntelligence({
    business_name: 'Kampala Dental Clinic', category: 'Dental clinic', area: 'Kampala',
    source_type: 'google_places', signal_date: NOW.toISOString(), intent_score: 65,
    intent_signal: 'Dental clinic in Kampala. Looking for a web developer? Phone 07721234567.',
    website_url: 'https://clinic.example.ug', website_status: 'exists', stage: 'New',
  }, ICP, { now: NOW });
  assert.ok(result.dimensions.buying_intent.score < 20);
  assert.match(result.dimensions.buying_intent.gaps.join(' '), /No buying-intent statement/i);
  assert.equal(result.dimensions.timing.score, 15);
  assert.match(result.dimensions.timing.gaps.join(' '), /No dated buying signal/i);
});
