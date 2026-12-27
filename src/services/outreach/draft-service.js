import { ASSESSMENT_LABELS, PORTFOLIO, SERVICE_LABELS } from '../../config/constants.js';
import { isAiConfigured, env } from '../../config/environment.js';
import { computeScore, recommendedServiceFor } from '../leads/scoring-service.js';
import { generateWithAi } from './ai-provider.js';
import { getServicePlaybook } from '../leads/service-playbook.js';

// Outreach draft generation. All drafts are editable text returned to the
// browser — NOTHING is ever sent automatically by the backend.

const DRAFT_KEYS = [
  'whatsapp_initial',
  'whatsapp_short',
  'email_professional',
  'follow_up',
  'suggested_service',
  'why_good_prospect',
];

// Pick the most relevant Rayaatta demonstration/concept project by industry.
export function pickPortfolio(lead) {
  const text = `${lead.category || ''} ${lead.notes || ''} ${lead.business_name || ''}`.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const project of PORTFOLIO) {
    let score = 0;
    for (const kw of project.industries) {
      if (text.includes(kw)) score += kw.length;
    }
    if (project.name === 'Prenam Pharmacy' && /pharmac|chemist|drug/.test(text)) score += 100;
    if (project.name === 'Mirembe Health' && /clinic|hospital|health|medical|doctor|dental/.test(text)) score += 100;
    if (project.name === 'Kampala Carry' && /boutique|supermarket|furniture|hardware|retail|shop|store|salon|restaurant|hotel/.test(text)) score += 40;
    if (score > bestScore) {
      bestScore = score;
      best = project;
    }
  }
  return best;
}

function assessmentLabels(lead) {
  const a = lead.website_assessment || {};
  return Object.keys(ASSESSMENT_LABELS)
    .filter((k) => a[k])
    .map((k) => ASSESSMENT_LABELS[k].toLowerCase());
}

function listText(items) {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// Build a factual observation sentence using ONLY verified information.
function observationSentence(lead) {
  const verified = Boolean(lead.verified_at);
  const name = lead.business_name;
  if (!verified) {
    return `I came across ${name}${lead.area ? ` in ${lead.area}` : ''} and wanted to introduce Rayaatta Web Studio.`;
  }
  const labels = assessmentLabels(lead);
  if (lead.website_status === 'no_website') {
    return `I noticed that ${name} does not have a website listed yet.`;
  }
  if (lead.website_status === 'unavailable') {
    return `When I checked ${name}'s website, it was unavailable, which could be costing you enquiries.`;
  }
  if (lead.website_status === 'exists' || lead.website_status === 'needs_improvement') {
    if (labels.length > 0) {
      return `While looking at ${name}'s website, I noticed ${listText(labels)}.`;
    }
    return `I had a look at ${name}'s website and believe a few practical improvements could help it bring in more enquiries.`;
  }
  return `I came across ${name}${lead.area ? ` in ${lead.area}` : ''} and wanted to introduce Rayaatta Web Studio.`;
}

function portfolioLine(portfolio) {
  if (!portfolio) return '';
  return `You can see an example of our concept work here: ${portfolio.name} (${portfolio.url}) — a demonstration project.`;
}

function serviceFor(lead, score) {
  const playbook = getServicePlaybook(lead);
  const key = playbook.service_key || score?.recommended_service || recommendedServiceFor(lead);
  return {
    key,
    label: SERVICE_LABELS[key] || 'Business website',
    offerName: playbook.offer_name || SERVICE_LABELS[key] || 'Business website',
    pitchAngle: playbook.pitch_angle || playbook.first_idea || '',
  };
}

function hasIntentSignal(lead) {
  return typeof lead?.intent_signal === 'string' && lead.intent_signal.trim().length > 0;
}

function intentQuote(lead, max = 220) {
  const clean = String(lead.intent_signal || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

// RaisedHand-style 3-step opener used when a lead has an intent signal:
// 1) reference their exact words/post/listing, 2) offer one practical idea that
// is useful even without a reply, 3) end with one low-friction question.
function buildRaisedHandOpener(lead, service) {
  const quote = intentQuote(lead);
  const name = lead.business_name;
  const area = lead.area ? ` in ${lead.area}` : '';
  const sourceName = lead.source_name ? ` (${lead.source_name})` : '';
  const step1 = `I saw your message${sourceName}: "${quote}"`;
  const step2 = `One quick idea that could help ${name}${area}: a simple, mobile-friendly ${service.label.toLowerCase()} showing your services, location and a WhatsApp button so customers can find you and enquire easily — useful even if you decide to build it yourself.`;
  const step3 = `Would it be okay if I sent a quick example of how that could look for ${name}?`;
  return { step1, step2, step3 };
}

export function buildTemplateDraft(lead, icp, scoreInput = null) {
  const score = scoreInput || computeScore(lead, icp);
  const portfolio = pickPortfolio(lead);
  const service = serviceFor(lead, score);
  const name = lead.business_name;
  const area = lead.area ? ` in ${lead.area}` : '';
  const observation = observationSentence(lead);
  const portfolioText = portfolioLine(portfolio);
  const verified = Boolean(lead.verified_at);
  const intent = hasIntentSignal(lead);
  const opener = intent ? buildRaisedHandOpener(lead, service) : null;

  const whatsappInitial = intent
    ? [
      `Hello ${name} team, this is Rayaatta Web Studio in Kampala.`,
      opener.step1,
      opener.step2,
      opener.step3,
      portfolioText,
      '— Rayaatta Web Studio, Kampala',
    ].filter(Boolean).join('\n\n')
    : [
      `Hello ${name} team,`,
      `This is Rayaatta Web Studio, a web design studio in Kampala. ${observation}`,
      `A ${service.label.toLowerCase()} could be a good fit for ${name}${lead.category ? ` as a ${lead.category.toLowerCase()} business` : ''}.`,
      portfolioText,
      'Would you be open to a short chat this week?',
      '— Rayaatta Web Studio, Kampala',
    ].filter(Boolean).join('\n\n');

  const whatsappShort = intent
    ? [
      `Hello ${name} team, this is Rayaatta Web Studio in Kampala.`,
      opener.step1,
      opener.step2,
      opener.step3,
    ].join(' ')
    : [
      `Hello ${name} team, this is Rayaatta Web Studio in Kampala.`,
      observation,
      `Could a ${service.label.toLowerCase()} be useful for you? Happy to share a couple of ideas.`,
    ].join(' ');

  const emailSubject = `Website ideas for ${name}`;
  const emailProfessional = [
    `Subject: ${emailSubject}`,
    '',
    `Hello ${name} team,`,
    '',
    intent
      ? `I’m reaching out from Rayaatta Web Studio, a web design and development studio based in Kampala. ${opener.step1}`
      : `I’m reaching out from Rayaatta Web Studio, a web design and development studio based in Kampala. ${observation}`,
    '',
    intent
      ? opener.step2
      : `A practical starting point could be a ${service.label.toLowerCase()} for ${name}. ${service.pitchAngle} We focus on clear, mobile-friendly experiences that make it easier for customers to take the next step.`,
    portfolioText ? `\n${portfolioText}` : '',
    '',
    intent
      ? opener.step3
      : 'If you are open to it, I would be happy to arrange a short call or WhatsApp chat to understand what you need and share a few ideas — no obligation.',
    '',
    'Kind regards,',
    'Rayaatta Web Studio',
    'Kampala, Uganda',
  ].filter((line) => line !== null && line !== undefined).join('\n');

  const followUp = intent
    ? [
      `Hello ${name} team,`,
      `Just following up on my note about your post: "${intentQuote(lead, 120)}". I know things get busy — would a quick example of a ${service.label.toLowerCase()} for ${name} be useful?`,
      '— Rayaatta Web Studio',
    ].join('\n\n')
    : [
      `Hello ${name} team,`,
      `Just following up on my earlier message about a ${service.label.toLowerCase()} for ${name}. I know things get busy — would a quick chat this week or next be useful?`,
      '— Rayaatta Web Studio',
    ].join('\n\n');

  const whyParts = [
    `${name} is a ${lead.category || 'local'} business${area}.`,
  ];
  if (verified) {
    if (lead.website_status === 'no_website') whyParts.push('Website status was verified as "no website".');
    else if (lead.website_status === 'needs_improvement') whyParts.push('The existing website was verified as needing improvement.');
    else if (lead.website_status === 'exists') whyParts.push('A website exists and was reviewed manually.');
    else if (lead.website_status === 'unavailable') whyParts.push('The existing website was verified as unavailable.');
    const labels = assessmentLabels(lead);
    if (labels.length > 0) whyParts.push(`Verified observations: ${listText(labels)}.`);
  } else {
    whyParts.push('Research is not marked as verified yet — confirm the website status and details before sending.');
  }
  if (intent) {
    whyParts.push(`Intent signal: "${intentQuote(lead, 160)}".`);
    if (lead.intent_score !== undefined && lead.intent_score !== null) {
      whyParts.push(`Intent score: ${lead.intent_score}/100.`);
    }
  }
  whyParts.push(`Recommended service: ${service.label}. ${service.pitchAngle}`);
  whyParts.push(`Website opportunity score: ${score.total}/100 (${score.classification}).`);

  const drafts = {
    whatsapp_initial: whatsappInitial,
    whatsapp_short: whatsappShort,
    email_professional: emailProfessional,
    follow_up: followUp,
    suggested_service: `${service.label} — ${service.pitchAngle || serviceWhy(service.key, lead, score)}`,
    why_good_prospect: whyParts.join(' '),
  };

  return { drafts, portfolio, provider: 'template', fallback_reason: null };
}

function serviceWhy(key, lead, score) {
  if (key === 'business_website') return `give ${lead.business_name} a clear online home with contact details and services.`;
  if (key === 'website_redesign') return 'address the observed usability and presentation issues on the existing website.';
  if (key === 'ecommerce_catalogue') return 'present products or services clearly so customers can browse and enquire.';
  if (key === 'landing_page') return 'create a focused page that turns interest into enquiries.';
  return `score ${score.total}/100 based on verified observations.`;
}

function buildPrompt(lead, icp, score, portfolio) {
  const verified = Boolean(lead.verified_at);
  const facts = {
    business_name: lead.business_name,
    category: lead.category,
    area: lead.area,
    address: lead.address || null,
    website_status: lead.website_status,
    research_verified: verified,
    verified_at: lead.verified_at || null,
    assessment_issues: assessmentLabels(lead),
    assessment_notes: lead.assessment_notes || null,
    research_notes: lead.notes || null,
    phone_available: Boolean(lead.phone),
    email_available: Boolean(lead.email),
    website_url: lead.website_url || null,
    intent_signal: lead.intent_signal || null,
    intent_score: lead.intent_score ?? null,
    source_type: lead.source_type || null,
    source_url: lead.source_url || null,
    opportunity_score: score.total,
    score_classification: score.classification,
    score_reasons: score.reasons,
    recommended_service: SERVICE_LABELS[score.recommended_service] || score.recommended_service,
    icp_target_industries: icp?.industries || [],
    icp_target_locations: icp?.locations || [],
    icp_target_services: icp?.target_services || [],
    portfolio_example: portfolio
      ? { name: portfolio.name, url: portfolio.url, note: 'demonstration/concept project' }
      : null,
  };

  return `You write outreach drafts for Rayaatta Web Studio, a web design and development studio in Kampala, Uganda.

STRICT RULES:
- Use ONLY the verified facts in the JSON below. Never invent names, phone numbers, prices, statistics, reviews, client names, or prior work.
- Never claim the business has no website unless website_status is "no_website" AND research_verified is true.
- Only mention website problems that appear in assessment_issues and only when research_verified is true. If research is not verified, do not assert any website problem.
- If portfolio_example is present, describe it as a demonstration/concept project (never as a paying client or live commercial case study).
- Be natural, polite, concise and non-spammy. No hype, no fake urgency, no unsupported claims.
- Email must start with "Subject: ..." on the first line.
- WhatsApp is the primary channel for Kampala/Uganda: keep it friendly, concise and direct.
- If intent_signal is present, use a 3-step RaisedHand-style opener in BOTH WhatsApp drafts and the email: (1) reference their exact words/post/listing (quote it accurately), (2) offer one quick, practical observation or idea that is useful even if they never reply, (3) end with ONE low-friction question — do NOT include a pushy calendar link or booking pressure.

Return ONLY valid JSON with exactly these string fields:
{"whatsapp_initial":"...","whatsapp_short":"...","email_professional":"...","follow_up":"...","suggested_service":"...","why_good_prospect":"..."}

FACTS:
${JSON.stringify(facts, null, 2)}`;
}

const SYSTEM_PROMPT = 'You are a careful B2B outreach copywriter. You never fabricate facts. You return only valid JSON.';

function isValidAiDraft(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  for (const key of DRAFT_KEYS) {
    if (typeof parsed[key] !== 'string' || parsed[key].trim().length < 5) return false;
  }
  return true;
}

function violatesSafety(parsed, lead) {
  const all = DRAFT_KEYS.map((k) => parsed[k]).join('\n');
  const claimsNoWebsite = /\b(no website|don't have a website|do not have a website|doesn't have a website|does not have a website|without a website)\b/i.test(all);
  const verifiedNoWebsite = lead.website_status === 'no_website' && Boolean(lead.verified_at);
  if (claimsNoWebsite && !verifiedNoWebsite) return true;
  return false;
}

export async function generateOutreachDraft({ lead, icp }) {
  const score = computeScore(lead, icp);
  const portfolio = pickPortfolio(lead);

  if (!isAiConfigured()) {
    const tpl = buildTemplateDraft(lead, icp, score);
    return { ...tpl, fallback_reason: 'AI provider is not configured; template draft used.', model: null };
  }

  try {
    const parsed = await generateWithAi({
      system: SYSTEM_PROMPT,
      prompt: buildPrompt(lead, icp, score, portfolio),
    });
    if (!isValidAiDraft(parsed)) throw new Error('AI response was missing required fields.');
    if (violatesSafety(parsed, lead)) throw new Error('AI response made an unverified claim.');

    const drafts = {};
    for (const key of DRAFT_KEYS) drafts[key] = parsed[key].trim().slice(0, 6000);
    return {
      drafts,
      portfolio,
      provider: 'ai',
      model: env.ai.model,
      fallback_reason: null,
    };
  } catch (err) {
    const tpl = buildTemplateDraft(lead, icp, score);
    return {
      ...tpl,
      fallback_reason: `AI generation was unavailable (${err?.message || 'unknown error'}); template draft used.`,
      model: null,
    };
  }
}
