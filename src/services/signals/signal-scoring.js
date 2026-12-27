import { computeLeadScore } from '../../sources/lead-score.js';
import { computeIntentScore, DIRECTORY_SOURCE_TYPES } from '../../sources/intent-rules.js';

/**
 * Re-score a stored discovery signal with the current evidence rules.
 * This is intentionally computed at read time so old inbox rows are corrected
 * after a scoring update without requiring users to rerun discovery.
 */
export function scoreStoredSignal(signal = {}, { now = new Date() } = {}) {
  const sourceType = String(signal.source_type || 'manual');
  const text = [signal.title, signal.snippet, signal.category, signal.area, signal.address]
    .filter(Boolean).join('\n');
  const intent = computeIntentScore({
    text,
    title: signal.title || '',
    snippet: signal.snippet || '',
    source_type: sourceType,
    signal_date: signal.signal_date || null,
    signal_date_is_observed: !DIRECTORY_SOURCE_TYPES.has(sourceType),
    website_url: signal.website_url || null,
    website_status: signal.website_status || null,
    contact_hints: signal.contact_hints || {},
    phone: signal.phone_normalized || signal.phone || null,
    email: signal.email || null,
    has_whatsapp: Boolean(signal.has_whatsapp),
    now,
  });

  const leadScore = computeLeadScore({
    business_name: signal.business_name || signal.title || '',
    title: signal.title || '',
    category: signal.category || '',
    category_group: signal.category_group || null,
    area: signal.area || '',
    address: signal.address || '',
    website_url: signal.website_url || null,
    website_status: signal.website_status || null,
    website_gap_status: signal.website_status || null,
    website_audit: signal.website_audit || null,
    website_verified: Boolean(signal.website_verified),
    verified_at: signal.verified_at || null,
    rating: signal.rating ?? null,
    review_count: signal.review_count ?? null,
    last_review_date: signal.last_review_date || null,
    has_hours: Boolean(signal.has_hours),
    has_photos: Boolean(signal.has_photos),
    photos_count: signal.photos_count ?? null,
    phone: signal.phone_normalized || signal.phone || null,
    email: signal.email || null,
    contact_hints: signal.contact_hints || {},
    has_whatsapp: Boolean(signal.has_whatsapp),
    source_meta: signal.source_meta || {},
  }, { now });

  const scoreReasons = leadScore.display_reasons || [
    ...leadScore.reasons,
    ...(leadScore.deductions || []),
    ...(leadScore.observations || []),
  ];

  return {
    ...signal,
    intent_score: intent.score,
    signal_strength: intent.signal_strength,
    why_matched: intent.reasons.map((reason) => `${reason.label}${reason.evidence ? `: ${reason.evidence}` : ''}`),
    lead_score: leadScore.score,
    lead_grade: leadScore.grade,
    score_reason_codes: leadScore.reason_codes,
    score_reasons: scoreReasons,
    score_confidence: leadScore.flags.website_absence_verified ? 'verified' : 'source_recorded',
  };
}
