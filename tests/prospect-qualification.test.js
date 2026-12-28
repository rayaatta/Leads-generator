import test from 'node:test';
import assert from 'node:assert/strict';
import { qualifyProspect } from '../src/services/leads/prospect-qualification-service.js';

const NOW = new Date('2026-12-28T12:00:00.000Z');

test('a current direct request with source provenance qualifies as hot', () => {
  const result = qualifyProspect({
    source_type: 'web_search',
    source_url: 'https://news.example.ug/request',
    signal_date: '2026-12-20T08:00:00.000Z',
    title: 'Clinic looking for a website developer',
    snippet: 'The clinic is looking for a web developer in Kampala.',
  }, { now: NOW });

  assert.equal(result.qualified, true);
  assert.equal(result.tier, 'hot');
  assert.equal(result.evidence.buying_signal_count, 1);
});

test('directory descriptions and unverified missing URLs do not qualify', () => {
  const result = qualifyProspect({
    source_type: 'google_places',
    title: 'Kampala Clinic',
    snippet: 'Clinic looking for a website designer',
    website_url: null,
    website_status: 'none',
  }, { now: NOW });

  assert.equal(result.qualified, false);
  assert.equal(result.tier, 'unqualified');
  assert.ok(result.blockers.some((blocker) => blocker.startsWith('A Maps')));
});

test('only two distinct findings from a successful same-site audit qualify as an opportunity', () => {
  const candidate = {
    business_name: 'Clinic',
    website_url: 'https://clinic.example.ug',
    website_audit: {
      checked_at: '2026-12-27T09:00:00.000Z',
      requested_url: 'https://clinic.example.ug/',
      final_url: 'https://www.clinic.example.ug/',
      http_status: 200,
      rayaatta_sales_hooks: {
        items: [
          { key: 'http', label: 'HTTP only', points: 15, observation: 'HTTP URL.' },
          { key: 'whatsapp', label: 'No WhatsApp route', points: 15, observation: 'No route.' },
          { key: 'whatsapp', label: 'Duplicate finding', points: 10 },
        ],
      },
    },
  };
  const result = qualifyProspect(candidate, { now: NOW });
  assert.equal(result.qualified, true);
  assert.equal(result.tier, 'opportunity');
  assert.equal(result.evidence.distinct_website_findings, 2);

  const oneFinding = qualifyProspect({
    ...candidate,
    website_audit: {
      ...candidate.website_audit,
      rayaatta_sales_hooks: { items: [{ key: 'http', label: 'HTTP only', points: 15 }] },
    },
  }, { now: NOW });
  assert.equal(oneFinding.qualified, false);
  assert.ok(oneFinding.blockers.some((blocker) => blocker.startsWith('Only one')));
});

test('a stale buying signal and an audit for another site cannot qualify', () => {
  const stale = qualifyProspect({
    source_type: 'web_search',
    source_url: 'https://news.example.ug/request',
    signal_date: '2026-01-01T00:00:00.000Z',
    title: 'Clinic wants a website',
  }, { now: NOW });
  assert.equal(stale.qualified, false);

  const unrelatedAudit = qualifyProspect({
    website_url: 'https://clinic.example.ug',
    website_audit: {
      checked_at: '2026-12-27T09:00:00.000Z',
      requested_url: 'https://other.example.ug/',
      final_url: 'https://other.example.ug/',
      http_status: 200,
      rayaatta_sales_hooks: {
        items: [
          { key: 'http', label: 'HTTP only', points: 15 },
          { key: 'whatsapp', label: 'No WhatsApp route', points: 15 },
        ],
      },
    },
  }, { now: NOW });
  assert.equal(unrelatedAudit.qualified, false);
  assert.ok(unrelatedAudit.blockers.some((blocker) => blocker.startsWith('The website')));
});
