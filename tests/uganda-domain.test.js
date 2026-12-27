import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getUgandaSearchQueries,
  withLaunchLinks,
  detectUgandaLocation,
  matchIntentKeywords,
  INTENT_KEYWORDS,
} from '../src/sources/uganda-queries.js';
import {
  DIRECTORY_SOURCES,
  getPublicDirectories,
  getVerifiedPublicDirectories,
  matchDirectoryUrl,
  isUgandaDirectoryUrl,
} from '../src/sources/uganda-directories.js';
import {
  computeIntentScore,
  normalizeNotAFitReason,
  isValidNotAFitReason,
  NOT_A_FIT_REASONS,
  INTENT_BADGES,
} from '../src/sources/intent-rules.js';

test('Uganda query sets expand per location and include required query examples', () => {
  const queries = getUgandaSearchQueries('Kampala');
  const texts = queries.map((q) => q.query);
  assert.ok(queries.length > 30);
  assert.ok(texts.includes('"looking for a web developer" Kampala'));
  assert.ok(texts.includes('"need a website" Kampala'));
  assert.ok(texts.some((t) => t.includes('site:facebook.com/groups') && t.includes('"website" Kampala')));
  assert.ok(texts.some((t) => t.includes('site:reddit.com')));
  assert.ok(texts.some((t) => t.includes('clinic OR hotel OR restaurant OR school -"https"')));
  assert.ok(queries.every((q) => q.source_type === 'web_search'));
  assert.ok(queries.every((q) => ['high_intent', 'medium_intent', 'directory_gap', 'business_prospect'].includes(q.signal_strength)));

  const links = withLaunchLinks(queries.slice(0, 1))[0].launch_links;
  assert.match(links.google, /^https:\/\/www\.google\.com\/search\?q=/);
  assert.match(links.duckduckgo, /^https:\/\/duckduckgo\.com\/\?q=/);
  assert.match(links.bing, /^https:\/\/www\.bing\.com\/search\?q=/);
});

test('Uganda location and keyword detection', () => {
  assert.equal(detectUgandaLocation('Clinic in Ntinda, Kampala').uganda, true);
  assert.equal(detectUgandaLocation('Business in Nairobi').uganda, false);
  assert.equal(detectUgandaLocation('Call 0771234567').evidence.ugandan_phone, true);

  const matches = matchIntentKeywords('I need a website for my clinic in Kampala');
  assert.ok(matches.explicit_need.includes('need a website'));
  assert.ok(matches.service_terms.includes('website'));
  assert.ok(INTENT_KEYWORDS.explicit_need.length > 0);
});

test('directory list is public, login-free and matches URL patterns', () => {
  assert.ok(DIRECTORY_SOURCES.length >= 5);
  assert.ok(DIRECTORY_SOURCES.every((d) => d.public_listings === true && d.requires_login === false));
  assert.ok(getPublicDirectories().length === DIRECTORY_SOURCES.length);
  assert.ok(getVerifiedPublicDirectories().length >= 3);

  assert.equal(matchDirectoryUrl('https://yellow.ug/company/40061/kishen-enterprises-u-limited').source.id, 'yellow-ug');
  assert.equal(matchDirectoryUrl('https://jiji.ug/central-division/legal-services/company-registration-abc.html').source.id, 'jiji-ug');
  assert.equal(matchDirectoryUrl('https://find.ug/listing/vetlit-animal-clinic/').source.id, 'find-ug');
  assert.equal(isUgandaDirectoryUrl('https://example.com/listing/foo'), false);
});

test('intent score rewards explicit need, recency, location and contact', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const result = computeIntentScore({
    text: 'Looking for a web developer in Kampala. Need a website for my clinic. Call 0771234567',
    source_type: 'web_search',
    signal_date: '2026-12-21T09:00:00Z',
    contact_hints: { phones: ['+256771234567'] },
    now,
  });
  assert.equal(result.score, 100);
  assert.equal(result.signal_strength, 'high_intent');
  assert.equal(result.badge, 'High Intent');
  assert.ok(result.reasons.some((r) => r.key === 'explicit_web_keyword'));
  assert.ok(result.reasons.some((r) => r.key === 'recency' && r.points === 25));
  assert.ok(result.reasons.some((r) => r.key === 'uganda_location' && r.points === 20));
  assert.ok(result.reasons.some((r) => r.key === 'direct_contact' && r.points === 20));
});

test('intent score awards zero for missing evidence and handles old signals', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const empty = computeIntentScore({ text: 'hello', source_type: 'quick_capture', now });
  assert.equal(empty.score, 0);
  assert.equal(empty.signal_strength, 'business_prospect');

  const old = computeIntentScore({
    text: 'Need a website in Kampala, call 0771234567',
    source_type: 'web_search',
    signal_date: '2026-01-01T00:00:00Z',
    now,
  });
  assert.equal(old.reasons.some((r) => r.key === 'recency'), false);
  assert.equal(old.score, 55);
});

test('directory listings without a website are directory_gap / Directory Lead', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const result = computeIntentScore({
    title: 'Mirembe Pharmacy — Ntinda, Kampala',
    snippet: 'Neighborhood pharmacy. Order via WhatsApp.',
    source_type: 'uganda_directory',
    website_status: 'no_website',
    contact_hints: { phones: ['0700123456'], whatsapp: ['https://wa.me/256700123456'] },
    signal_date: '2026-12-20T00:00:00Z',
    now,
  });
  assert.equal(result.signal_strength, 'directory_gap');
  assert.equal(result.badge, 'Directory Lead');
  assert.equal(INTENT_BADGES.directory_gap, 'Directory Lead');
  assert.ok(result.score > 0 && result.score <= 100);
  assert.ok(result.flags.website_missing_or_broken);
});

test('Not-a-Fit reasons match spec and normalize labels', () => {
  assert.deepEqual(
    NOT_A_FIT_REASONS.map((r) => r.label),
    ['Has good website', 'Too small / no budget', 'Outside Uganda', 'Not target industry', 'Already contacted'],
  );
  assert.equal(normalizeNotAFitReason('Has good website'), 'has_good_website');
  assert.equal(normalizeNotAFitReason('already_contacted'), 'already_contacted');
  assert.equal(isValidNotAFitReason('nonsense'), false);
  assert.equal(normalizeNotAFitReason('nonsense'), null);
});
