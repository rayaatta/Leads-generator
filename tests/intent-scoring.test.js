import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIntentScore,
  intentBadgeFor,
  INTENT_BADGES,
  NOT_A_FIT_REASONS,
  normalizeNotAFitReason,
  isValidNotAFitReason,
  INTENT_SCORE_WEIGHTS,
} from '../src/sources/intent-rules.js';
import { normalizeCandidate, scoreIntent, candidateIdentities } from '../src/sources/candidate.js';
import { computeIntentScore as computeSignalIntent } from '../src/services/signals/intent-service.js';

const NOW = new Date('2026-12-23T12:00:00.000Z');

test('intent score is bounded 0-100 and rewards explicit need, recency, Uganda and contact', () => {
  const best = computeIntentScore({
    text: 'Need a website for my clinic in Kampala. Call +256772123456',
    source_type: 'quick_capture',
    signal_date: NOW.toISOString(),
    contact_hints: { phones: ['+256772123456'] },
    now: NOW,
  });
  assert.equal(best.score, 100);
  assert.ok(best.score >= 0 && best.score <= 100);
  assert.equal(best.signal_strength, 'high_intent');
  assert.equal(best.badge, 'High Intent');
  assert.ok(best.reasons.length >= 4);
  assert.ok(best.reasons.some((r) => r.key === 'explicit_web_keyword' && r.points === INTENT_SCORE_WEIGHTS.keyword.explicit_need));
  assert.ok(best.reasons.every((r) => typeof r.label === 'string' && typeof r.evidence === 'string' && r.points > 0));
  assert.ok(best.matched_keywords.explicit_need.length > 0);
});

test('intent score awards zero when no evidence exists and never exceeds 100', () => {
  const empty = computeIntentScore({ text: 'random unrelated text', now: NOW });
  assert.equal(empty.score, 0);
  assert.equal(empty.reasons.length, 0);
  assert.equal(empty.signal_strength, 'business_prospect');
  assert.equal(empty.badge, 'Business Prospect');

  const old = computeIntentScore({
    text: 'Need a website in Kampala, call +256700000000',
    signal_date: '2024-01-01T00:00:00.000Z',
    contact_hints: { phones: ['+256700000000'] },
    now: NOW,
  });
  assert.ok(old.score <= 100 && old.score >= 0);
  assert.equal(old.reasons.some((r) => r.key === 'recency'), false);
});

test('recency tiers and Uganda phone-only fallback are scored deterministically', () => {
  const recent = computeIntentScore({
    text: 'Looking for a web developer',
    signal_date: '2026-12-20T00:00:00.000Z',
    now: NOW,
  });
  const mid = computeIntentScore({
    text: 'Looking for a web developer',
    signal_date: '2026-11-15T00:00:00.000Z',
    now: NOW,
  });
  const old = computeIntentScore({
    text: 'Looking for a web developer',
    signal_date: '2026-08-01T00:00:00.000Z',
    now: NOW,
  });
  assert.ok(recent.score > mid.score);
  assert.ok(mid.score > old.score);

  const phoneOnly = computeIntentScore({
    text: 'Call +256772123456 for web design',
    now: NOW,
  });
  assert.equal(phoneOnly.flags.uganda_match, false);
  assert.ok(phoneOnly.reasons.some((r) => r.key === 'uganda_phone'));
});

test('directory listings without a website produce Directory Lead badge', () => {
  const gap = computeIntentScore({
    title: 'Ntinda Clinic',
    snippet: 'Clinic in Ntinda, Kampala. Call +256772123456',
    source_type: 'uganda_directory',
    website_status: 'no_website',
    signal_date: NOW.toISOString(),
    contact_hints: { phones: ['+256772123456'] },
    now: NOW,
  });
  assert.equal(gap.signal_strength, 'directory_gap');
  assert.equal(gap.badge, 'Directory Lead');
  assert.equal(intentBadgeFor('directory_gap'), 'Directory Lead');
  assert.equal(intentBadgeFor('high_intent'), 'High Intent');
  assert.equal(intentBadgeFor('bogus'), null);
  assert.deepEqual(INTENT_BADGES, {
    high_intent: 'High Intent',
    medium_intent: 'Medium Intent',
    directory_gap: 'Directory Lead',
    business_prospect: 'Business Prospect',
  });
  assert.equal(gap.flags.is_directory_gap, true);
  assert.ok(gap.reasons.some((r) => r.key === 'directory_website_gap'));
});

test('Not-a-Fit reasons match spec labels and normalize slugs/labels', () => {
  assert.deepEqual(NOT_A_FIT_REASONS.map((r) => r.label), [
    'Has good website',
    'Too small / no budget',
    'Outside Uganda',
    'Not target industry',
    'Already contacted',
  ]);
  assert.equal(normalizeNotAFitReason('has_good_website'), 'has_good_website');
  assert.equal(normalizeNotAFitReason('Outside Uganda'), 'outside_uganda');
  assert.equal(normalizeNotAFitReason('unknown reason'), null);
  assert.equal(isValidNotAFitReason('Too small / no budget'), true);
  assert.equal(isValidNotAFitReason('nope'), false);
});

test('candidate scoring exposes why_matched and badges, and identities dedupe correctly', () => {
  const scored = scoreIntent({
    text: 'Need a website for my hotel in Kampala, call +256772123456',
    signal_date: NOW.toISOString(),
    source_type: 'quick_capture',
    contact_hints: { phones: ['+256772123456'] },
    now: NOW,
  });
  assert.ok(scored.intent_score >= 0 && scored.intent_score <= 100);
  assert.equal(scored.signal_strength, 'high_intent');
  assert.ok(Array.isArray(scored.why_matched));
  assert.ok(scored.why_matched.length > 0);
  assert.ok(scored.why_matched.every((s) => typeof s === 'string' && s.length > 0));

  const candidate = normalizeCandidate({
    source_type: 'quick_capture',
    source_name: 'Test',
    title: 'Kampala Hotel',
    snippet: 'Need a website. Call 0772123456 or email hello@hotel.example',
    source_url: 'https://example.com/post/1',
    signal_date: NOW.toISOString(),
  }, { now: NOW });
  assert.ok(candidate.intent_score >= 0 && candidate.intent_score <= 100);
  assert.ok(candidate.why_matched.length > 0);
  assert.ok(candidate.contact_hints.phones.includes('+256772123456'));
  const identities = candidateIdentities(candidate);
  assert.ok(identities.some((i) => i.startsWith('phone:')));
  assert.ok(identities.some((i) => i.startsWith('email:')));
  assert.ok(identities.some((i) => i.startsWith('url:')));
});

test('signals/intent-service also returns a bounded 0-100 score with reasons', () => {
  const best = computeSignalIntent({
    text: 'Need a website for my clinic in Kampala, call +256772123456',
    signal_date: NOW.toISOString(),
    contact_hints: { phones: ['+256772123456'] },
    source_type: 'quick_capture',
  });
  assert.ok(best.score >= 0 && best.score <= 100);
  assert.equal(best.score, 100);
  assert.equal(best.label, 'high_intent');
  assert.ok(best.reasons.some((r) => r.key === 'explicit_web_need'));
  const none = computeSignalIntent({ text: 'nothing relevant' });
  assert.equal(none.score, 0);
  assert.equal(none.label, 'low_intent');
  assert.deepEqual(none.reasons, []);
});


test('directory crawl timestamps never create recent high intent', () => {
  const directory = computeIntentScore({
    title: 'Kampala Dental Clinic',
    snippet: 'Dental clinic in Kampala. Call 07721234567.',
    source_type: 'google_places',
    signal_date: NOW.toISOString(),
    signal_date_is_observed: false,
    website_url: 'https://example-dental.ug',
    contact_hints: { phones: ['+256772123456'] },
    now: NOW,
  });
  assert.equal(directory.signal_strength, 'business_prospect');
  assert.equal(directory.flags.age_days, null);
  assert.equal(directory.reasons.some((reason) => reason.key === 'recency'), false);

  const realRequest = computeIntentScore({
    title: 'Looking for a web developer in Kampala',
    source_type: 'web_search',
    signal_date: NOW.toISOString(),
    signal_date_is_observed: true,
    now: NOW,
  });
  assert.equal(realRequest.signal_strength, 'high_intent');
  assert.equal(realRequest.reasons.some((reason) => reason.key === 'explicit_web_keyword'), true);
});


test('directory descriptions cannot masquerade as buying-intent statements', () => {
  const result = computeIntentScore({
    title: 'Kampala Web Design & Dental Clinic Directory',
    snippet: 'Looking for a web developer? This directory lists dental clinics and web design services in Kampala.',
    source_type: 'uganda_directory',
    website_status: 'no_website',
    signal_date: NOW.toISOString(),
    now: NOW,
  });
  assert.equal(result.signal_strength, 'directory_gap');
  assert.equal(result.reasons.some((reason) => reason.key === 'explicit_web_keyword'), false);
  assert.equal(result.reasons.some((reason) => reason.key === 'recency'), false);
});
