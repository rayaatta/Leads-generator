// Deterministic, explainable "business likely to need a website" qualification.
// Mirrors the scoring philosophy: only recorded/verified signals count, and the
// result is metadata for prioritisation — never a claim about the business.
// The client can override qualification_status (e.g. after manual review), but
// qualification_score/reasons are always recomputed on the server.

export const QUALIFICATION_STATUSES = [
  'unreviewed',
  'likely_needs_website',
  'needs_review',
  'unlikely',
];

export const QUALIFICATION_RULE_VERSION = '2026-12-v1';

const WEIGHTS = {
  no_website_verified: 35,
  no_website_unverified: 15,
  website_needs_improvement: 20,
  website_exists: -25,
  mobile_issue: 10,
  missing_info: 8,
  missing_contact: 8,
  has_phone: 5,
  has_email: 4,
  has_website_url: -10,
  icp_fit: 5,
};

function includesCI(list, value) {
  if (!Array.isArray(list) || !value) return false;
  const needle = String(value).trim().toLowerCase();
  return list.some((item) => String(item).trim().toLowerCase() === needle);
}

export function computeQualification(lead, icp = null) {
  const assessment = lead?.website_assessment && typeof lead.website_assessment === 'object'
    ? lead.website_assessment
    : {};
  const verified = Boolean(lead?.verified_at);
  const reasons = [];
  let score = 0;

  const add = (key, label, points) => {
    score += points;
    reasons.push({ key, label, points });
  };

  if (['no_website', 'none', 'social_only', 'dead_or_placeholder'].includes(lead?.website_status)) {
    if (verified) add('no_website_verified', 'No website recorded and verified', WEIGHTS.no_website_verified);
    else add('no_website_unverified', 'No website recorded (not yet verified)', WEIGHTS.no_website_unverified);
  } else if (lead?.website_status === 'needs_improvement') {
    add('website_needs_improvement', 'Website exists but was flagged for improvement', WEIGHTS.website_needs_improvement);
  } else if (['exists', 'active'].includes(lead?.website_status)) {
    add('website_exists', 'A website already exists', WEIGHTS.website_exists);
  }

  if (assessment.mobile_usability) add('mobile_issue', 'Mobile usability problems recorded', WEIGHTS.mobile_issue);
  if (assessment.missing_business_info) add('missing_info', 'Important business info hard to find', WEIGHTS.missing_info);
  if (assessment.missing_contact_options) add('missing_contact', 'No clear customer enquiry option', WEIGHTS.missing_contact);

  if (lead?.phone) add('has_phone', 'Phone number recorded (reachable)', WEIGHTS.has_phone);
  if (lead?.email) add('has_email', 'Email recorded (reachable)', WEIGHTS.has_email);
  if (lead?.website_url) add('has_website_url', 'Website URL recorded', WEIGHTS.has_website_url);

  const category = String(lead?.category || '').trim();
  const industries = icp && Array.isArray(icp.industries) ? icp.industries : [];
  if (category && (industries.length === 0 || includesCI(industries, category))) {
    add('icp_fit', industries.length > 0
      ? 'Category matches ICP target industries'
      : 'Category recorded (no ICP configured)', WEIGHTS.icp_fit);
  }

  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  let suggestedStatus;
  if (bounded >= 45) suggestedStatus = 'likely_needs_website';
  else if (bounded >= 20) suggestedStatus = 'needs_review';
  else suggestedStatus = 'unlikely';

  return {
    score: bounded,
    suggested_status: suggestedStatus,
    reasons,
    rule_version: QUALIFICATION_RULE_VERSION,
    computed_at: new Date().toISOString(),
  };
}
