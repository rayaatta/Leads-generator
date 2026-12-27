// Deterministic, explainable intent scoring for buying signals (0-100).
// Kept separate from the website-gap opportunity score: a lead can have a
// high intent signal while still having an unverified website status.

const HIGH_INTENT_PATTERNS = [
  /\bneed(?:s|ed)?\s+(?:a\s+)?(?:new\s+)?website\b/i,
  /\blooking\s+for\s+(?:a\s+)?(?:web\s*(?:site)?\s*developer|web\s*designer|website)\b/i,
  /\bwant(?:s|ed)?\s+(?:a\s+)?website\b/i,
  /\b(?:build|create|make|design|redesign|revamp)\s+(?:me\s+|us\s+)?(?:a\s+)?(?:new\s+)?website\b/i,
  /\bwebsite\s+(?:redesign|developer|designer|development)\b/i,
  /\bonline\s+shop\b/i,
  /\be-?commerce\b/i,
  /\bbooking\s+system\b/i,
  /\blanding\s+page\b/i,
  /\bweb\s+developer\b/i,
  /\bweb\s+designer\b/i,
];

const MEDIUM_INTENT_PATTERNS = [
  /\bwebsite\b/i,
  /\bweb\s+presence\b/i,
  /\bdigital\s+marketing\b/i,
  /\bgoogle\s+my\s+business\b/i,
  /\bfacebook\s+page\b/i,
  /\bwhatsapp\s+catalogue\b/i,
  /\bprice\s+list\b/i,
  /\bcatalogue\b/i,
];

const UGANDA_PATTERN = /\b(uganda|kampala|entebbe|jinja|mbarara|wakiso|gulu|mbale|masaka|ntinda|bugolobi|kololo|nakawa|kisementi|kabalagala|makindye|rubaga)\b/i;

function isRecent(signalDate, now = new Date()) {
  if (!signalDate) return false;
  const d = new Date(signalDate);
  if (Number.isNaN(d.getTime())) return false;
  const days = (now.getTime() - d.getTime()) / 86400000;
  return days >= 0 && days <= 30;
}

/**
 * Score an intent signal from its text, recency, Uganda location and contact
 * availability. Returns { score, label, reasons }.
 */
export function computeIntentScore({ text = '', signal_date = null, contact_hints = null, source_type = null } = {}) {
  const haystack = String(text || '');
  const reasons = [];
  let score = 0;

  const highMatches = HIGH_INTENT_PATTERNS.filter((re) => re.test(haystack));
  if (highMatches.length > 0) {
    score += 50;
    reasons.push({ key: 'explicit_web_need', label: 'Explicitly mentions needing a website / web service', points: 50 });
  } else {
    const mediumMatches = MEDIUM_INTENT_PATTERNS.filter((re) => re.test(haystack));
    if (mediumMatches.length > 0) {
      score += 20;
      reasons.push({ key: 'website_related', label: 'Mentions a website or online presence', points: 20 });
    }
  }

  if (UGANDA_PATTERN.test(haystack)) {
    score += 20;
    reasons.push({ key: 'uganda_location', label: 'Mentions Uganda / Kampala location', points: 20 });
  }

  if (isRecent(signal_date)) {
    score += 15;
    reasons.push({ key: 'recent_signal', label: 'Signal is from the last 30 days', points: 15 });
  }

  const hints = contact_hints && typeof contact_hints === 'object' ? contact_hints : {};
  const hasContact = (Array.isArray(hints.phones) && hints.phones.length > 0)
    || (Array.isArray(hints.emails) && hints.emails.length > 0)
    || (Array.isArray(hints.whatsapp_links) && hints.whatsapp_links.length > 0);
  if (hasContact) {
    score += 15;
    reasons.push({ key: 'direct_contact', label: 'Direct contact details are available', points: 15 });
  }

  if (source_type === 'uganda_directory' && !hints.website_url) {
    score += 5;
    reasons.push({ key: 'directory_gap', label: 'Uganda directory listing without a website', points: 5 });
  }

  const bounded = Math.max(0, Math.min(100, score));
  return {
    score: bounded,
    label: bounded >= 60 ? 'high_intent' : bounded >= 30 ? 'medium_intent' : 'low_intent',
    reasons,
  };
}
