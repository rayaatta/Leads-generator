import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTemplateDraft, generateOutreachDraft } from '../src/services/outreach/draft-service.js';
import { env } from '../src/config/environment.js';
import { createApp } from '../src/app.js';
import { createJsonStore } from '../src/database/json-store.js';

const intentLead = {
  id: 'lead-intent-1',
  business_name: 'Ntinda Dental Clinic',
  category: 'Clinics',
  area: 'Ntinda',
  phone: '+256772123456',
  website_status: 'not_verified',
  verified_at: null,
  intent_signal: 'Looking for a web designer in Kampala for my dental clinic. Call 0772123456.',
  intent_score: 85,
  source_type: 'quick_capture',
  source_url: 'https://facebook.com/groups/uganda/posts/1',
  source_name: 'Uganda Business Group',
};

const plainLead = {
  business_name: 'Kololo Salon',
  category: 'Salons',
  area: 'Kololo',
  phone: '+256700111222',
  website_status: 'no_website',
  verified_at: '2026-12-05T09:00:00.000Z',
  website_assessment: { mobile_usability: true },
};

test('template draft for an intent lead includes a 3-step RaisedHand opener and WhatsApp-first formatting', () => {
  const { drafts, provider } = buildTemplateDraft(intentLead, null, {
    total: 55, classification: 'medium', recommended_service: 'business_website',
  });
  assert.equal(provider, 'template');

  const wa = drafts.whatsapp_initial;
  // Step 1: references their exact words.
  assert.ok(wa.includes('Looking for a web designer in Kampala for my dental clinic. Call 0772123456.'));
  // Step 2: one practical idea useful even without a reply.
  assert.match(wa, /One quick idea/i);
  assert.match(wa, /even if you decide to build it yourself/i);
  // Step 3: one low-friction question, no pushy calendar link.
  assert.match(wa, /Would it be okay if I sent a quick example/i);
  assert.equal(wa.includes('?'), true);
  assert.doesNotMatch(wa, /calendly|calendar link|book a call|schedule a meeting/i);
  // WhatsApp-first: conversational greeting, no email subject header.
  assert.match(wa, /^Hello Ntinda Dental Clinic team/);
  assert.doesNotMatch(wa, /^Subject:/);
  assert.ok(wa.includes('\n\n'), 'WhatsApp draft should use short paragraphs');

  // Email draft keeps a professional subject and the same 3-step opener.
  assert.match(drafts.email_professional, /^Subject: /);
  assert.ok(drafts.email_professional.includes('Looking for a web designer in Kampala for my dental clinic. Call 0772123456.'));
  assert.match(drafts.email_professional, /One quick idea/i);
  assert.match(drafts.email_professional, /Would it be okay if I sent a quick example/i);
  assert.doesNotMatch(drafts.email_professional, /calendly|book a call/i);

  // Short WhatsApp draft also carries all three steps.
  assert.ok(drafts.whatsapp_short.includes('Looking for a web designer'));
  assert.match(drafts.whatsapp_short, /One quick idea/i);
  assert.match(drafts.whatsapp_short, /Would it be okay/i);

  assert.match(drafts.why_good_prospect, /Intent score: 85\/100/);
});

test('template draft for a non-intent lead keeps the original verified-facts flow', () => {
  const { drafts } = buildTemplateDraft(plainLead, { industries: ['Salons'] }, {
    total: 60, classification: 'medium', recommended_service: 'business_website',
  });
  assert.match(drafts.whatsapp_initial, /does not have a website/i);
  assert.doesNotMatch(drafts.whatsapp_initial, /One quick idea/i);
  assert.match(drafts.email_professional, /^Subject:/);
  assert.doesNotMatch(drafts.why_good_prospect, /Intent score/);
});

test('template intent opener quotes long signals safely and strips newlines', () => {
  const longLead = {
    ...intentLead,
    intent_signal: `Line one\n${'we need a new website for our shop '.repeat(20)}`,
  };
  const { drafts } = buildTemplateDraft(longLead, null, {
    total: 50, classification: 'medium', recommended_service: 'business_website',
  });
  assert.ok(drafts.whatsapp_initial.includes('Line one we need a new website'));
  assert.ok(drafts.whatsapp_initial.includes('…'));
  assert.equal(drafts.whatsapp_initial.includes('Line one\n'), false);
});

test('generateOutreachDraft uses AI path with RaisedHand prompt and returns AI drafts', async () => {
  const originalFetch = globalThis.fetch;
  const originalAi = { ...env.ai };
  let capturedBody = null;
  globalThis.fetch = async (_url, opts) => {
    capturedBody = JSON.parse(opts.body);
    const content = JSON.stringify({
      whatsapp_initial: `Hello ${intentLead.business_name} team. I saw your message: "Looking for a web designer in Kampala for my dental clinic. Call 0772123456." One quick idea: a simple mobile-friendly website with a WhatsApp button would help patients find you — useful even if you build it yourself. Would it be okay if I sent a quick example?`,
      whatsapp_short: 'Short raised-hand opener referencing the post, one idea, one question?',
      email_professional: 'Subject: Website ideas for Ntinda Dental Clinic\n\nI saw your message and have one quick idea. Would it be okay if I sent an example?',
      follow_up: 'Just following up on your post — would a quick example be useful?',
      suggested_service: 'Business website',
      why_good_prospect: 'They explicitly asked for a web designer.',
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    };
  };
  try {
    env.ai.provider = 'openai';
    env.ai.apiKey = 'test-key-not-real';
    env.ai.model = 'test-model';
    env.ai.baseUrl = '';
    const result = await generateOutreachDraft({ lead: intentLead, icp: null });
    assert.equal(result.provider, 'ai');
    assert.equal(result.fallback_reason, null);
    assert.match(result.drafts.whatsapp_initial, /Looking for a web designer/);
    assert.match(result.drafts.email_professional, /^Subject:/);
    // Prompt sent to AI includes intent signal and 3-step RaisedHand instruction.
    const prompt = capturedBody.messages.find((m) => m.role === 'user').content;
    assert.ok(prompt.includes('Looking for a web designer in Kampala'));
    assert.match(prompt, /3-step RaisedHand-style opener/i);
    assert.match(prompt, /WhatsApp is the primary channel/i);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(env.ai, originalAi);
  }
});

test('AI draft that makes an unverified "no website" claim falls back to the safe template', async () => {
  const originalFetch = globalThis.fetch;
  const originalAi = { ...env.ai };
  globalThis.fetch = async () => {
    const content = JSON.stringify({
      whatsapp_initial: 'Hello, I noticed you do not have a website. Would you like one?',
      whatsapp_short: 'You do not have a website — want one?',
      email_professional: 'Subject: Website\n\nYou do not have a website. Want one?',
      follow_up: 'Following up on your lack of a website.',
      suggested_service: 'Business website',
      why_good_prospect: 'No website.',
    });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
  };
  try {
    env.ai.provider = 'openai';
    env.ai.apiKey = 'test-key-not-real';
    env.ai.model = 'test-model';
    env.ai.baseUrl = '';
    const result = await generateOutreachDraft({ lead: intentLead, icp: null });
    assert.equal(result.provider, 'template');
    assert.match(result.fallback_reason, /unverified claim|template draft used/i);
    assert.match(result.drafts.whatsapp_initial, /Looking for a web designer/);
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(env.ai, originalAi);
  }
});

test('DNC leads are still blocked from outreach drafts at the API boundary', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rayaatta-dnc-'));
  const store = createJsonStore(path.join(tmpDir, 'db.json'));
  const OWNER = '11111111-1111-4111-8111-111111111111';
  const app = createApp({
    store,
    enableRateLimit: false,
    authMiddleware: (req, _res, next) => {
      req.user = { id: OWNER, email: 'owner@example.com' };
      req.supabase = store;
      next();
    },
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const lead of [
      { business_name: 'DNC Clinic', category: 'Clinics', area: 'Kololo', do_not_contact: true },
      { business_name: 'Stage DNC Clinic', category: 'Clinics', area: 'Kololo', stage: 'Do Not Contact' },
    ]) {
      const created = await store.from('leads').insert({ owner_id: OWNER, ...lead }).select('*').single();
      const res = await fetch(`${base}/api/leads/${created.data.id}/outreach-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 403);
      const json = await res.json();
      assert.equal(json.error.code, 'DO_NOT_CONTACT');
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
