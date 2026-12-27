import { PORTFOLIO } from '../../config/constants.js';

const DEMO_RULES = [
  {
    id: 'prenam_pharmacy',
    pattern: /\b(pharmacy|pharmacies|chemist|drug shop|drugstore|dispensary)\b/i,
    reason: 'Pharmacy ordering, refill and delivery flow',
  },
  {
    id: 'mirembe_health',
    pattern: /\b(dental|dentist|clinic|medical|doctor|hospital|health centre|health center|laboratory|diagnostic)\b/i,
    reason: 'Healthcare service selection and appointment requests',
  },
  {
    id: 'kampala_carry',
    pattern: /\b(boutique|shop|bags?|fashion|store|retail|furniture|hardware|supermarket|clothing|e\s?commerce|online shop)\b/i,
    reason: 'Product catalogue and WhatsApp ordering',
  },
  {
    id: 'uganda_family_tours',
    pattern: /\b(tour|tours|safari|travel|tour operator|travel agency|lodge|adventure)\b/i,
    reason: 'Trip discovery, saved itineraries and booking requests',
  },
];

/**
 * Match a lead to a real Rayaatta demonstration project. The URLs are the
 * project's published demos, not invented client case studies.
 */
export function recommendDemo(lead = {}) {
  const haystack = [lead.category, lead.category_group, lead.business_name, lead.notes]
    .filter(Boolean).join(' ');
  const rule = DEMO_RULES.find((item) => item.pattern.test(haystack));
  if (!rule) return null;

  const project = PORTFOLIO.find((item) => item.id === rule.id);
  if (!project) return null;
  return {
    id: project.id,
    name: project.name,
    url: project.url,
    description: project.description,
    pitch_angle: project.pitch_angle,
    match_reason: rule.reason,
    is_demo: true,
  };
}

export function attachRecommendedDemo(lead) {
  if (!lead || typeof lead !== 'object') return lead;
  return { ...lead, recommendedDemo: recommendDemo(lead) };
}
