// 100-point lead qualification model for candidate signals.
// Pure, deterministic and explainable (reason codes + reasons). Separate from
// the legacy verified Website Gap Score (scoring-service.js) and the intent
// score (intent-rules.js); all three coexist for backward compatibility.

export const LEAD_SCORE_WEIGHTS = {
  website_gap: {
    social_only: 30,
    dead_or_placeholder: 30,
    none: 25,
    active: 0,
  },
  category_fit: {
    high: 25,
    mid: 18,
    retail: 8,
    other: 5,
  },
  reviews: {
    strong: 20,
    solid: 16,
    emerging: 12,
    low_rating: 5,
  },
  contactability: {
    mobile_plus: 15,
    phone_only: 10,
    email_only: 6,
    whatsapp_only: 12,
    none: 0,
  },
  completeness: {
    full: 10,
    partial: 5,
    none: 0,
  },
};

export const LEAD_GRADES = { A: 80, B: 65, C: 50, D: 0 };

export const WEBSITE_GAP_STATUSES = ['none', 'social_only', 'dead_or_placeholder', 'active'];

export const CATEGORY_GROUPS = [
  'health',
  'professional',
  'hospitality',
  'education',
  'construction',
  'beauty',
  'food',
  'auto',
  'printing',
  'events',
  'retail',
  'other',
];

export const HIGH_TICKET_GROUPS = ['health', 'professional', 'hospitality', 'education', 'construction'];
export const MID_TICKET_GROUPS = ['beauty', 'food', 'auto', 'printing', 'events'];

const CATEGORY_PATTERNS = [
  ['health', /\b(dental|dentist|clinic|medical|physio|physiotherap|diagnostic|laborator|lab\b|veterinar|pharmac|chemist|hospital|health\s*cent|doctor|maternity|nursing|optometr|radiology|imaging)\b/i],
  ['professional', /\b(law\s*firm|lawyer|advocate|legal|accounting|accountant|audit|tax\b|consultant|architect|quantity\s*survey|land\s*survey|engineering|engineer|surveyor|notary|company\s*secretar)\b/i],
  ['hospitality', /\b(guest\s*house|guesthouse|lodge|hostel|bed\s*and\s*breakfast|b&b|hotel|motel|resort|accommodation|tour\s*operat|safari)\b/i],
  ['education', /\b(nursery|primary\s*school|secondary\s*school|school|college|vocational|institute|academy|driving\s*school|training\s*cent|kindergarten|university)\b/i],
  ['construction', /\b(plumber|plumbing|electrician|electrical|welder|welding|carpenter|carpentry|solar\s*install|cctv|borehole|painter|painting|hardware|tile|paint\s*shop|construction|builder|building\s*supplies|steel|roofing|contractor)\b/i],
  ['auto', /\b(garage|car\s*wash|car\s*hire|car\s*rental|tyre|tire|spare\s*part|auto|automotive|mechanic|vehicle|motors)\b/i],
  ['printing', /\b(printing|printer|signage|sign\s*writer|photograph|photo\s*studio|branding|graphic\s*design)\b/i],
  ['events', /\b(event\s*planner|event\s*venue|events?|caterer|catering|bakery|cake\s*shop|party|wedding|garden\s*venue)\b/i],
  ['beauty', /\b(salon|salon\s*and\s*beauty|spa|beauty|barber|hairdress|nail|cosmetic)\b/i],
  ['food', /\b(restaurant|cafe|coffee|bistro|fast\s*food|food\s*court|eatery|juice|bar\s*and\s*restaurant)\b/i],
  ['retail', /\b(boutique|shop|store|supermarket|supermarket|retail|furniture|electronics|fashion|clothing|pharmacy\s*chain)\b/i],
];

export function classifyCategoryGroup(category = '', title = '') {
  const text = `${category || ''} ${title || ''}`;
  for (const [group, re] of CATEGORY_PATTERNS) {
    if (re.test(text)) return group;
  }
  return 'other';
}

const CHAIN_NAME_PATTERNS = [
  /\b(kfc|pizza\s*hut|domin(o'?s|os)|burger\s*king|subway|chicken\s*inn|cream\s*inn|java\s*house|cafe\s*javas|caf[eé]\s*javas)\b/i,
  /\b(stanbic|equity\s*bank|centenary\s*bank|absa|dfcu|housing\s*finance|barclays|standard\s*chartered|sacco)\b/i,
  /\b(mtn|airtel|africell|lycamobile|total\s*energies|totalenergies|shell|vivo\s*energy|petro\s*city)\b/i,
  /\b(carrefour|shoprite|game\s*stores|uchumi|nakumatt|tuskys|quickmart|capital\s*shoppers|quality\s*supermarket)\b/i,
  /\b(bata|samsung|tecno|itel|nokia|oppo|huawei|roofings|sadolin|mukwano|coca[-\s]?cola|pepsi|rwenzori|nile\s*breweries|uganda\s*breweries|movit|nice\s*house)\b/i,
  /\b(mcdonald|starbucks|hardrock|hard\s*rock|cineplex|century\s*cinema)\b/i,
];

const GOVERNMENT_NGO_PATTERNS = [
  /\b(ministry\s+of|government\s+of|republic\s+of\s+uganda|municipal\s+council|city\s+council|district\s+local\s+government|kcca|nira|ura\b|nssf|police\s+force|uganda\s+peoples?\s+defence|public\s+service)\b/i,
  /\b(non[-\s]?governmental|ngo\b|charity|foundation|faith[-\s]?based|not[-\s]?for[-\s]?profit|usa[i]?d|unicef|undp|who\b|world\s+bank|red\s+cross|save\s+the\s+children|oxfam|wateraid)\b/i,
];

export function isExcludedBusiness(name = '', category = '', meta = {}) {
  const text = `${name || ''} ${category || ''}`;
  if (meta?.permanently_closed || meta?.closed || meta?.permanentlyClosed) return { excluded: true, reason: 'permanently_closed' };
  if (/\b(permanently\s+closed|closed\s+permanently|now\s+closed)\b/i.test(text)) return { excluded: true, reason: 'permanently_closed' };
  for (const re of CHAIN_NAME_PATTERNS) {
    if (re.test(name || '')) return { excluded: true, reason: 'chain_or_franchise' };
  }
  for (const re of GOVERNMENT_NGO_PATTERNS) {
    if (re.test(text)) return { excluded: true, reason: 'government_or_ngo' };
  }
  return { excluded: false, reason: null };
}

export function normalizeWebsiteGapStatus({ website_url = null, website_status = null, website_gap_status = null, social_urls = [] } = {}) {
  if (WEBSITE_GAP_STATUSES.includes(website_gap_status)) return website_gap_status;
  const url = String(website_url || '').trim();
  const status = String(website_status || '').trim().toLowerCase();
  const hasSocial = Array.isArray(social_urls) && social_urls.length > 0;
  if (url) {
    if (/facebook\.com|fb\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|wa\.me|whatsapp\.com/i.test(url)) return 'social_only';
    if (status === 'broken' || status === 'dead' || status === 'dead_or_placeholder' || status === 'unavailable') return 'dead_or_placeholder';
    if (/example\.(com|org|net)|placeholder|underconstruction|coming[-_ ]?soon|wixsite\.com\/blank|linktr\.ee\/?$/i.test(url)) return 'dead_or_placeholder';
    return 'active';
  }
  if (hasSocial || status === 'social_only') return 'social_only';
  if (status === 'dead_or_placeholder' || status === 'broken' || status === 'no_website' || status === 'none' || status === 'missing' || !url) return 'none';
  return 'none';
}

export function isMobilePhone(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  const local = digits.startsWith('256') ? digits.slice(3) : digits;
  return /^[37]\d{8}$/.test(local);
}

export function gradeForScore(score) {
  if (score >= LEAD_GRADES.A) return 'A';
  if (score >= LEAD_GRADES.B) return 'B';
  if (score >= LEAD_GRADES.C) return 'C';
  return 'D';
}

function daysSince(iso, now) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor((now.getTime() - d.getTime()) / (24 * 60 * 60 * 1000));
}

/**
 * Compute the 100-point qualification score for a candidate/signal.
 * @returns {{score:number, grade:'A'|'B'|'C'|'D', reasons:Array<{code:string,label:string,points:number}>, reason_codes:string[], flags:object}}
 */
export function computeLeadScore(input = {}, { now = new Date() } = {}) {
  const reasons = [];
  const add = (code, label, points) => {
    if (points <= 0) return;
    reasons.push({ code, label, points });
  };

  const websiteStatus = normalizeWebsiteGapStatus({
    website_url: input.website_url,
    website_status: input.website_status,
    website_gap_status: input.website_gap_status,
    social_urls: input.social_urls || input.contact_hints?.social_urls || [],
  });
  const noWebsiteListed = websiteStatus === 'none' && !String(input.website_url || '').trim();
  const websiteAbsenceVerified = Boolean(input.website_verified || input.source_meta?.website_verified
    || (input.verified_at && ['no_website', 'none'].includes(String(input.website_status || '').toLowerCase())));
  const institutionName = `${input.business_name || ''} ${input.title || ''} ${input.category || ''}`;
  const isLargeInstitution = /\b(hospital|university|ministry|bank|corporation)\b/i.test(institutionName);
  let websitePoints = 0;
  if (websiteStatus === 'social_only') {
    websitePoints = LEAD_SCORE_WEIGHTS.website_gap.social_only;
    add('website_social_only', 'Social-media-only presence (no real website)', websitePoints);
  } else if (websiteStatus === 'dead_or_placeholder') {
    websitePoints = LEAD_SCORE_WEIGHTS.website_gap.dead_or_placeholder;
    add('website_dead_or_placeholder', 'Website is dead, broken or a placeholder', websitePoints);
  } else if (websiteStatus === 'none') {
    // A missing URL in a directory is not proof that the business has no site.
    websitePoints = websiteAbsenceVerified ? LEAD_SCORE_WEIGHTS.website_gap.none : 8;
    add(websiteAbsenceVerified ? 'website_none' : 'website_absence_unverified',
      websiteAbsenceVerified ? 'No website absence was verified' : 'No website URL is listed; absence is not verified', websitePoints);
  } else {
    add('website_active', 'Active website present', 0);
  }

  const categoryGroup = CATEGORY_GROUPS.includes(input.category_group)
    ? input.category_group
    : classifyCategoryGroup(input.category, input.title || input.business_name);
  let categoryPoints = 0;
  let categoryCode = 'category_other';
  if (HIGH_TICKET_GROUPS.includes(categoryGroup)) {
    categoryPoints = LEAD_SCORE_WEIGHTS.category_fit.high;
    categoryCode = 'category_high_fit';
  } else if (MID_TICKET_GROUPS.includes(categoryGroup)) {
    categoryPoints = LEAD_SCORE_WEIGHTS.category_fit.mid;
    categoryCode = 'category_mid_fit';
  } else if (categoryGroup === 'retail') {
    categoryPoints = LEAD_SCORE_WEIGHTS.category_fit.retail;
    categoryCode = 'category_retail';
  } else {
    categoryPoints = LEAD_SCORE_WEIGHTS.category_fit.other;
    categoryCode = 'category_other';
  }
  add(categoryCode, `Category fit: ${categoryGroup}`, categoryPoints);

  const rating = input.rating === null || input.rating === undefined || input.rating === ''
    ? null : Number(input.rating);
  const reviewCount = input.review_count === null || input.review_count === undefined || input.review_count === ''
    ? null : Number(input.review_count);
  let reviewPoints = 0;
  let emerging = false;
  if (rating !== null && Number.isFinite(rating) && rating < 3.5) {
    reviewPoints = rating >= 3.0 ? LEAD_SCORE_WEIGHTS.reviews.low_rating : 0;
    if (reviewPoints > 0) add('reviews_low_rating', `Low rating (${rating})`, reviewPoints);
    else add('reviews_very_low_rating', `Very low rating (${rating})`, 0);
  } else if (reviewCount !== null && Number.isFinite(reviewCount) && rating !== null && Number.isFinite(rating) && rating >= 4.0) {
    if (reviewCount >= 25 && rating <= 4.9) {
      reviewPoints = LEAD_SCORE_WEIGHTS.reviews.strong;
      add('reviews_strong', `${reviewCount} reviews at ${rating}`, reviewPoints);
    } else if (reviewCount >= 12) {
      reviewPoints = LEAD_SCORE_WEIGHTS.reviews.solid;
      add('reviews_solid', `${reviewCount} reviews at ${rating}`, reviewPoints);
    } else if (reviewCount >= 5 && HIGH_TICKET_GROUPS.includes(categoryGroup)) {
      reviewPoints = LEAD_SCORE_WEIGHTS.reviews.emerging;
      emerging = true;
      add('reviews_emerging', `Emerging: ${reviewCount} reviews at ${rating} (high-ticket category)`, reviewPoints);
    } else if (reviewCount >= 5) {
      add('reviews_below_default', `${reviewCount} reviews (below 12-review default)`, 0);
    }
  } else if (reviewCount !== null && Number.isFinite(reviewCount) && reviewCount < 12) {
    add('reviews_insufficient', `${reviewCount} reviews (below default)`, 0);
  }

  const hints = input.contact_hints && typeof input.contact_hints === 'object' ? input.contact_hints : {};
  const phones = Array.isArray(hints.phones) ? hints.phones : (input.phone ? [input.phone] : []);
  const emails = Array.isArray(hints.emails) ? hints.emails : (input.email ? [input.email] : []);
  const whatsapp = Array.isArray(hints.whatsapp) ? hints.whatsapp : (Array.isArray(hints.whatsapp_links) ? hints.whatsapp_links : []);
  const hasWhatsapp = Boolean(input.has_whatsapp) || whatsapp.length > 0;
  const hasMobile = phones.some((p) => isMobilePhone(p));
  const hasPhone = phones.length > 0;
  const hasEmail = emails.length > 0;
  let contactPoints = 0;
  let contactTier = 'none';
  if (hasMobile && (hasWhatsapp || hasEmail)) {
    contactPoints = LEAD_SCORE_WEIGHTS.contactability.mobile_plus;
    contactTier = 'mobile_plus';
    add('contact_mobile_plus', 'Mobile phone plus WhatsApp/email', contactPoints);
  } else if (hasPhone) {
    contactPoints = LEAD_SCORE_WEIGHTS.contactability.phone_only;
    contactTier = 'phone_only';
    add('contact_phone_only', 'Phone only', contactPoints);
  } else if (hasWhatsapp) {
    contactPoints = LEAD_SCORE_WEIGHTS.contactability.whatsapp_only;
    contactTier = 'whatsapp_only';
    add('contact_whatsapp_only', 'WhatsApp only', contactPoints);
  } else if (hasEmail) {
    contactPoints = LEAD_SCORE_WEIGHTS.contactability.email_only;
    contactTier = 'email_only';
    add('contact_email_only', 'Email only', contactPoints);
  }

  const hasHours = Boolean(input.has_hours || input.hours);
  const hasAddress = Boolean(input.address);
  const hasPhotos = Boolean(input.has_photos || (Number(input.photos_count) > 0));
  const age = daysSince(input.last_review_date, now);
  const recentReview = age !== null && age <= 183;
  const completenessCount = [hasHours, hasAddress, recentReview, hasPhotos].filter(Boolean).length;
  let completenessPoints = 0;
  if (completenessCount >= 4) {
    completenessPoints = LEAD_SCORE_WEIGHTS.completeness.full;
    add('completeness_full', 'Hours, address, recent review and photos present', completenessPoints);
  } else if (completenessCount >= 1) {
    completenessPoints = LEAD_SCORE_WEIGHTS.completeness.partial;
    add('completeness_partial', `Partial profile completeness (${completenessCount}/4)`, completenessPoints);
  }

  const auditBonusRaw = Number(input.website_audit?.rayaatta_sales_hooks?.bonus_score) || 0;
  const auditBonus = Math.min(30, Math.max(0, Math.round(auditBonusRaw * 0.4)));
  if (auditBonus > 0) {
    const hooks = input.website_audit?.rayaatta_sales_hooks?.signals || [];
    add('website_audit_sales_hooks', `Audited sales hooks: ${hooks.slice(0, 3).join(', ') || 'website improvement signals'}`, auditBonus);
  }

  const raw = websitePoints + categoryPoints + reviewPoints + contactPoints + completenessPoints + auditBonus;
  let score = Math.max(0, Math.min(100, Math.round(raw)));
  if (noWebsiteListed && !websiteAbsenceVerified) score = Math.min(score, 64);
  if (noWebsiteListed && isLargeInstitution) score = Math.min(score, 40);
  const grade = gradeForScore(score);
  const reason_codes = reasons.map((r) => r.code);

  return {
    score,
    grade,
    reasons,
    reason_codes,
    flags: {
      website_status: websiteStatus,
      website_absence_verified: websiteAbsenceVerified,
      institutional_review_required: Boolean(noWebsiteListed && isLargeInstitution),
      category_group: categoryGroup,
      emerging,
      rating,
      review_count: reviewCount,
      contact_tier: contactTier,
      has_whatsapp: hasWhatsapp,
      has_mobile: hasMobile,
      completeness: completenessCount,
    },
  };
}
