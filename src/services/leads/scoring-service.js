import { ASSESSMENT_KEYS, ASSESSMENT_LABELS, SERVICE_LABELS } from '../../config/constants.js';

// Explainable, server-side opportunity score (0-100).
// IMPORTANT: points are only awarded for observations the user has marked as
// verified (lead.verified_at is set). Missing or unverified data earns ZERO.
// Weights are defined here in one place so they can be made editable later.
export const SCORE_WEIGHTS = {
  no_website: 30,
  mobile_usability: 20,
  info_hard_to_find: 15,
  no_enquiry_option: 15,
  presentation: 10,
  service_fit: 10,
};

function includesCI(list, value) {
  if (!Array.isArray(list) || !value) return false;
  const needle = String(value).trim().toLowerCase();
  return list.some((item) => String(item).trim().toLowerCase() === needle);
}

function hasAny(value, list) {
  return list.some((item) => Boolean(value[item]));
}

export function classifyScore(total) {
  if (total >= 70) return 'high';
  if (total >= 40) return 'medium';
  return 'low';
}

export function recommendedServiceFor(lead) {
  const a = lead.website_assessment || {};
  const category = String(lead.category || '').toLowerCase();

  if (['no_website', 'none', 'social_only', 'dead_or_placeholder'].includes(lead.website_status)) return 'business_website';
  if (a.no_product_catalogue) return 'ecommerce_catalogue';
  if (hasAny(a, ['outdated_design', 'difficult_navigation', 'mobile_usability', 'performance_concerns', 'poor_service_presentation'])) {
    return 'website_redesign';
  }
  if (/(professional|real estate|school|clinic|salon)/.test(category)) return 'landing_page';
  return 'business_website';
}

/**
 * Compute the 0-100 score from verified observations only.
 * @param {object} lead
 * @param {object|null} icp
 * @returns {object} score_reasons payload (also stores total in .total)
 */
export function computeScore(lead, icp = null) {
  const assessment = lead.website_assessment && typeof lead.website_assessment === 'object'
    ? lead.website_assessment
    : {};
  const verified = Boolean(lead.verified_at);
  const reasons = [];
  const positive = [];
  const missing = [];
  let total = 0;

  const add = (key, label, points, evidence) => {
    total += points;
    reasons.push({ key, label, points, evidence });
  };

  // 1. No dedicated website, independently verified (+30)
  if (['no_website', 'none', 'social_only', 'dead_or_placeholder'].includes(lead.website_status)) {
    if (verified) {
      add('no_website', 'No dedicated website (verified)', SCORE_WEIGHTS.no_website,
        `Website status recorded as "no website" and verified on ${String(lead.verified_at).slice(0, 10)}.`);
    } else {
      missing.push('Website status is "no website" but not marked as verified — no points awarded yet.');
    }
  }

  // 2. Significant mobile usability problems verified (+20)
  if (assessment.mobile_usability) {
    if (verified) {
      add('mobile_usability', 'Significant mobile usability problems (verified)', SCORE_WEIGHTS.mobile_usability,
        'Manual assessment recorded mobile usability problems.');
    } else {
      missing.push('Mobile usability problem recorded but research is not marked as verified.');
    }
  }

  // 3. Important business info difficult to find (+15)
  if (assessment.missing_business_info) {
    if (verified) {
      add('info_hard_to_find', 'Important business information difficult to find (verified)', SCORE_WEIGHTS.info_hard_to_find,
        'Manual assessment recorded missing or hard-to-find business information.');
    } else {
      missing.push('Missing business info recorded but research is not marked as verified.');
    }
  }

  // 4. No clear customer enquiry option (+15)
  if (assessment.missing_contact_options) {
    if (verified) {
      add('no_enquiry_option', 'No clear customer enquiry option (verified)', SCORE_WEIGHTS.no_enquiry_option,
        'Manual assessment recorded missing contact / enquiry options.');
    } else {
      missing.push('Missing enquiry option recorded but research is not marked as verified.');
    }
  }

  // 5. Product/service presentation needs improvement (+10)
  if (assessment.no_product_catalogue || assessment.poor_service_presentation) {
    if (verified) {
      const detail = assessment.no_product_catalogue && assessment.poor_service_presentation
        ? 'No product catalogue and poor service presentation recorded.'
        : assessment.no_product_catalogue
          ? 'No product / service catalogue recorded.'
          : 'Poor service presentation recorded.';
      add('presentation', 'Product/service presentation needs improvement (verified)', SCORE_WEIGHTS.presentation, detail);
    } else {
      missing.push('Presentation issue recorded but research is not marked as verified.');
    }
  }

  // 6. Good fit with offered services (+10)
  const category = String(lead.category || '').trim();
  const icpIndustries = icp && Array.isArray(icp.industries) ? icp.industries : [];
  if (!category) {
    missing.push('Category is missing, so service fit cannot be assessed.');
  } else if (icpIndustries.length > 0 && !includesCI(icpIndustries, category)) {
    missing.push(`Category "${category}" is not in the current ICP target industries — no service-fit points.`);
  } else {
    add('service_fit', 'Good fit with offered services', SCORE_WEIGHTS.service_fit,
      icpIndustries.length > 0
        ? `Category "${category}" matches ICP target industries.`
        : `Category "${category}" recorded (no ICP industries configured; general fit).`);
  }

  const recommendedService = recommendedServiceFor(lead);

  // Positive observations — only state facts that were actually recorded.
  if (['exists', 'active'].includes(lead.website_status)) positive.push('A website exists (manually recorded).');
  if (lead.website_status === 'needs_improvement') positive.push('A website exists and has been flagged for improvement.');
  if (verified) positive.push(`Business details marked as verified on ${String(lead.verified_at).slice(0, 10)}.`);
  if (lead.phone || lead.email) positive.push('At least one contact channel is recorded.');
  if (lead.website_url) positive.push('Website URL is recorded for review.');
  if (lead.verified_at && lead.website_status !== 'not_verified' && lead.website_status !== 'unavailable'
      && !hasAny(assessment, ASSESSMENT_KEYS)) {
    positive.push('No website issues were recorded in the manual assessment.');
  }

  // Missing information — transparent about what would make the score more reliable.
  if (lead.website_status === 'not_verified') missing.push('Website status has not been verified yet.');
  if (!verified) missing.push('Research has not been marked as verified (date verified is empty).');
  if (!lead.phone) missing.push('Phone number is missing.');
  if (!lead.email) missing.push('Email address is missing.');
  if (['exists', 'needs_improvement', 'unavailable', 'active'].includes(lead.website_status) && !lead.website_url) {
    missing.push('Website URL is missing for a lead marked as having a website.');
  }
  if (lead.verified_at && !['no_website', 'none', 'social_only', 'dead_or_placeholder', 'not_verified'].includes(lead.website_status)
      && !hasAny(assessment, ASSESSMENT_KEYS)) {
    missing.push('No website assessment issues recorded yet.');
  }
  if (!icp || icpIndustries.length === 0) {
    missing.push('No ICP target industries configured — service fit uses a general category check.');
  }

  const boundedTotal = Math.max(0, Math.min(100, total));

  return {
    total: boundedTotal,
    classification: classifyScore(boundedTotal),
    weights: SCORE_WEIGHTS,
    reasons,
    positive_observations: [...new Set(positive)],
    missing_information: [...new Set(missing)],
    recommended_service: recommendedService,
    recommended_service_label: SERVICE_LABELS[recommendedService] || 'Business website',
    assessment_labels: ASSESSMENT_KEYS.filter((k) => assessment[k]).map((k) => ASSESSMENT_LABELS[k]),
    computed_at: new Date().toISOString(),
  };
}
