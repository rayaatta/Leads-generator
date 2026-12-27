// Rayaatta Web Studio's internal service playbook.
// The rules below map observable prospect evidence to a practical service angle.
// They do not estimate a prospect's budget or claim that they are ready to buy.

const AREA_FOCUS = ['Kampala CBD', 'Ntinda', 'Bugolobi', 'Nansana', 'Wakiso', 'Entebbe', 'Jinja'];

export const SERVICE_PLAYBOOKS = {
  business_website: {
    key: 'business_website',
    label: 'Business website',
    promise: 'Give customers one dependable place to understand the business and get in touch.',
    first_idea: 'A clear mobile-first website with the business services, location, opening hours and a direct enquiry route.',
    deliverables: ['Clear service or business pages', 'Location, hours and contact information', 'Click-to-call and WhatsApp enquiry route', 'Basic search-friendly page titles and descriptions'],
    proof_to_collect: ['Confirm whether a dedicated website exists', 'Check that the business details are current', 'Identify the main enquiry action customers should take'],
    questions: ['Which service or product do you most want more enquiries for?', 'Do most customers contact you by phone, WhatsApp or walk-in?', 'What information do people repeatedly ask before they visit?'],
  },
  website_redesign: {
    key: 'website_redesign',
    label: 'Website refresh and enquiry improvement',
    promise: 'Improve the path from a first visit to a useful enquiry without proposing a full rebuild by default.',
    first_idea: 'Start with the most visible friction: mobile layout, missing contact route, unclear service information or a weak call to action.',
    deliverables: ['Prioritised page and mobile usability fixes', 'Clearer service and trust information', 'Visible enquiry actions', 'A measured before/after checklist'],
    proof_to_collect: ['Save the exact page URL and screenshot of each issue', 'Test the site on a real phone', 'Check the enquiry route manually before making claims'],
    questions: ['Which page should generate the most enquiries?', 'Are customers struggling to find information or contact you?', 'Would you prefer targeted fixes or a broader redesign?'],
  },
  ecommerce_catalogue: {
    key: 'ecommerce_catalogue',
    label: 'Product catalogue and online enquiries',
    promise: 'Let customers browse products before they call, visit or place an order.',
    first_idea: 'A product catalogue with useful photos, categories, price or quote guidance and a simple WhatsApp order route.',
    deliverables: ['Organised product categories', 'Product photos and descriptions', 'WhatsApp or enquiry actions per product', 'Clear delivery, collection and payment information'],
    proof_to_collect: ['Confirm the product range and category structure', 'Check whether products/prices are published anywhere', 'Confirm how orders are currently received and fulfilled'],
    questions: ['Which products do customers ask about most?', 'Do prices stay fairly consistent or are quotes needed?', 'Would you prefer WhatsApp orders first or full online checkout?'],
  },
  landing_page: {
    key: 'landing_page',
    label: 'Enquiry, booking or admissions page',
    promise: 'Make one important customer action obvious and easy to complete.',
    first_idea: 'A focused page for appointments, room enquiries, admissions, property enquiries or service quotes, with a clear next step.',
    deliverables: ['Focused service or offer information', 'A short enquiry form or direct WhatsApp action', 'Location, hours and trust information', 'A clear follow-up route for the team'],
    proof_to_collect: ['Confirm the one action the page should drive', 'Verify the correct team contact and response process', 'Check what information is needed to qualify an enquiry'],
    questions: ['What is the most valuable enquiry you want more of?', 'What details do you need before you can respond?', 'Who receives and follows up new enquiries?'],
  },
};

const TARGET_SEGMENTS = [
  {
    id: 'clinics-pharmacies',
    title: 'Clinics, dental practices and pharmacies',
    service_key: 'business_website',
    buyer_problem: 'People need to confirm services, location, opening hours and how to reach the right desk.',
    angle: 'A clear clinic or pharmacy website that makes services, directions and enquiries easy to find.',
    qualify_when: ['The clinic or pharmacy has a public-facing location and current services.', 'Patients need to confirm hours, location, services or the right contact route.', 'A decision-maker or responsible administrator can be reached.'],
    avoid_when: ['The business is closed or cannot be independently confirmed.', 'A reliable existing website already answers the main patient questions and makes contact easy.'],
    categories: ['clinic', 'dental', 'medical', 'pharmacy', 'chemist', 'diagnostic', 'health'],
    queries: ['clinics in Kampala Uganda', 'dental clinics in Ntinda Kampala', 'pharmacies in Nansana Wakiso', 'medical centres in Entebbe Uganda'],
  },
  {
    id: 'hotels-hospitality',
    title: 'Hotels, guest houses and venues',
    service_key: 'landing_page',
    buyer_problem: 'Guests compare rooms, amenities, location and availability before making contact.',
    angle: 'A mobile-friendly room and booking enquiry page with photos, amenities, location and a direct contact route.',
    qualify_when: ['Rooms, event space or accommodation are currently offered.', 'Customers must ask about availability, rates or amenities before booking.', 'The business can respond to booking enquiries.'],
    avoid_when: ['The venue is permanently closed or no longer accepts bookings.', 'An existing booking flow already works well on mobile.'],
    categories: ['hotel', 'guest house', 'lodge', 'resort', 'venue', 'accommodation'],
    queries: ['guest houses in Entebbe Uganda', 'boutique hotels in Kampala Uganda', 'event venues in Wakiso Uganda', 'lodges in Jinja Uganda'],
  },
  {
    id: 'retail-catalogues',
    title: 'Furniture, hardware and specialist retail',
    service_key: 'ecommerce_catalogue',
    buyer_problem: 'Customers want to see product options and enquire without visiting multiple shops.',
    angle: 'A searchable product catalogue with photos, categories and WhatsApp order or quote requests.',
    qualify_when: ['The business sells multiple products or product variations.', 'Customers repeatedly ask for photos, options, availability or prices.', 'The team can keep product information reasonably current.'],
    avoid_when: ['The business has no stable product range or cannot maintain catalogue details.', 'A working online catalogue and order journey already meet customer needs.'],
    categories: ['furniture', 'hardware', 'boutique', 'supermarket', 'retail', 'electronics', 'building materials'],
    queries: ['furniture shops in Kampala Uganda', 'hardware stores in Wakiso Uganda', 'building materials suppliers in Nansana', 'electronics shops in Ntinda Kampala'],
  },
  {
    id: 'professional-services',
    title: 'Professional and advisory firms',
    service_key: 'business_website',
    buyer_problem: 'Prospective clients need confidence in the firm, its services and the right way to enquire.',
    angle: 'A credibility-focused website with clear service areas, team information and an enquiry path.',
    qualify_when: ['The firm sells considered services where credibility and clarity matter.', 'Prospects need to understand expertise, service scope or how to request a consultation.', 'The firm has real credentials, work examples or team information it can publish.'],
    avoid_when: ['The firm cannot substantiate the credentials or claims it wants to publish.', 'An existing site already communicates the offer and enquiry route clearly.'],
    categories: ['law firm', 'accounting', 'consultancy', 'architect', 'engineering', 'surveying', 'professional'],
    queries: ['law firms in Kampala Uganda', 'accounting firms in Ntinda Kampala', 'architectural firms in Kampala Uganda', 'engineering consultants in Wakiso Uganda'],
  },
  {
    id: 'schools-training',
    title: 'Schools and training providers',
    service_key: 'landing_page',
    buyer_problem: 'Parents and learners need admissions information, programmes, fees guidance and contact details.',
    angle: 'An admissions-focused page with programmes, requirements, directions and a clear enquiry route.',
    qualify_when: ['The school or training provider is currently enrolling or accepting enquiries.', 'Parents or learners need programme, requirements, fee-guidance or location information.', 'A responsible admissions contact can handle enquiries.'],
    avoid_when: ['The institution is not operating or is not accepting enquiries.', 'An existing admissions page already gives current information and an obvious contact route.'],
    categories: ['school', 'college', 'academy', 'training', 'institute', 'education'],
    queries: ['private schools in Wakiso Uganda', 'nursery schools in Nansana Uganda', 'training institutes in Kampala Uganda', 'secondary schools in Entebbe Uganda'],
  },
];

function clean(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function auditWarnings(lead) {
  const audit = lead.website_audit && lead.website_audit.requested_url === lead.website_url
    ? lead.website_audit : null;
  return (audit?.checks || []).filter((item) => item.status === 'warning');
}

export function recommendServiceKey(lead = {}) {
  const category = clean(`${lead.category || ''} ${lead.category_group || ''}`);
  const assessment = lead.website_assessment && typeof lead.website_assessment === 'object' ? lead.website_assessment : {};
  const warnings = auditWarnings(lead);
  const issueWords = ['mobile_usability', 'outdated_design', 'difficult_navigation', 'missing_business_info', 'missing_contact_options', 'performance_concerns', 'poor_service_presentation'];
  const hasRecordedIssues = issueWords.some((key) => Boolean(assessment[key]));
  const hasAuditIssue = warnings.length > 0;

  const hasExistingSite = Boolean(lead.website_url) || ['exists', 'active', 'needs_improvement', 'unavailable'].includes(lead.website_status);
  const verifiedImprovement = lead.website_status !== 'needs_improvement' || Boolean(lead.verified_at || hasAuditIssue || hasRecordedIssues);
  if (hasExistingSite && verifiedImprovement && (hasRecordedIssues || hasAuditIssue || lead.website_status === 'needs_improvement' || lead.website_status === 'unavailable')) {
    return 'website_redesign';
  }
  const retail = /furniture|hardware|boutique|supermarket|retail|electronics|appliance|building materials|wholesale|shop|store/.test(category);
  const serviceCatalogueCategory = /pharmacy|chemist|clinic|medical|health|professional|school/.test(category);
  const noDedicatedSite = ['no_website', 'none', 'social_only', 'dead_or_placeholder'].includes(lead.website_status) || (!lead.website_url && !lead.website_status);
  if (assessment.no_product_catalogue && !serviceCatalogueCategory) return 'ecommerce_catalogue';
  if (retail && noDedicatedSite) return 'ecommerce_catalogue';
  if (hasExistingSite && /clinic|medical|health|pharmacy|chemist|school|professional|real estate|property|salon/.test(category)) return 'landing_page';
  if (/hotel|guest house|lodge|resort|venue|restaurant|salon|real estate|property|school|college|training|academy/.test(category)) {
    return 'landing_page';
  }
  return 'business_website';
}

export function getServicePlaybook(lead = {}) {
  const key = recommendServiceKey(lead);
  const playbook = SERVICE_PLAYBOOKS[key] || SERVICE_PLAYBOOKS.business_website;
  const category = clean(`${lead.category || ''} ${lead.category_group || ''}`);
  const segment = TARGET_SEGMENTS.find((item) => item.categories.some((word) => category.includes(clean(word)))) || null;
  const warnings = auditWarnings(lead);
  const firstIdea = segment?.angle || playbook.first_idea;
  return {
    ...playbook,
    service_key: key,
    offer_name: playbook.label,
    segment_id: segment?.id || null,
    segment_name: segment?.title || null,
    buyer_problem: segment?.buyer_problem || playbook.promise,
    pitch_angle: firstIdea,
    evidence_note: lead.verified_at
      ? 'The business record is marked verified. Still confirm the exact website or customer-journey issue before using it in outreach.'
      : warnings.length
        ? 'A static homepage HTML check flagged items to review. This is not a visual or real-phone test; confirm the issue manually before mentioning it.'
        : 'This is a suggested service angle based on the recorded category and details, not a verified business problem.',
    questions: [...playbook.questions],
    deliverables: [...playbook.deliverables],
  };
}

export function computeServiceFit(lead = {}, icp = null) {
  const playbook = getServicePlaybook(lead);
  const category = clean(`${lead.category || ''} ${lead.category_group || ''}`);
  const hasCategory = Boolean(category);
  const warnings = auditWarnings(lead);
  const assessment = lead.website_assessment && typeof lead.website_assessment === 'object' ? lead.website_assessment : {};
  const issueKeys = ['mobile_usability', 'outdated_design', 'difficult_navigation', 'missing_business_info', 'missing_contact_options', 'no_product_catalogue', 'poor_service_presentation', 'performance_concerns'];
  const recordedIssues = issueKeys.some((key) => Boolean(assessment[key]));
  const websiteKnown = Boolean(lead.website_url || lead.website_status && lead.website_status !== 'not_verified');
  // Static HTML warnings are useful source evidence, but they are not a manual
  // verification of the business, live mobile rendering or the enquiry journey.
  const verified = Boolean(lead.verified_at);
  const evidence = [];
  const gaps = [];
  let score = 35;

  if (hasCategory) {
    score += 20;
    evidence.push(`Business category recorded as ${lead.category || lead.category_group}.`);
  } else {
    gaps.push('Add the business category to match the right Rayaatta service.');
  }

  if (warnings.length || (recordedIssues && lead.verified_at)) {
    score += warnings.length && !lead.verified_at ? 22 : 30;
    evidence.push(warnings.length
      ? `Static homepage HTML check recorded ${warnings.length} warning${warnings.length === 1 ? '' : 's'} for manual review.`
      : 'Manual website assessment records specific improvement needs.');
    if (warnings.length && !lead.verified_at) gaps.push('Confirm the audit findings visually and on a real phone before using them in outreach.');
  } else if (['no_website', 'social_only', 'dead_or_placeholder', 'none'].includes(lead.website_status)) {
    score += lead.verified_at ? 30 : 15;
    evidence.push(lead.verified_at ? 'A website gap is marked as verified.' : 'A website gap is recorded but still needs manual confirmation.');
    if (!lead.verified_at) gaps.push('Confirm that no separate website exists before using a no-website pitch.');
  } else if (websiteKnown) {
    score += 5;
    evidence.push('A website or website status is recorded.');
  } else {
    gaps.push('Check the business website before deciding whether to pitch a new site or a redesign.');
  }

  const targetServices = Array.isArray(icp?.target_services) ? icp.target_services : [];
  if (targetServices.length) {
    if (targetServices.includes(playbook.service_key)) {
      score += 15;
      evidence.push(`Suggested service “${playbook.service_key.replace(/_/g, ' ')}” matches the saved service targets.`);
    } else {
      score -= 10;
      gaps.push('The suggested service is outside the currently selected service targets.');
    }
  }

  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  const confidence = verified ? 'verified' : hasCategory || websiteKnown || warnings.length ? 'source_recorded' : 'unknown';
  return {
    key: 'service_fit',
    label: 'Fit for Rayaatta services',
    score: bounded,
    status: bounded >= 80 ? 'strong' : bounded >= 60 ? 'good' : bounded >= 35 ? 'watch' : 'weak',
    confidence,
    evidence,
    gaps,
    service_key: playbook.service_key,
    service_label: playbook.offer_name,
  };
}

export function buildProspectingPlaybook() {
  return TARGET_SEGMENTS.map((segment) => ({
    ...segment,
    service_label: SERVICE_PLAYBOOKS[segment.service_key].label,
    areas: [...AREA_FOCUS],
    qualify_when: [...(segment.qualify_when || [])],
    avoid_when: [...(segment.avoid_when || [])],
    searches: segment.queries.map((query) => ({
      query,
      url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
      maps_url: `https://www.google.com/maps/search/${encodeURIComponent(query)}`,
    })),
  }));
}
