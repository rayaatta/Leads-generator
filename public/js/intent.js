// Intent-score badges, "Why it matched" and Not-a-Fit display helpers shared by
// leads, lead details, dashboard and the Signals Inbox.
import { escapeHtml, icon } from './ui.js';
import { notAFitReasonLabel } from './signals-api.js';

const STRENGTH_BADGES = {
  high_intent: { label: 'High Intent', cls: 'intent-high', iconName: 'sparkles' },
  medium_intent: { label: 'Medium Intent', cls: 'intent-medium', iconName: 'target' },
  directory_gap: { label: 'Directory Lead', cls: 'intent-directory', iconName: 'globe' },
  business_prospect: { label: 'Business Prospect', cls: 'intent-prospect', iconName: 'building-2' },
};

export function intentBadgeInfo(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const strength = entity.signal_strength || entity.intent_strength || '';
  const score = entity.intent_score === null || entity.intent_score === undefined ? null : Number(entity.intent_score);
  const sourceType = entity.source_type || '';
  const websiteStatus = entity.website_status || '';
  const websiteUrl = entity.website_url || '';

  if (STRENGTH_BADGES[strength]) return STRENGTH_BADGES[strength];
  if (sourceType === 'uganda_directory') return STRENGTH_BADGES.directory_gap;
  // A numeric score alone cannot prove buying intent. Treat legacy records
  // without an explicit strength as ordinary business prospects.
  if (score !== null && Number.isFinite(score)) return STRENGTH_BADGES.business_prospect;
  if (websiteStatus === 'no_website' || (!websiteUrl && websiteStatus === 'not_verified' && (sourceType === 'quick_capture' || sourceType === 'web_search' || sourceType === 'rss_intent'))) {
    return { label: 'Website Gap', cls: 'intent-gap', iconName: 'globe' };
  }
  if (strength === 'website_gap') return { label: 'Website Gap', cls: 'intent-gap', iconName: 'globe' };
  return null;
}

export function intentBadge(entity, { withScore = true } = {}) {
  const info = intentBadgeInfo(entity);
  if (!info) return '';
  const score = entity?.intent_score;
  const scoreText = withScore && score !== null && score !== undefined && Number.isFinite(Number(score))
    ? ` · ${Number(score)}` : '';
  return `<span class="badge intent-badge ${info.cls}" title="Intent score${score !== null && score !== undefined ? `: ${escapeHtml(score)}/100` : ''}">${icon(info.iconName)} ${escapeHtml(info.label)}${escapeHtml(scoreText)}</span>`;
}

export function whyMatchedReasons(entity) {
  if (!entity || typeof entity !== 'object') return [];
  const candidates = [
    entity.why_matched,
    entity.intent_reasons,
    entity.score_reasons?.intent_reasons,
    entity.score_reasons?.intent,
    entity.signal_reasons,
    entity.match_reasons,
  ];
  for (const value of candidates) {
    if (Array.isArray(value) && value.length > 0) {
      return value.map((v) => {
        if (typeof v === 'string') return v;
        const label = v?.label || v?.reason || v?.text || '';
        const pts = Number.isFinite(Number(v?.points)) ? ` (+${Number(v.points)})` : '';
        const evidence = v?.evidence ? ` — ${v.evidence}` : '';
        return label ? `${label}${pts}${evidence}` : '';
      }).filter(Boolean);
    }
    if (typeof value === 'string' && value.trim()) return [value.trim()];
  }
  // Fall back to recorded facts only (never invent reasons).
  const facts = [];
  const signal = entity.intent_signal || entity.signal_snippet || entity.snippet;
  if (signal) facts.push(`Signal: “${String(signal).slice(0, 160)}${String(signal).length > 160 ? '…' : ''}”`);
  if (entity.signal_date) facts.push(`Signal date: ${String(entity.signal_date).slice(0, 10)}`);
  if (entity.source_name || entity.source_type) facts.push(`Source: ${entity.source_name || entity.source_type}`);
  return facts;
}

export function whyMatchedHtml(entity) {
  const reasons = whyMatchedReasons(entity);
  if (reasons.length === 0) return '';
  return `<div class="why-matched"><span class="why-matched-label">${icon('target')} Why it matched</span>
    <ul>${reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul></div>`;
}

export function notAFitReasonHtml(entity) {
  const reason = entity?.not_a_fit_reason || entity?.dismiss_reason;
  if (!reason) return '';
  return `<div class="not-fit-reason"><span class="badge badge-outline">${icon('x')} Not a fit: ${escapeHtml(notAFitReasonLabel(reason))}</span></div>`;
}

export function buildBookmarklet(origin = location.origin) {
  const base = `${origin.replace(/\/$/, '')}/discover.html`;
  return "javascript:(function(){var s='';try{s=String(window.getSelection?window.getSelection():'').slice(0,1500);}catch(e){}"
    + `var u='${base}?capture_url='+encodeURIComponent(location.href)`
    + "+'&capture_title='+encodeURIComponent(document.title||'')"
    + "+'&capture_text='+encodeURIComponent(s);"
    + "window.open(u,'_blank','noopener');})();";
}

export function bookmarkletBlockHtml(origin = location.origin) {
  const href = buildBookmarklet(origin);
  return `
    <div class="bookmarklet-box">
      <div class="bookmarklet-steps">
        <p class="mb-0"><strong>1.</strong> Drag the button below onto your browser's bookmarks bar.</p>
        <p class="mb-0"><strong>2.</strong> On any business page or post, click the bookmark — Quick-Capture opens pre-filled with that page's URL, title and any text you highlighted.</p>
      </div>
      <div class="bookmarklet-actions">
        <a class="btn btn-primary bookmarklet-link" href="${escapeHtml(href)}" title="Drag me to your bookmarks bar">${icon('sparkles')} Capture to Rayaatta</a>
        <button type="button" class="btn btn-secondary btn-sm" data-copy-bookmarklet>${icon('copy')} Copy bookmarklet code</button>
      </div>
      <details class="bookmarklet-code">
        <summary class="small muted">Show bookmarklet code</summary>
        <pre class="code-block" data-bookmarklet-code>${escapeHtml(href)}</pre>
      </details>
    </div>`;
}

export function bindBookmarklet(root = document) {
  root.querySelectorAll('[data-copy-bookmarklet]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = root.querySelector('[data-bookmarklet-code]')?.textContent || '';
      try {
        await navigator.clipboard.writeText(code);
        btn.innerHTML = `${icon('check')} Copied`;
        setTimeout(() => { btn.innerHTML = `${icon('copy')} Copy bookmarklet code`; }, 2000);
      } catch {
        // Clipboard API may be unavailable (e.g. insecure context); the code block is selectable.
      }
    });
  });
}
