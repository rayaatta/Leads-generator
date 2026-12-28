import { computeLeadScore } from '../../sources/lead-score.js';

export const PROSPECT_QUALIFICATION_RULE_VERSION = '2026-12-v1';

const BUYING_INTENT_RE = /\b(?:looking for|seeking|need|needs|want|wants|hiring|recommend|quotation|quote|redesign)\b[^.!?\n]{0,120}\b(?:website|web developer|web designer|web design|online shop|booking system|landing page)\b/i;
const DIRECTORY_SOURCES = new Set([
  'google_places', 'uganda_directory', 'find_ug', 'nhfr_facilities',
  'licensing_lists', 'professional_registers', 'jiji_ug', 'csv', 'manual_directory',
]);

function validDate(value, now) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date > now) return null;
  const ageDays = (now.getTime() - date.getTime()) / 86400000;
  return ageDays <= 90 ? { date: date.toISOString(), ageDays } : null;
}

function sameWebsite(left, right) {
  try {
    const a = new URL(String(left));
    const b = new URL(String(right));
    return ['http:', 'https:'].includes(a.protocol) && ['http:', 'https:'].includes(b.protocol)
      && a.hostname.toLowerCase().replace(/^www\./, '') === b.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
}

function websiteAuditForCandidate(candidate) {
  const audit = candidate.website_audit;
  if (!audit || !candidate.website_url || !audit.checked_at
      || !Number.isFinite(Number(audit.http_status))
      || Number(audit.http_status) < 200 || Number(audit.http_status) >= 400) return null;
  if (audit.requested_url && !sameWebsite(audit.requested_url, candidate.website_url)) return null;
  if (audit.final_url && !sameWebsite(audit.final_url, candidate.website_url)) return null;
  return audit;
}

function currentBuyingEvidence(candidate, now) {
  const evidence = [];
  const sourceType = String(candidate.source_type || '').toLowerCase();
  const directText = [candidate.title, candidate.snippet, candidate.raw_text]
    .filter(Boolean).join('\n');

  if (!DIRECTORY_SOURCES.has(sourceType) && BUYING_INTENT_RE.test(directText)) {
    const date = ['quick_capture', 'manual'].includes(sourceType)
      ? { date: candidate.signal_date || now.toISOString(), ageDays: 0 }
      : validDate(candidate.signal_date || candidate.observed_at, now);
    const sourceUrl = candidate.source_url || candidate.source_meta?.source_url || null;
    if (date && sourceUrl) {
      evidence.push({
        label: 'Source text expresses a direct need for web work',
        points: 100,
        evidence: directText.slice(0, 360),
        source_url: sourceUrl,
        observed_at: date.date,
      });
    }
  }

  const research = candidate.buying_signal_research;
  for (const signal of Array.isArray(research?.signals) ? research.signals : []) {
    const text = `${signal.title || ''}\n${signal.snippet || ''}`;
    const date = validDate(signal.observed_at, now);
    if (!BUYING_INTENT_RE.test(text) || !date || !signal.url
        || signal.identity_match !== 'name_tokens_in_search_result') continue;
    evidence.push({
      label: 'Recent public result contains a business-matched request for web work',
      points: 100,
      evidence: text.slice(0, 360),
      source_url: signal.url,
      observed_at: date.date,
    });
  }
  return evidence;
}

function isWebsiteAbsenceVerified(candidate) {
  return Boolean(candidate.website_verified
    || candidate.source_meta?.website_verified
    || (candidate.verified_at && ['no_website', 'none', 'social_only'].includes(
      String(candidate.website_status || candidate.website_gap_status || '').toLowerCase(),
    )));
}

function auditFindings(audit) {
  const items = Array.isArray(audit?.rayaatta_sales_hooks?.items)
    ? audit.rayaatta_sales_hooks.items : [];
  const seen = new Set();
  return items.filter((item) => {
    const key = String(item?.key || '').trim();
    if (!key || seen.has(key) || !(Number(item.points) > 0)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Decide whether researched evidence is strong enough for the Signals Inbox.
 * The score describes fit/opportunity; qualification itself requires a direct
 * current request, a verified website absence, or multiple audited weaknesses.
 */
export function qualifyProspect(candidate = {}, { now = new Date() } = {}) {
  const currentTime = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date(now || Date.now());
  const leadScore = computeLeadScore(candidate, { now: currentTime });
  const reasons = (leadScore.display_reasons || []).map((reason) => ({
    label: reason.label,
    points: reason.points,
    evidence: reason.evidence || null,
  }));
  const blockers = [];
  const buyingEvidence = currentBuyingEvidence(candidate, currentTime);
  const audit = websiteAuditForCandidate(candidate);
  const findings = auditFindings(audit);
  const verifiedNoWebsite = isWebsiteAbsenceVerified(candidate)
    && !candidate.website_url
    && ['none', 'no_website', 'social_only'].includes(
      String(candidate.website_status || candidate.website_gap_status || 'none').toLowerCase(),
    );
  let tier = 'unqualified';

  if (buyingEvidence.length > 0) {
    tier = 'hot';
    reasons.push(...buyingEvidence);
  } else if (verifiedNoWebsite) {
    tier = 'warm';
    reasons.push({
      label: 'No dedicated website absence was manually verified',
      points: 25,
      evidence: 'A human-confirmed website check recorded no dedicated website.',
      source_url: candidate.source_url || null,
      observed_at: candidate.verified_at || null,
    });
  } else if (candidate.website_url) {
    if (!audit) {
      blockers.push('The website has not been successfully inspected; no website issues are assumed.');
    } else if (findings.length < 2) {
      blockers.push(findings.length === 1
        ? 'Only one distinct website weakness was verified; at least two are required.'
        : 'A website exists, but no actionable website problem was found.');
    } else {
      tier = 'opportunity';
      for (const finding of findings) {
        reasons.push({
          label: finding.label,
          points: Number(finding.points) || 0,
          evidence: finding.observation || null,
          source_url: audit.final_url || candidate.website_url,
          observed_at: audit.checked_at,
        });
      }
    }
  } else if (!verifiedNoWebsite) {
    blockers.push('A Maps or directory listing has no website URL, but website absence is not verified.');
  }

  if (tier === 'unqualified') {
    blockers.push('No qualifying current buying signal or verified website opportunity was found.');
  }

  return {
    qualified: tier !== 'unqualified',
    tier,
    score: leadScore.score,
    grade: leadScore.grade,
    reasons,
    blockers,
    rule_version: PROSPECT_QUALIFICATION_RULE_VERSION,
    computed_at: currentTime.toISOString(),
    evidence: {
      buying_signal_count: buyingEvidence.length,
      website_audit_completed: Boolean(audit),
      distinct_website_findings: findings.length,
      website_absence_verified: verifiedNoWebsite,
    },
  };
}
