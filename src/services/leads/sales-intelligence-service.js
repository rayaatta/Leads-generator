import { classifyCategoryGroup } from '../../sources/lead-score.js';
import { DIRECTORY_SOURCE_TYPES } from '../../sources/intent-rules.js';
import { computeServiceFit, getServicePlaybook, recommendServiceKey } from './service-playbook.js';

// Evidence-led sales prioritisation. This layer deliberately sits beside the
// existing website-gap and intent scores: it combines them without claiming
// that a prospect is ready to buy when no buying signal has been recorded.

export const SALES_INTELLIGENCE_VERSION = '2026-12-v6';

const EXPLICIT_INTENT = [
  /\b(?:need|needs|looking for|searching for|want|wants|require|requires|hiring|recommend(?:ation)?)\b[^.!?\n]{0,100}\b(?:website|web developer|web designer|web design|landing page|online shop|e-?commerce|booking system|redesign|web presence)\b/i,
  /\b(?:build|create|design|develop|make|redo|revamp)\b[^.!?\n]{0,50}\b(?:my|our|a|the)?\s*(?:business )?(?:website|web ?site|online shop|landing page|booking system)\b/i,
  /\b(?:my|our)\s+(?:business|shop|clinic|hotel|restaurant|school|salon)\s+(?:has no|doesn't have|does not have|lacks)\s+(?:a\s+)?website\b/i,
];
const RELATED_INTENT = /\b(website|web ?site|web developer|web designer|web design|landing page|online shop|e-?commerce|booking system|digital presence|website redesign|website development)\b/i;

const POSITIVE_STAGES = new Set(['Responded', 'Interested', 'Proposal Sent', 'Won']);
const CLOSED_STAGES = new Set(['Lost', 'Won', 'Do Not Contact']);

function text(value) {
  return String(value ?? '').trim();
}

function norm(value) {
  return text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function sameWebsite(left, right) {
  try {
    const a = new URL(String(left));
    const b = new URL(String(right));
    return a.hostname.toLowerCase().replace(/^www\./, '') === b.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
  }
}

function list(value) {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function dateAgeDays(value, now) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const days = (now.getTime() - date.getTime()) / 86400000;
  return days < 0 ? null : Math.floor(days);
}

function statusFor(score) {
  if (score >= 80) return 'strong';
  if (score >= 60) return 'good';
  if (score >= 35) return 'watch';
  return 'weak';
}

function confidenceRank(confidence) {
  return ({ verified: 1, source_recorded: 0.75, inferred: 0.4, unknown: 0 })[confidence] ?? 0;
}

function makeDimension(key, label, score, confidence, evidence = [], gaps = []) {
  const bounded = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  return {
    key,
    label,
    score: bounded,
    status: statusFor(bounded),
    confidence,
    evidence: [...new Set(evidence.filter(Boolean))].slice(0, 6),
    gaps: [...new Set(gaps.filter(Boolean))].slice(0, 5),
  };
}

function matchesTarget(candidate, targets) {
  const value = norm(candidate);
  if (!value || !targets.length) return null;
  const candidateGroup = classifyCategoryGroup(candidate, candidate);
  return targets.some((target) => {
    const needle = norm(target);
    if (!needle) return false;
    if (value === needle || value.includes(needle) || needle.includes(value)) return true;
    const targetGroup = classifyCategoryGroup(target, target);
    return candidateGroup !== 'other' && targetGroup !== 'other' && candidateGroup === targetGroup;
  });
}

function inferRecommendedService(lead) {
  return recommendServiceKey(lead);
}

function computeIcpFit(lead, icp) {
  const configured = Boolean(icp && (
    list(icp.industries).length || list(icp.locations).length
    || list(icp.target_conditions).length || list(icp.target_services).length
    || list(icp.target_business_types).length
  ));
  if (!configured) {
    return makeDimension('icp_fit', 'Ideal customer fit', 50, 'unknown', [], [
      'Configure an Ideal Customer Profile with target industries, locations and services.',
    ]);
  }

  const evidence = [];
  const gaps = [];
  const scores = [];
  const industries = list(icp.industries);
  if (industries.length) {
    if (!lead.category) {
      scores.push(30);
      gaps.push('Add or verify the business category.');
    } else if (matchesTarget(lead.category, industries)) {
      scores.push(100);
      evidence.push(`Category “${lead.category}” matches a target industry.`);
    } else {
      scores.push(15);
      evidence.push(`Category “${lead.category}” does not match the saved industry targets.`);
    }
  }

  const locations = list(icp.locations);
  if (locations.length) {
    if (!lead.area) {
      scores.push(30);
      gaps.push('Verify the business location.');
    } else if (matchesTarget(lead.area, locations) || matchesTarget(lead.address, locations)) {
      scores.push(100);
      evidence.push(`Location “${lead.area}” matches a target area.`);
    } else {
      scores.push(20);
      evidence.push(`Location “${lead.area}” is outside the saved target areas.`);
    }
  }

  const conditions = list(icp.target_conditions);
  if (conditions.length) {
    const websiteGap = ['no_website', 'social_only', 'dead_or_placeholder'].includes(lead.website_status);
    const improvement = lead.website_status === 'needs_improvement'
      || ['outdated_design', 'mobile_usability', 'missing_business_info', 'missing_contact_options']
        .some((key) => Boolean(lead.website_assessment?.[key]));
    const actual = [];
    if (websiteGap) actual.push('no_website');
    if (improvement) actual.push('needs_improvement', 'outdated_design', 'poor_mobile', 'missing_info');
    const matched = conditions.filter((condition) => actual.includes(condition));
    if (matched.length && lead.verified_at) {
      scores.push(100);
      evidence.push(`Verified website condition matches: ${matched.join(', ')}.`);
    } else if (matched.length) {
      scores.push(45);
      gaps.push('Verify the website condition before treating it as a confirmed ICP match.');
    } else if (lead.website_status === 'not_verified' || !lead.website_status) {
      scores.push(35);
      gaps.push('Verify the website to assess target conditions.');
    } else {
      scores.push(20);
      evidence.push('Recorded website status does not match the configured target conditions.');
    }
  }

  const services = list(icp.target_services);
  if (services.length) {
    const suggested = inferRecommendedService(lead);
    if (services.includes(suggested)) {
      scores.push(100);
      evidence.push(`Suggested service “${suggested.replace(/_/g, ' ')}” is in the ICP service targets.`);
    } else {
      scores.push(30);
      evidence.push('Suggested service does not match the configured service targets.');
    }
  }

  const score = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 50;
  const confidence = gaps.length ? (evidence.length ? 'inferred' : 'unknown') : 'source_recorded';
  return makeDimension('icp_fit', 'Ideal customer fit', score, confidence, evidence, gaps);
}

function computeOpportunityGap(lead) {
  const verified = Boolean(lead.verified_at);
  const institutionName = `${lead.business_name || ''} ${lead.category || ''}`;
  const isLargeInstitution = /\b(hospital|university|ministry|bank|corporation)\b/i.test(institutionName);
  const assessment = lead.website_assessment && typeof lead.website_assessment === 'object'
    ? lead.website_assessment : {};
  const issueKeys = [
    'mobile_usability', 'outdated_design', 'difficult_navigation', 'missing_business_info',
    'missing_contact_options', 'no_product_catalogue', 'poor_service_presentation', 'performance_concerns',
  ];
  const issues = issueKeys.filter((key) => Boolean(assessment[key]));
  const evidence = [];
  const gaps = [];
  let score = 20;
  let confidence = 'unknown';

  if (lead.website_status === 'no_website') {
    if (isLargeInstitution) {
      score = 40;
      confidence = 'inferred';
      evidence.push('Large institution name detected; an absent URL is not treated as a starter-site opportunity.');
      gaps.push('Search for the institution’s official website and review its procurement requirements before outreach.');
    } else if (verified) {
      score = 95;
      confidence = 'verified';
      evidence.push('No dedicated website was manually verified.');
    } else {
      score = 38;
      confidence = 'inferred';
      evidence.push('No website is recorded, but the absence has not been verified.');
      gaps.push('Check Google and the business’s own channels before claiming it has no website.');
    }
  } else if (lead.website_status === 'social_only') {
    score = verified ? 88 : 42;
    confidence = verified ? 'verified' : 'inferred';
    evidence.push(verified ? 'A social profile is the only recorded web presence.' : 'Social-only presence is recorded but not verified.');
    if (!verified) gaps.push('Confirm whether the business has a separate website.');
  } else if (lead.website_status === 'dead_or_placeholder') {
    score = verified ? 90 : 40;
    confidence = verified ? 'verified' : 'inferred';
    evidence.push(verified ? 'A dead or placeholder website was recorded after review.' : 'A dead or placeholder website is suspected, not verified.');
    if (!verified) gaps.push('Recheck the website manually before presenting it as broken.');
  } else if (lead.website_status === 'needs_improvement') {
    score = verified ? 82 : 45;
    confidence = verified ? 'verified' : 'inferred';
    evidence.push('Website is marked as needing improvement.');
    if (!verified) gaps.push('Verify the reported website issues.');
  } else if (lead.website_status === 'exists') {
    // A working website is not itself a reason to sell another website. Keep
    // the baseline low until a concrete, observable weakness is found.
    score = verified ? 5 : 8;
    confidence = verified ? 'verified' : 'source_recorded';
    evidence.push(verified
      ? 'An existing website was checked; presence alone does not create a website opportunity.'
      : 'A website URL is recorded. Its presence earns no opportunity bonus.');
    gaps.push('Inspect the actual customer journey before proposing a redesign or upgrade.');
  } else if (lead.website_url) {
    score = 8;
    confidence = 'source_recorded';
    evidence.push('A website URL is recorded; no specific improvement has been established yet.');
    gaps.push('Audit the website before deciding whether there is a service opportunity.');
  } else {
    gaps.push('Verify whether the business has a website.');
  }

  if (issues.length) {
    const issueBonus = Math.min(30, issues.length * 6);
    if (verified) {
      score = Math.min(100, score + issueBonus);
      confidence = 'verified';
      evidence.push(`Recorded website issues: ${issues.map((key) => key.replace(/_/g, ' ')).join(', ')}.`);
    } else {
      gaps.push('Website assessment issues are not verified yet; they are not added to the gap score.');
    }
  }

  const audit = lead.website_audit && (!lead.website_audit.requested_url || !lead.website_url
    || sameWebsite(lead.website_audit.requested_url, lead.website_url)) ? lead.website_audit : null;
  const auditKeys = new Set(['title', 'description', 'viewport', 'heading', 'contact', 'cta', 'image_alt', 'https', 'whatsapp', 'free_domain', 'wordpress_bloat', 'seo_spam']);
  const seenAuditKeys = new Set();
  const auditWarnings = (audit?.checks || []).filter((item) => {
    if (!auditKeys.has(item.key) || item.status !== 'warning' || seenAuditKeys.has(item.key)) return false;
    seenAuditKeys.add(item.key);
    return true;
  });
  const hookItems = audit?.rayaatta_sales_hooks?.items || [];
  const hookKeys = new Set(hookItems.map((item) => item.key).filter(Boolean));
  const additionalWarnings = auditWarnings.filter((item) => !hookKeys.has(item.key));
  const hookBonus = Math.min(28, Math.max(0, Math.round((Number(audit?.rayaatta_sales_hooks?.bonus_score) || 0) * 0.4)));
  const generalAuditBonus = Math.min(8, additionalWarnings.length * 2);
  if (auditWarnings.length || hookBonus > 0) {
    score = Math.min(95, score + generalAuditBonus + hookBonus);
    if (confidence === 'unknown') confidence = 'source_recorded';
    const labels = hookItems.map((item) => item.label?.toLowerCase()).filter(Boolean);
    evidence.push(`Public homepage HTML checks found: ${[...new Set([...auditWarnings.map((item) => item.label.toLowerCase()), ...labels])].join(', ')}. These are source-recorded technical/commercial signals, not a visual or conversion test.`);
    gaps.push('Manually review each flagged issue and test the enquiry journey before making claims in outreach.');
  } else if (audit && lead.website_url && Number(audit.technical_score) >= 90) {
    score = Math.min(score, 3);
    confidence = 'source_recorded';
    evidence.push(`The homepage audit scored ${Number(audit.technical_score)}/100 and found no flagged static checks or Rayaatta sales hooks. A basic website pitch is not currently justified.`);
    gaps.push('Look for a separate business need before proposing website work.');
  }

  if (lead.website_url && !audit) {
    const host = (() => { try { return new URL(lead.website_url).hostname.toLowerCase(); } catch { return ''; } })();
    const freeHosted = ['netlify.app', 'lovable.app', 'vercel.app', 'wixsite.com', 'blogspot.com', 'wordpress.com']
      .some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    const httpOnly = /^http:\/\//i.test(lead.website_url);
    if (freeHosted || httpOnly) {
      score = Math.min(90, score + (freeHosted ? 12 : 0) + (httpOnly ? 7 : 0));
      confidence = 'source_recorded';
      if (freeHosted) evidence.push('The recorded website uses a hosted/free subdomain.');
      if (httpOnly) evidence.push('The recorded URL uses HTTP rather than HTTPS.');
      gaps.push('Run a homepage audit to check the full set of website improvement signals.');
    }
  }

  const hasRecordedWebsite = Boolean(text(lead.website_url));
  const institutionWebsiteStatus = String(lead.website_status || '').toLowerCase();
  if (isLargeInstitution && !hasRecordedWebsite
    && ['', 'no_website', 'none', 'not_verified', 'unknown'].includes(institutionWebsiteStatus)) {
    score = Math.min(40, score);
    confidence = confidence === 'verified' ? 'inferred' : confidence;
    if (!gaps.some((gap) => /official website/i.test(gap))) {
      gaps.push('Confirm the official website and procurement fit before treating this as a starter-site opportunity.');
    }
  }

  return makeDimension('opportunity_gap', 'Website opportunity gap', score, confidence, evidence, gaps);
}

function computeBuyingIntent(lead, now) {
  const signal = text(lead.intent_signal);
  const evidence = [];
  const gaps = [];
  const directoryRecord = DIRECTORY_SOURCE_TYPES.has(String(lead.source_type || ''));
  const age = directoryRecord ? null : dateAgeDays(lead.signal_date, now);
  const explicit = !directoryRecord && signal && EXPLICIT_INTENT.some((pattern) => pattern.test(signal));
  const related = !directoryRecord && signal && RELATED_INTENT.test(signal);
  const recordedScore = Number.isFinite(Number(lead.intent_score)) ? Number(lead.intent_score) : null;
  let score = 8;
  let confidence = 'unknown';

  if (explicit) {
    score = 92;
    confidence = 'source_recorded';
    evidence.push('Recorded signal text contains an explicit request or search for a web service.');
  } else if (related) {
    score = Math.max(35, Math.min(70, recordedScore ?? 45));
    confidence = 'source_recorded';
    evidence.push('Recorded signal mentions a website or related digital service, but does not clearly request one.');
  } else if (recordedScore !== null && signal && !directoryRecord) {
    score = Math.max(10, Math.min(65, Math.round(recordedScore * 0.65)));
    confidence = 'inferred';
    evidence.push('A source-derived intent score is available, but the original text does not show an explicit request.');
  } else {
    gaps.push('No buying-intent statement or relevant public request is recorded.');
  }

  if (age !== null) {
    if (age <= 7) {
      score = Math.min(100, score + 8);
      evidence.push('The recorded signal is less than 8 days old.');
    } else if (age > 90) {
      score = Math.max(0, score - 18);
      evidence.push('The recorded signal is older than 90 days.');
    }
  } else if (signal) {
    gaps.push('Add the date of the original signal to assess freshness.');
  }
  return makeDimension('buying_intent', 'Buying intent', score, confidence, evidence, gaps);
}

function computeContactConfidence(lead) {
  const hasPhone = Boolean(text(lead.phone));
  const hasEmail = Boolean(text(lead.email));
  const hasWhatsapp = Boolean(lead.has_whatsapp || text(lead.social_url).match(/wa\.me|whatsapp/i));
  const hasDecisionMaker = Boolean(text(lead.decision_maker_name));
  const personVerified = Boolean(lead.decision_maker_verified_at && hasDecisionMaker && lead.decision_maker_source_url);
  const hasAnyChannel = hasPhone || hasEmail || hasWhatsapp;
  const channelsVerified = Boolean(lead.contact_verified_at && hasAnyChannel);
  const evidence = [];
  const gaps = [];
  let score = 0;
  let confidence = 'unknown';

  if (hasPhone) { score += 25; evidence.push('A phone number is recorded.'); }
  if (hasEmail) { score += 25; evidence.push('An email address is recorded.'); }
  if (hasWhatsapp) { score += 15; evidence.push('A WhatsApp contact route is recorded.'); }
  if (hasDecisionMaker) {
    score += 20;
    evidence.push(`A potential decision-maker is recorded${lead.decision_maker_title ? ` (${text(lead.decision_maker_title)})` : ''}.`);
  }
  if (lead.contact_verified_at && !hasAnyChannel) gaps.push('Add at least one contact channel before marking contact details verified.');
  if (channelsVerified) {
    score += 15;
    confidence = 'verified';
    evidence.push('Contact channels were marked as verified.');
  }
  if (personVerified) {
    score = Math.min(100, score + 15);
    confidence = 'verified';
    evidence.push('Decision-maker identity was marked as verified.');
  }
  if (!hasPhone && !hasEmail && !hasWhatsapp) gaps.push('Find a public business phone, email or WhatsApp contact.');
  if ((hasPhone || hasEmail || hasWhatsapp) && !channelsVerified) {
    gaps.push('Contact details are recorded, not independently verified.');
  }
  if (!hasDecisionMaker) gaps.push('Identify the appropriate business owner or decision-maker before personalised outreach.');
  else if (!personVerified) gaps.push('Verify the decision-maker’s name and role against a reliable public source.');
  if (hasDecisionMaker && lead.decision_maker_source_url && !personVerified) {
    confidence = 'source_recorded';
    evidence.push('A source URL is saved for the decision-maker record.');
  } else if (score > 0 && confidence === 'unknown') {
    confidence = 'source_recorded';
  }

  return makeDimension('contact_confidence', 'Contact confidence', score, confidence, evidence, gaps);
}

function computeTiming(lead, now) {
  const evidence = [];
  const gaps = [];
  const directoryRecord = DIRECTORY_SOURCE_TYPES.has(String(lead.source_type || ''));
  const age = directoryRecord ? null : dateAgeDays(lead.signal_date, now);
  let score = 15;
  let confidence = 'unknown';
  if (POSITIVE_STAGES.has(lead.stage)) {
    score = 95;
    confidence = 'source_recorded';
    evidence.push(`Current pipeline stage is ${lead.stage}.`);
  } else if (age !== null) {
    confidence = 'source_recorded';
    if (age <= 7) score = 90;
    else if (age <= 30) score = 75;
    else if (age <= 90) score = 45;
    else score = 15;
    evidence.push(`Signal age: ${age} day${age === 1 ? '' : 's'}.`);
  } else {
    gaps.push('No dated buying signal is available to judge timing.');
  }

  const contactAge = dateAgeDays(lead.last_contact_at, now);
  const recentContact = contactAge !== null && contactAge <= 2 && !POSITIVE_STAGES.has(lead.stage);
  if (recentContact) {
    score = Math.min(score, 20);
    evidence.push('A contact attempt was logged within the last 2 days; avoid an immediate repeat.');
  } else if (lead.stage === 'Ready to Contact') {
    score = Math.max(score, 75);
    confidence = 'source_recorded';
    evidence.push('Lead has been manually moved to Ready to Contact.');
  }
  return makeDimension('timing', 'Timing', score, confidence, evidence, gaps);
}

function nextActions(lead, dimensions, icp) {
  const actions = [];
  if (!icp || (!list(icp.industries).length && !list(icp.locations).length && !list(icp.target_services).length)) {
    actions.push('Set up an Ideal Customer Profile so prospects can be ranked against your actual target market.');
  }
  if (!lead.verified_at || lead.website_status === 'not_verified') {
    actions.push('Verify the website and record the exact issue before describing a website gap.');
  }
  if (!lead.intent_signal) actions.push('Look for a recent public request, project announcement or relevant buying signal.');
  const currentAudit = lead.website_audit && lead.website_audit.requested_url === lead.website_url ? lead.website_audit : null;
  if (currentAudit?.checks?.some((item) => item.status === 'warning')) {
    actions.push('Review the homepage audit findings manually and confirm which issues affect real customers.');
  }
  if (!lead.decision_maker_name) actions.push('Identify the owner or person responsible for the website or marketing decision.');
  if ((lead.phone || lead.email || lead.has_whatsapp) && !lead.contact_verified_at) {
    actions.push('Verify the public contact route before using it for outreach.');
  }
  if (dimensions.opportunity_gap.score >= 70 && dimensions.icp_fit.score >= 60 && dimensions.contact_confidence.score >= 50) {
    actions.push('Prepare a short, evidence-backed website audit and a personalised first message.');
  }
  if (dimensions.buying_intent.score < 35) actions.push('Keep this business in research or monitoring until a stronger buying signal appears.');
  return [...new Set(actions)].slice(0, 5);
}

export function computeSalesIntelligence(lead = {}, icp = null, { now = new Date() } = {}) {
  const dimensions = {
    icp_fit: computeIcpFit(lead, icp),
    opportunity_gap: computeOpportunityGap(lead),
    buying_intent: computeBuyingIntent(lead, now),
    contact_confidence: computeContactConfidence(lead),
    timing: computeTiming(lead, now),
    service_fit: computeServiceFit(lead, icp),
  };
  // The legacy sales priority still blends need, demand, contact and timing.
  // A second score is purpose-built for Rayaatta's own prospecting: it gives
  // more weight to service fit and observable website opportunity, so passive
  // but commercially relevant businesses are not buried for lacking a public
  // "looking for a developer" post.
  const weighted = (
    dimensions.icp_fit.score * 0.20
    + dimensions.opportunity_gap.score * 0.25
    + dimensions.buying_intent.score * 0.25
    + dimensions.contact_confidence.score * 0.20
    + dimensions.timing.score * 0.10
  );
  const serviceOpportunityWeighted = (
    dimensions.icp_fit.score * 0.25
    + dimensions.opportunity_gap.score * 0.35
    + dimensions.service_fit.score * 0.25
    + dimensions.contact_confidence.score * 0.15
  );
  const evidenceQuality = Object.values(dimensions).reduce((sum, item) => sum + confidenceRank(item.confidence), 0) / Object.keys(dimensions).length;
  const isSuppressed = Boolean(lead.do_not_contact || lead.archived_at || CLOSED_STAGES.has(lead.stage));
  const overallScore = isSuppressed ? 0 : Math.round(weighted);
  const confidence = evidenceQuality >= 0.72 ? 'high' : evidenceQuality >= 0.4 ? 'medium' : 'low';
  const priorityTier = isSuppressed ? 'suppressed'
    : overallScore >= 80 ? 'priority'
      : overallScore >= 65 ? 'strong'
        : overallScore >= 45 ? 'develop'
          : 'research';
  const suggestedService = inferRecommendedService(lead);
  const servicePlaybook = getServicePlaybook(lead);
  const actions = nextActions(lead, dimensions, icp);
  const serviceOpportunityScore = isSuppressed ? 0 : Math.round(serviceOpportunityWeighted);
  const serviceOpportunityTier = isSuppressed ? 'suppressed'
    : serviceOpportunityScore >= 80 ? 'pursue'
      : serviceOpportunityScore >= 65 ? 'strong_fit'
        : serviceOpportunityScore >= 45 ? 'research' : 'low_fit';
  const explicitDemand = dimensions.buying_intent.score >= 75;
  const hasAuditWarnings = Boolean(lead.website_audit?.checks?.some((item) => item.status === 'warning'));
  const prospectingLane = isSuppressed ? 'suppressed'
    : explicitDemand ? 'active_demand'
      : hasAuditWarnings || lead.website_status === 'needs_improvement' ? 'website_improvement'
        : ['no_website', 'social_only', 'dead_or_placeholder', 'none'].includes(lead.website_status)
          ? 'website_gap' : 'target_account';
  const nextBestAction = isSuppressed ? 'Do not contact. Keep the record for history only.'
    : explicitDemand ? 'Respond to the recorded request promptly, reference the original wording and offer one useful next step.'
      : hasAuditWarnings ? 'Review the exact homepage findings on a real phone, then send one specific improvement idea.'
        : ['no_website', 'social_only', 'dead_or_placeholder', 'none'].includes(lead.website_status) && lead.verified_at
          ? 'Prepare a short website concept around the business’s main customer action, then contact the verified business channel.'
          : !lead.verified_at ? 'Verify the business, website status and contact route before preparing an offer.'
            : 'Research the business’s main customer journey and identify one specific website improvement before outreach.';

  return {
    version: SALES_INTELLIGENCE_VERSION,
    icp_updated_at: icp?.updated_at || null,
    overall_score: overallScore,
    priority_tier: priorityTier,
    service_opportunity_score: serviceOpportunityScore,
    service_opportunity_tier: serviceOpportunityTier,
    prospecting_lane: prospectingLane,
    next_best_action: nextBestAction,
    confidence,
    evidence_quality: Math.round(evidenceQuality * 100),
    dimensions,
    suggested_service: suggestedService,
    service_playbook: servicePlaybook,
    next_actions: isSuppressed ? [] : actions,
    can_contact: !isSuppressed && Boolean(lead.phone || lead.email || lead.has_whatsapp),
    suppressed: isSuppressed,
    explanation: 'Service opportunity score prioritises Rayaatta fit and observable website opportunity; buying intent and timing remain separate. Neither score predicts that a business will buy. Unknown information is not treated as verified evidence.',
    computed_at: now.toISOString(),
  };
}
