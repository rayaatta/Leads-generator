// Shared domain constants used by validation, scoring and the frontend API.

export const LEAD_STAGES = [
  'New',
  'Researching',
  'Ready to Contact',
  'Contacted',
  'Responded',
  'Interested',
  'Proposal Sent',
  'Won',
  'Lost',
  'Do Not Contact',
];

// Stages shown as columns on the Kanban pipeline.
export const PIPELINE_STAGES = [
  'New',
  'Researching',
  'Ready to Contact',
  'Contacted',
  'Interested',
  'Proposal Sent',
  'Won',
  'Lost',
];

export const WEBSITE_STATUSES = [
  'not_verified',
  'no_website',
  'exists',
  'needs_improvement',
  'unavailable',
  // New website-gap vocabulary (backward compatible with the legacy values).
  'none',
  'social_only',
  'dead_or_placeholder',
  'active',
];

export const WEBSITE_GAP_STATUSES = ['none', 'social_only', 'dead_or_placeholder', 'active'];

export const SOURCE_TYPES = [
  'manual',
  'csv',
  'google_places',
  'web_search',
  'uganda_directory',
  'find_ug',
  'nhfr_facilities',
  'licensing_lists',
  'professional_registers',
  'jiji_ug',
  'rss_intent',
  'quick_capture',
];

// Signals inbox source types (kept in sync with SOURCE_TYPES).
export const SIGNAL_SOURCE_TYPES = [
  'web_search',
  'uganda_directory',
  'find_ug',
  'nhfr_facilities',
  'licensing_lists',
  'professional_registers',
  'jiji_ug',
  'rss_intent',
  'quick_capture',
  'google_places',
  'csv',
  'manual',
];

export const SIGNAL_STRENGTHS = ['high_intent', 'medium_intent', 'directory_gap', 'business_prospect'];

export const SIGNAL_STATUSES = ['new', 'saved', 'dismissed'];

export const DISMISS_REASONS = [
  'Has good website',
  'Too small / no budget',
  'Outside Uganda',
  'Not target industry',
  'Already contacted',
];

export const AGENT_DEFAULT_SETTINGS = {
  enabled: false,
  run_time: '08:00',
  timezone: 'Africa/Nairobi',
  max_candidates: 25,
  sources: [
    'google_places',
    'uganda_directory',
    'find_ug',
    'nhfr_facilities',
    'licensing_lists',
    'professional_registers',
    'jiji_ug',
    'web_search',
    'rss_intent',
  ],
  rss_feeds: [],
  custom_queries: [],
  directory_urls: [],
  max_queries_per_run: 2,
};

export const ACTIVITY_TYPES = [
  'note',
  'call',
  'whatsapp',
  'email',
  'meeting',
  'proposal',
  'stage_change',
  'lead_created',
  'lead_updated',
  'lead_archived',
  'outreach_draft',
  'follow_up_completed',
  'follow_up_rescheduled',
  'score_recomputed',
  'sales_intelligence_recomputed',
  'sales_outcome',
  'website_audit',
  'other',
];

// Activity types that count as real human contact (update lead.last_contact_at).
export const CONTACT_ACTIVITY_TYPES = ['call', 'whatsapp', 'email', 'meeting'];

export const ASSESSMENT_KEYS = [
  'mobile_usability',
  'outdated_design',
  'difficult_navigation',
  'missing_business_info',
  'missing_contact_options',
  'no_product_catalogue',
  'poor_service_presentation',
  'performance_concerns',
  'other',
];

export const ASSESSMENT_LABELS = {
  mobile_usability: 'Mobile usability problems',
  outdated_design: 'Outdated design',
  difficult_navigation: 'Difficult navigation',
  missing_business_info: 'Important business info hard to find',
  missing_contact_options: 'No clear customer enquiry option',
  no_product_catalogue: 'No product / service catalogue',
  poor_service_presentation: 'Poor service presentation',
  performance_concerns: 'Performance concerns',
  other: 'Other issue',
};

export const BUSINESS_TYPES = ['small', 'established', 'growing'];

export const TARGET_CONDITIONS = [
  'no_website',
  'needs_improvement',
  'outdated_design',
  'poor_mobile',
  'missing_info',
  'not_verified',
];

export const TARGET_SERVICES = [
  'business_website',
  'website_redesign',
  'ecommerce_catalogue',
  'landing_page',
];

export const SERVICE_LABELS = {
  business_website: 'Business website',
  website_redesign: 'Website redesign',
  ecommerce_catalogue: 'E-commerce / product catalogue',
  landing_page: 'Landing page',
};

export const FOLLOW_UP_STATUSES = ['pending', 'completed', 'cancelled'];

export const DISCOVERY_CATEGORIES = [
  'Pharmacies',
  'Clinics',
  'Restaurants',
  'Hotels',
  'Boutiques',
  'Supermarkets',
  'Hardware stores',
  'Real estate agencies',
  'Schools',
  'Salons',
  'Furniture shops',
  'Professional services',
  'Other',
];

export const DISCOVERY_LOCATIONS = [
  'Kampala CBD',
  'Ntinda',
  'Nakawa',
  'Bugolobi',
  'Kololo',
  'Kisementi',
  'Kabalagala',
  'Makindye',
  'Rubaga',
  'Other',
];

// Demo/concept portfolio projects owned by Rayaatta Web Studio.
// They must always be described as demonstration/concept projects in outreach.
export const PORTFOLIO = [
  {
    id: 'mirembe_health',
    name: 'Mirembe Health',
    url: 'https://rayaatta.github.io/Mirembe-Health-care/',
    industries: ['clinics', 'dental', 'medical', 'doctor', 'hospital', 'health'],
    description: 'a demonstration healthcare website concept',
    pitch_angle: 'Patients can select a service and request an appointment straight to WhatsApp.',
  },
  {
    id: 'prenam_pharmacy',
    name: 'Prenam Pharmacy',
    url: 'https://rayaatta.github.io/Prenam-pharmacy/',
    industries: ['pharmacy', 'pharmacies', 'chemist', 'drug shop', 'drugstore'],
    description: 'a demonstration pharmacy website concept',
    pitch_angle: 'Customers can send prescription or refill requests and delivery locations in a few simple steps.',
  },
  {
    id: 'kampala_carry',
    name: 'Kampala Carry',
    url: 'https://rayaatta.github.io/Kampala-Carry/',
    industries: ['boutique', 'shop', 'bags', 'fashion', 'store', 'retail', 'furniture', 'hardware', 'supermarket', 'ecommerce'],
    description: 'a demonstration retail and product catalogue concept',
    pitch_angle: 'A mobile product catalogue with Kampala delivery-zone pricing and pre-filled WhatsApp orders.',
  },
  {
    id: 'uganda_family_tours',
    name: 'Uganda Family Tours',
    url: 'https://uganda-tours.musasizis199.workers.dev/',
    industries: ['tour', 'tours', 'safari', 'travel', 'tour operator', 'lodge'],
    description: 'a demonstration tour-operator website concept',
    pitch_angle: 'Mobile-friendly trip cards, saved itineraries and simple trip requests.',
  },
];
