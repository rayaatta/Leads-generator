// Quick-pick discovery presets for Kampala.
// Each preset is a category x neighbourhood query that maps directly onto the
// existing POST /api/discovery/search payload. No business records or
// statistics are stored here — only reusable search terms and guidance.

export const DISCOVERY_PRESETS = [
  {
    id: 'pharmacies-ntinda',
    label: 'Pharmacies in Ntinda',
    category: 'Pharmacies',
    location: 'Ntinda',
    tag: 'Health',
    hint: 'Community pharmacies often rely on walk-ins and need a findable web presence.',
  },
  {
    id: 'clinics-bugolobi',
    label: 'Clinics in Bugolobi',
    category: 'Clinics',
    location: 'Bugolobi',
    tag: 'Health',
    hint: 'Clinics benefit from service lists, directions and enquiry forms.',
  },
  {
    id: 'restaurants-kololo',
    label: 'Restaurants in Kololo',
    category: 'Restaurants',
    location: 'Kololo',
    tag: 'Hospitality',
    hint: 'Menus, reservations and location details are high-intent searches.',
  },
  {
    id: 'hotels-cbd',
    label: 'Hotels in Kampala CBD',
    category: 'Hotels',
    location: 'Kampala CBD',
    tag: 'Hospitality',
    hint: 'Room and booking information is expected online by travellers.',
  },
  {
    id: 'boutiques-kisementi',
    label: 'Boutiques in Kisementi',
    category: 'Boutiques',
    location: 'Kisementi',
    tag: 'Retail',
    hint: 'Catalogue and WhatsApp ordering pages help small retailers sell online.',
  },
  {
    id: 'supermarkets-nakawa',
    label: 'Supermarkets in Nakawa',
    category: 'Supermarkets',
    location: 'Nakawa',
    tag: 'Retail',
    hint: 'Stock, delivery and opening hours are useful to publish online.',
  },
  {
    id: 'hardware-kabalagala',
    label: 'Hardware stores in Kabalagala',
    category: 'Hardware stores',
    location: 'Kabalagala',
    tag: 'Retail',
    hint: 'Product and quote requests are a strong fit for a simple catalogue site.',
  },
  {
    id: 'real-estate-kololo',
    label: 'Real estate agencies in Kololo',
    category: 'Real estate agencies',
    location: 'Kololo',
    tag: 'Professional',
    hint: 'Listings and lead capture forms support higher-value enquiries.',
  },
  {
    id: 'schools-makindye',
    label: 'Schools in Makindye',
    category: 'Schools',
    location: 'Makindye',
    tag: 'Education',
    hint: 'Admissions, fees and contact information are commonly searched.',
  },
  {
    id: 'salons-ntinda',
    label: 'Salons in Ntinda',
    category: 'Salons',
    location: 'Ntinda',
    tag: 'Services',
    hint: 'Service menus, prices and booking links reduce back-and-forth calls.',
  },
  {
    id: 'furniture-cbd',
    label: 'Furniture shops in Kampala CBD',
    category: 'Furniture shops',
    location: 'Kampala CBD',
    tag: 'Retail',
    hint: 'Photo catalogues help customers see products before visiting.',
  },
  {
    id: 'professional-services-nakawa',
    label: 'Professional services in Nakawa',
    category: 'Professional services',
    location: 'Nakawa',
    tag: 'Professional',
    hint: 'Credibility pages and enquiry forms build trust for service firms.',
  },
];

// Plain-language explanation of what the UI shows on result cards. These are
// prioritisation rules, not claims about any specific business.
export const PRIORITY_GUIDE = [
  {
    key: 'high',
    label: 'High priority',
    description: 'Matches both your ICP industries and ICP locations.',
  },
  {
    key: 'medium',
    label: 'Medium priority',
    description: 'Matches either your ICP industries or your ICP locations.',
  },
  {
    key: 'low',
    label: 'Low priority',
    description: 'Outside the current ICP profile — still shown, just ranked lower.',
  },
  {
    key: 'unprioritized',
    label: 'Not prioritised',
    description: 'Save an ICP profile in Settings to rank results automatically.',
  },
];

export const WEBSITE_OPPORTUNITY_NOTE = 'No website listed in Google Places — verify independently before marking as no website.';
