import { api } from './api.js';
import {
  classificationLabel,
  confirmAction,
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatDateTime,
  icon,
  initShell,
  openModal,
  relativeTime,
  scorePill,
  setButtonLoading,
  stageBadge,
  toast,
  toDateTimeLocal,
  websiteStatusBadge,
  websiteStatusLabel,
} from './ui.js';
import { intentBadge, whyMatchedHtml, notAFitReasonHtml } from './intent.js';
import { sourceTypeLabel } from './signals-api.js';

const STAGES = [
  'New', 'Researching', 'Ready to Contact', 'Contacted', 'Responded',
  'Interested', 'Proposal Sent', 'Won', 'Lost', 'Do Not Contact',
];
const DRAFT_TABS = [
  ['whatsapp_initial', 'WhatsApp — initial'],
  ['whatsapp_short', 'WhatsApp — short'],
  ['email_professional', 'Professional email'],
  ['follow_up', 'Follow-up message'],
  ['suggested_service', 'Suggested service'],
  ['why_good_prospect', 'Why a good prospect'],
];
const ASSESSMENT_KEYS = [
  'mobile_usability', 'outdated_design', 'difficult_navigation', 'missing_business_info',
  'missing_contact_options', 'no_product_catalogue', 'poor_service_presentation',
  'performance_concerns', 'other',
];

const leadId = new URLSearchParams(location.search).get('id');
const state = {
  detail: null,
  draft: null,
  activeDraftTab: 'whatsapp_initial',
};

const els = {
  name: document.getElementById('lead-name'),
  badges: document.getElementById('lead-badges'),
  actions: document.getElementById('lead-actions'),
  error: document.getElementById('lead-error'),
  loading: document.getElementById('lead-loading'),
  content: document.getElementById('lead-content'),
  info: document.getElementById('lead-info'),
  meta: document.getElementById('lead-meta'),
  duplicates: document.getElementById('lead-duplicates'),
  sourceLabel: document.getElementById('lead-source-label'),
  scoreCard: document.getElementById('score-card'),
  activityList: document.getElementById('activity-list'),
  followupsList: document.getElementById('followups-list'),
  draftArea: document.getElementById('draft-area'),
  draftProviderBadge: document.getElementById('draft-provider-badge'),
  draftError: document.getElementById('draft-error'),
  outreachNotice: document.getElementById('outreach-notice'),
  assessmentError: document.getElementById('assessment-error'),
  followupError: document.getElementById('followup-error'),
  activityError: document.getElementById('activity-error'),
};

function activitySummary(activity) {
  if (activity.activity_type === 'sales_outcome') {
    try {
      const parsed = JSON.parse(activity.description);
      return `Sales outcome recorded: ${parsed.label || parsed.outcome || 'Outcome'}${parsed.channel ? ` via ${parsed.channel}` : ''}${parsed.reason ? ` — ${parsed.reason}` : ''}`;
    } catch { return 'Sales outcome recorded.'; }
  }
  if (activity.activity_type === 'outreach_draft') {
    try {
      const parsed = JSON.parse(activity.description);
      return `Outreach drafts generated (${parsed.provider === 'ai' ? 'AI' : 'template fallback'}${parsed.portfolio ? `, portfolio example: ${parsed.portfolio.name}` : ''}).`;
    } catch {
      return 'Outreach drafts generated.';
    }
  }
  return activity.description;
}

function activityIconName(type) {
  const map = {
    call: 'phone', whatsapp: 'phone', email: 'mail', meeting: 'users',
    proposal: 'briefcase', stage_change: 'kanban', lead_created: 'plus',
    outreach_draft: 'sparkles', follow_up_completed: 'check', follow_up_rescheduled: 'calendar',
    score_recomputed: 'target', sales_intelligence_recomputed: 'sparkles', sales_outcome: 'check', website_audit: 'globe', note: 'note',
  };
  return map[type] || 'note';
}

function activityLabel(type) {
  return String(type || '').replace(/_/g, ' ');
}

function latestDraftFromActivities(activities) {
  const found = (activities || []).find((a) => a.activity_type === 'outreach_draft');
  if (!found) return null;
  try {
    return JSON.parse(found.description);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Render functions
// ---------------------------------------------------------------------------
function renderHeader(lead) {
  els.name.textContent = lead.business_name;
  document.title = `${lead.business_name} — Rayaatta Leads`;
  const badges = [
    stageBadge(lead.stage),
    websiteStatusBadge(lead.website_status),
    intentBadge(lead),
    scorePill(lead.opportunity_score),
    lead.archived_at ? '<span class="badge badge-outline">Archived</span>' : '',
    lead.do_not_contact ? '<span class="badge badge-danger">Do Not Contact</span>' : '',
  ].filter(Boolean);
  els.badges.innerHTML = badges.join('');

  const archiveBtn = document.getElementById('archive-lead-btn');
  archiveBtn.innerHTML = lead.archived_at ? `${icon('refresh')} Restore` : `${icon('archive')} Archive`;
  const suppressBtn = document.getElementById('suppress-lead-btn');
  suppressBtn.classList.toggle('hidden', Boolean(lead.do_not_contact));
  els.actions.style.display = 'flex';
}

function renderInfo(detail) {
  const { lead, place_refs: refs, potential_duplicates: duplicates } = detail;
  const link = (url, text) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text || url)}</a>`;
  els.sourceLabel.textContent = `Source: ${lead.source_type || 'manual'}`;
  els.info.innerHTML = `
    <dt>Category</dt><dd>${escapeHtml(lead.category || '—')}</dd>
    <dt>Location / area</dt><dd>${escapeHtml(lead.area || '—')}</dd>
    <dt>Address</dt><dd>${escapeHtml(lead.address || '—')}</dd>
    <dt>Phone</dt><dd>${lead.phone ? `<a href="tel:${escapeHtml(lead.phone)}">${escapeHtml(lead.phone)}</a>` : '—'}</dd>
    <dt>Email</dt><dd>${lead.email ? `<a href="mailto:${escapeHtml(lead.email)}">${escapeHtml(lead.email)}</a>` : '—'}</dd>
    <dt>Website</dt><dd>${lead.website_url ? link(lead.website_url) : '<span class="muted">Not recorded</span>'}</dd>
    <dt>Decision-maker</dt><dd>${lead.decision_maker_name ? `${escapeHtml(lead.decision_maker_name)}${lead.decision_maker_title ? ` · ${escapeHtml(lead.decision_maker_title)}` : ''}` : '<span class="muted">Not identified</span>'}</dd>
    <dt>Social media</dt><dd>${lead.social_url ? link(lead.social_url) : '—'}</dd>
    <dt>Source URL</dt><dd>${lead.source_url ? link(lead.source_url) : '—'}</dd>
    <dt>Date verified</dt><dd>${lead.verified_at ? escapeHtml(formatDate(lead.verified_at)) : '<span class="muted">Not yet verified</span>'}</dd>
    <dt>Research notes</dt><dd style="white-space:pre-wrap">${escapeHtml(lead.notes || '—')}</dd>`;

  els.meta.innerHTML = `
    <dt>Source type</dt><dd>${escapeHtml(sourceTypeLabel(lead.source_type || 'manual'))}</dd>
    <dt>Intent score</dt><dd>${lead.intent_score !== null && lead.intent_score !== undefined ? `${escapeHtml(lead.intent_score)}/100 ${intentBadge(lead)}` : '<span class="muted">Not scored</span>'}</dd>
    <dt>Signal date</dt><dd>${lead.signal_date ? escapeHtml(formatDate(lead.signal_date)) : '<span class="muted">—</span>'}</dd>
    <dt>Not a fit reason</dt><dd>${lead.not_a_fit_reason ? notAFitReasonHtml(lead) : '<span class="muted">—</span>'}</dd>
    <dt>Place ID refs</dt><dd>${refs && refs.length > 0 ? refs.map((r) => `<code>${escapeHtml(r.place_id)}</code>`).join('<br>') : '<span class="muted">None</span>'}</dd>
    <dt>Created</dt><dd>${escapeHtml(formatDateTime(lead.created_at))}</dd>
    <dt>Last updated</dt><dd>${escapeHtml(formatDateTime(lead.updated_at))}</dd>
    <dt>Last contact</dt><dd>${lead.last_contact_at ? escapeHtml(formatDateTime(lead.last_contact_at)) : '<span class="muted">Never</span>'}</dd>
    <dt>Archived</dt><dd>${lead.archived_at ? escapeHtml(formatDateTime(lead.archived_at)) : 'No'}</dd>`;

  if (duplicates && duplicates.length > 0) {
    els.duplicates.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span><strong>Possible duplicate${duplicates.length > 1 ? 's' : ''}:</strong> ${duplicates.map((d) => `<a href="/lead-details.html?id=${encodeURIComponent(d.id)}">${escapeHtml(d.business_name)}</a> (${escapeHtml(d.matched_on.join(', '))})`).join('; ')}. Records are never merged automatically.</span></div>`;
  } else {
    els.duplicates.innerHTML = '';
  }
}

function renderAssessment(lead) {
  document.getElementById('a-website_status').value = lead.website_status || 'not_verified';
  document.getElementById('a-verified_at').value = lead.verified_at ? String(lead.verified_at).slice(0, 10) : '';
  const assessment = lead.website_assessment || {};
  document.querySelectorAll('#a-checkboxes input[data-key]').forEach((cb) => {
    cb.checked = Boolean(assessment[cb.dataset.key]);
  });
  document.getElementById('a-assessment_notes').value = lead.assessment_notes || '';
}

function renderScore(lead) {
  const score = lead.score_reasons && typeof lead.score_reasons === 'object' ? lead.score_reasons : {};
  const total = Number(lead.opportunity_score) || 0;
  const reasons = Array.isArray(score.reasons) ? score.reasons : [];
  const positives = Array.isArray(score.positive_observations) ? score.positive_observations : [];
  const missing = Array.isArray(score.missing_information) ? score.missing_information : [];
  const classification = score.classification || (total >= 70 ? 'high' : total >= 40 ? 'medium' : 'low');

  els.scoreCard.innerHTML = `
    <div class="score-hero">
      <div class="score-circle" style="--score:${total}"><span>${total}</span></div>
      <div>
        <div class="flex gap-1 items-center flex-wrap">
          <span class="badge ${classification === 'high' ? 'badge-teal' : classification === 'medium' ? 'badge-warning' : 'badge-outline'}">${escapeHtml(classificationLabel(total))} opportunity</span>
        </div>
        <div class="small muted mt-1">Internal prioritisation score (0–100), not a purchase probability.</div>
        <div class="small mt-1"><strong>Recommended service:</strong> ${escapeHtml(score.recommended_service_label || 'Business website')}</div>
      </div>
    </div>
    <h3 class="small" style="text-transform:uppercase;letter-spacing:0.05em;color:var(--muted)">Score breakdown</h3>
    ${reasons.length === 0
      ? '<p class="small muted">No scored observations yet. Mark research as verified and record what you observed to build the score.</p>'
      : reasons.map((r) => `
        <div class="score-reason">
          <div><div>${escapeHtml(r.label)}</div><div class="small muted">${escapeHtml(r.evidence || '')}</div></div>
          <span class="pts">+${Number(r.points) || 0}</span>
        </div>`).join('')}
    <div class="mt-2">
      <h3 class="small" style="text-transform:uppercase;letter-spacing:0.05em;color:var(--muted)">Positive observations</h3>
      ${positives.length > 0 ? `<ul class="score-list">${positives.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>` : '<p class="small muted">None recorded yet.</p>'}
    </div>
    <div class="mt-2">
      <h3 class="small" style="text-transform:uppercase;letter-spacing:0.05em;color:var(--muted)">Missing information</h3>
      ${missing.length > 0 ? `<ul class="score-list">${missing.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>` : '<p class="small muted">Nothing missing — research is complete.</p>'}
    </div>
    <p class="small muted mt-2 mb-0">Points are only awarded for verified observations. Weights are fixed in the MVP and can be made adjustable later.</p>`;
}

function renderIntent(lead) {
  const el = document.getElementById('intent-card-body');
  if (!el) return;
  const hasIntent = lead.intent_score !== null && lead.intent_score !== undefined
    || lead.intent_signal || (Array.isArray(lead.why_matched) && lead.why_matched.length > 0);
  if (!hasIntent) {
    el.innerHTML = '<p class="small muted mb-0">No intent signal recorded for this lead. Leads captured from the Signals Inbox, Quick-Capture or a directory import show their intent score and why they matched here.</p>';
    return;
  }
  const score = lead.intent_score !== null && lead.intent_score !== undefined ? Number(lead.intent_score) : null;
  el.innerHTML = `
    <div class="score-hero">
      ${score !== null ? `<div class="score-circle" style="--score:${Math.max(0, Math.min(100, score))}"><span>${escapeHtml(score)}</span></div>` : ''}
      <div>
        <div class="flex gap-1 items-center flex-wrap">
          ${intentBadge(lead) || '<span class="badge badge-outline">Intent signal</span>'}
          ${lead.signal_date ? `<span class="small muted">Signal date ${escapeHtml(formatDate(lead.signal_date))}</span>` : ''}
        </div>
        <div class="small muted mt-1">Intent score (0–100) is separate from the verified Website Gap Score and is based on the recorded signal text, recency, Uganda location and contact availability.</div>
      </div>
    </div>
    ${lead.intent_signal ? `<blockquote class="signal-snippet">${escapeHtml(lead.intent_signal)}</blockquote>` : ''}
    ${whyMatchedHtml(lead)}
    ${notAFitReasonHtml(lead)}`;
}

function renderWebsiteAudit(lead) {
  const el = document.getElementById('website-audit-result');
  const button = document.getElementById('run-website-audit-btn');
  if (!el || !button) return;
  button.disabled = !lead.website_url;
  button.title = lead.website_url ? 'Inspect the saved public homepage URL' : 'Add a website URL before running an audit';
  const audit = lead.website_audit;
  if (!audit) {
    el.innerHTML = `<p class="small muted mb-0">${lead.website_url ? 'No homepage audit yet. This checks public HTML signals such as page metadata, headings, contact routes and responsive markup.' : 'Add a website URL to enable the homepage audit.'}</p>`;
    return;
  }
  const isCurrent = audit.requested_url === lead.website_url;
  const statusMeta = { pass: 'badge-success', warning: 'badge-warning', fail: 'badge-danger', info: 'badge-outline' };
  const issues = (audit.checks || []).filter((item) => item.status === 'warning' || item.status === 'fail');
  const checks = (audit.checks || []).map((item) => `
    <div class="website-audit-check">
      <span class="badge ${statusMeta[item.status] || 'badge-outline'}">${escapeHtml(item.status || 'info')}</span>
      <div><strong>${escapeHtml(item.label)}</strong><p class="small muted mb-0">${escapeHtml(item.observation || '')}</p>${item.recommendation ? `<p class="small mt-1 mb-0">${escapeHtml(item.recommendation)}</p>` : ''}</div>
    </div>`).join('');
  el.innerHTML = `
    <div class="website-audit-summary">
      <div><strong>${Number(audit.technical_score) || 0}/100</strong><span class="small muted"> technical checks</span></div>
      <span class="badge ${issues.length ? 'badge-warning' : 'badge-success'}">${issues.length} item${issues.length === 1 ? '' : 's'} to review</span>
      <span class="small muted">HTTP ${Number(audit.http_status) || 0}</span>
    </div>
    ${!isCurrent ? '<div class="notice notice-warning mt-2"><span>The saved website URL has changed since this audit. Run it again before using these findings.</span></div>' : ''}
    <p class="small muted mt-2 mb-2">${escapeHtml(audit.title || audit.final_url || audit.requested_url || 'Homepage audit')} · checked ${escapeHtml(formatDateTime(audit.checked_at))}</p>
    ${audit.description ? `<p class="small mb-2">${escapeHtml(audit.description)}</p>` : ''}
    <div class="website-audit-checks">${checks}</div>
    <details class="small muted mt-2"><summary>Audit scope and limitations</summary><ul>${(audit.limitations || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>
    <p class="small muted mt-2 mb-0">The audit does not mark the website as verified and does not test visual design, actual mobile rendering or full form delivery.</p>`;
}

function renderSalesIntelligence(lead) {
  const el = document.getElementById('sales-intelligence-body');
  if (!el) return;
  const intel = lead.sales_intelligence;
  if (!intel || !intel.dimensions) {
    el.innerHTML = '<p class="small muted">Sales intelligence is not available yet. Refresh to calculate it from recorded evidence.</p>';
    return;
  }
  const tierLabels = {
    pursue: 'Pursue', strong_fit: 'Strong service fit', research: 'Research first', low_fit: 'Low service fit', suppressed: 'Suppressed',
    priority: 'Priority', strong: 'Strong prospect', develop: 'Needs development',
  };
  const confidenceLabels = { high: 'High evidence confidence', medium: 'Medium evidence confidence', low: 'Low evidence confidence' };
  const dimensions = Object.values(intel.dimensions);
  const dimensionRows = dimensions.map((dimension) => `
    <div class="si-dimension">
      <div class="flex justify-between items-center gap-2">
        <strong>${escapeHtml(dimension.label)}</strong>
        <span class="small tabular-nums">${Number(dimension.score) || 0}/100</span>
      </div>
      <div class="si-track"><span style="width:${Math.max(0, Math.min(100, Number(dimension.score) || 0))}%"></span></div>
      <div class="small muted">Evidence: ${escapeHtml(dimension.confidence || 'unknown').replace(/_/g, ' ')}</div>
      ${dimension.evidence?.length ? `<ul class="si-list">${dimension.evidence.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
      ${dimension.gaps?.length ? `<p class="small muted mb-0">${dimension.gaps.map(escapeHtml).join(' ')}</p>` : ''}
    </div>`).join('');
  const actions = Array.isArray(intel.next_actions) ? intel.next_actions : [];
  const playbook = intel.service_playbook || {};
  const deliverables = Array.isArray(playbook.deliverables) ? playbook.deliverables : [];
  const questions = Array.isArray(playbook.questions) ? playbook.questions : [];
  const opportunityScore = Number(intel.service_opportunity_score ?? intel.overall_score) || 0;
  const opportunityTier = intel.service_opportunity_tier || intel.priority_tier;
  el.innerHTML = `
    <div class="si-summary">
      <div class="si-score"><strong>${opportunityScore}</strong><span>/100</span></div>
      <div class="si-summary-copy">
        <span class="badge ${opportunityTier === 'pursue' || opportunityTier === 'priority' ? 'badge-teal' : opportunityTier === 'strong_fit' || opportunityTier === 'strong' ? 'badge-info' : opportunityTier === 'suppressed' ? 'badge-danger' : 'badge-outline'}">${escapeHtml(tierLabels[opportunityTier] || 'Research first')}</span>
        <div class="small muted mt-1">Service opportunity · ${escapeHtml(confidenceLabels[intel.confidence] || 'Low evidence confidence')}</div>
        <div class="small mt-1"><strong>Buying intent:</strong> ${Number(intel.dimensions.buying_intent?.score) || 0}/100 (scored separately)</div>
      </div>
    </div>
    ${playbook.offer_name ? `<div class="notice notice-info mt-2"><strong>Suggested offer: ${escapeHtml(playbook.offer_name)}</strong>${playbook.segment_name ? `<p class="small muted mb-0 mt-1">Target segment: ${escapeHtml(playbook.segment_name)}</p>` : ''}<p class="small mb-0 mt-1">${escapeHtml(playbook.pitch_angle || playbook.promise || '')}</p><p class="small muted mb-0 mt-1">${escapeHtml(playbook.evidence_note || '')}</p></div>` : ''}
    ${lead.recommendedDemo?.url ? `<div class="card-subtle mt-2"><strong>Relevant Rayaatta demo: ${escapeHtml(lead.recommendedDemo.name)}</strong><p class="small mb-1 mt-1">${escapeHtml(lead.recommendedDemo.pitch_angle || lead.recommendedDemo.description || '')}</p><a href="${escapeHtml(lead.recommendedDemo.url)}" target="_blank" rel="noopener noreferrer">View demonstration <span aria-hidden="true">↗</span></a><p class="small muted mb-0 mt-1">Demonstration concept, not a client case study.</p></div>` : ''}
    ${intel.next_best_action ? `<div class="card-subtle mt-2"><strong>Next best action</strong><p class="small mb-0 mt-1">${escapeHtml(intel.next_best_action)}</p></div>` : ''}
    ${deliverables.length ? `<div class="mt-2"><strong class="small">Possible deliverables</strong><ul class="si-list">${deliverables.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>` : ''}
    ${questions.length ? `<details class="mt-2"><summary class="small fw-semibold">Useful discovery questions</summary><ul class="si-list mt-2">${questions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : ''}
    <div class="si-dimensions">${dimensionRows}</div>
    <div class="mt-2">
      <h3 class="section-title">Research and sales actions</h3>
      ${actions.length ? `<ol class="si-actions">${actions.map((action) => `<li>${escapeHtml(action)}</li>`).join('')}</ol>` : '<p class="small muted">No further actions suggested. Review the lead status before contacting.</p>'}
    </div>
    ${intel.suppressed ? '<div class="notice notice-warning mt-2"><span>This lead is closed, archived or marked Do Not Contact. Outreach should remain blocked.</span></div>' : ''}
    <p class="small muted mt-2 mb-0">${escapeHtml(intel.explanation || 'Internal prioritisation aid only. Not a purchase probability.')}</p>`;
}

function renderDecisionMaker(lead) {
  document.getElementById('dm-name').value = lead.decision_maker_name || '';
  document.getElementById('dm-title').value = lead.decision_maker_title || '';
  document.getElementById('dm-source').value = lead.decision_maker_source_url || '';
  document.getElementById('dm-verified').value = lead.decision_maker_verified_at ? String(lead.decision_maker_verified_at).slice(0, 10) : '';
  document.getElementById('contact-verified').value = lead.contact_verified_at ? String(lead.contact_verified_at).slice(0, 10) : '';
}

function renderStage(lead) {
  const select = document.getElementById('stage-select');
  select.innerHTML = STAGES.map((s) => `<option value="${escapeHtml(s)}" ${s === lead.stage ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('');
  const hint = document.getElementById('stage-hint');
  hint.textContent = lead.do_not_contact
    ? 'This lead is marked Do Not Contact. Outreach and new follow-ups are blocked until this is removed via Edit lead.'
    : 'Stage changes are saved to the database and recorded in the activity timeline.';
}

function renderProposal(lead) {
  document.getElementById('proposal-amount').value = lead.proposal_amount ?? '';
  document.getElementById('proposal-notes').value = lead.proposal_notes || '';
}

function renderActivities(detail) {
  const activities = detail.activities || [];
  if (activities.length === 0) {
    els.activityList.innerHTML = emptyState({
      iconName: 'note',
      title: 'No activity yet',
      message: 'Log a call, WhatsApp message, email or note to start building the contact history.',
    });
    return;
  }
  els.activityList.innerHTML = `<div class="timeline">${activities.map((a) => `
    <div class="timeline-item">
      <div class="li-dot ${a.activity_type === 'outreach_draft' ? 'teal' : a.activity_type === 'stage_change' ? 'warn' : ''}">${icon(activityIconName(a.activity_type))}</div>
      <div class="timeline-content">
        <div class="timeline-desc">${escapeHtml(activitySummary(a))}</div>
        <div class="timeline-meta">
          <span class="badge badge-outline" style="text-transform:capitalize">${escapeHtml(activityLabel(a.activity_type))}</span>
          ${a.channel ? ` · ${escapeHtml(a.channel)}` : ''} · ${escapeHtml(formatDateTime(a.created_at))}
        </div>
      </div>
    </div>`).join('')}</div>`;
}

function renderFollowups(detail) {
  const { lead, follow_ups: tasks } = detail;
  const sorted = [...(tasks || [])].sort((a, b) => new Date(a.due_at) - new Date(b.due_at));
  if (sorted.length === 0) {
    els.followupsList.innerHTML = '<p class="small muted">No follow-ups scheduled for this lead yet.</p>';
  } else {
    els.followupsList.innerHTML = sorted.map((t) => {
      const statusBadge = t.status === 'completed'
        ? '<span class="badge badge-success">Completed</span>'
        : t.status === 'cancelled' ? '<span class="badge badge-outline">Cancelled</span>'
          : `<span class="badge ${new Date(t.due_at) < new Date() ? 'badge-danger' : 'badge-info'}">${new Date(t.due_at) < new Date() ? 'Overdue' : 'Pending'}</span>`;
      return `<div class="followup-item">
        <div class="followup-main">
          <div class="followup-title">${escapeHtml(t.title)} ${statusBadge}</div>
          <div class="followup-meta">Due ${escapeHtml(formatDateTime(t.due_at))}${t.completed_at ? ` · Completed ${escapeHtml(formatDateTime(t.completed_at))}` : ''}</div>
          ${t.notes ? `<div class="followup-meta" style="white-space:pre-wrap">${escapeHtml(t.notes)}</div>` : ''}
          ${t.status === 'pending' ? `
            <div class="followup-actions mt-1">
              <input class="input" type="datetime-local" data-reschedule-input="${escapeHtml(t.id)}" value="${escapeHtml(toDateTimeLocal(t.due_at))}" aria-label="New due date">
              <button type="button" class="btn btn-secondary btn-sm" data-fu-action="reschedule" data-fu-id="${escapeHtml(t.id)}">Reschedule</button>
              <button type="button" class="btn btn-primary btn-sm" data-fu-action="complete" data-fu-id="${escapeHtml(t.id)}">${icon('check')} Complete</button>
            </div>` : ''}
        </div>
      </div>`;
    }).join('');
    els.followupsList.querySelectorAll('[data-fu-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleFollowupAction(btn.dataset.fuAction, btn.dataset.fuId));
    });
  }

  const form = document.getElementById('lead-followup-form');
  const blocked = Boolean(lead.do_not_contact);
  form.querySelectorAll('input, textarea, button').forEach((el) => { el.disabled = blocked; });
  els.followupError.innerHTML = blocked
    ? `<div class="notice notice-danger">${icon('alert')}<span>This lead is marked Do Not Contact, so new follow-ups cannot be scheduled.</span></div>`
    : '';
}

function renderOutreach(detail) {
  const lead = detail.lead;
  const draft = state.draft;
  const generateBtn = document.getElementById('generate-draft-btn');

  if (lead.do_not_contact) {
    els.outreachNotice.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span><strong>Outreach blocked.</strong> This lead is marked Do Not Contact. Drafts cannot be generated for it.</span></div>`;
    generateBtn.disabled = true;
  } else {
    els.outreachNotice.innerHTML = `<div class="notice notice-info">${icon('info')}<span>Use only verified details. All drafts are editable, and the backend never sends messages automatically.</span></div>`;
    generateBtn.disabled = false;
  }

  if (!draft || !draft.drafts) {
    els.draftProviderBadge.textContent = 'No draft yet';
    els.draftProviderBadge.className = 'badge badge-outline';
    els.draftArea.innerHTML = '';
    return;
  }

  els.draftProviderBadge.textContent = draft.provider === 'ai' ? 'AI generated' : 'Template fallback';
  els.draftProviderBadge.className = `badge ${draft.provider === 'ai' ? 'badge-teal' : 'badge-warning'}`;

  const fallbackNote = draft.fallback_reason
    ? `<div class="notice notice-warning">${icon('info')}<span>${escapeHtml(draft.fallback_reason)}</span></div>`
    : '';
  const portfolioNote = draft.portfolio
    ? `<div class="notice notice-info">${icon('star')}<span><strong>Portfolio example used:</strong> <a href="${escapeHtml(draft.portfolio.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(draft.portfolio.name)}</a> — described as a demonstration/concept project.</span></div>`
    : '';
  const tabs = DRAFT_TABS.filter(([key]) => typeof draft.drafts[key] === 'string');
  if (!tabs.some(([key]) => key === state.activeDraftTab)) state.activeDraftTab = tabs[0]?.[0] || 'whatsapp_initial';

  els.draftArea.innerHTML = `
    ${fallbackNote}${portfolioNote}
    <div class="draft-tabs" role="tablist">
      ${tabs.map(([key, label]) => `<button type="button" class="draft-tab ${key === state.activeDraftTab ? 'active' : ''}" data-draft-tab="${key}">${escapeHtml(label)}</button>`).join('')}
    </div>
    ${tabs.map(([key, label]) => `
      <div class="draft-panel ${key === state.activeDraftTab ? 'active' : ''}" data-draft-panel="${key}">
        <label class="form-label" for="draft-${key}">${escapeHtml(label)} <span class="muted" style="font-weight:400">(editable)</span></label>
        <textarea class="textarea draft-textarea" id="draft-${key}" data-draft-key="${key}" maxlength="6000">${escapeHtml(draft.drafts[key])}</textarea>
        <div class="draft-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-copy-key="${key}">${icon('copy')} Copy</button>
          ${key.startsWith('whatsapp') ? `<button type="button" class="btn btn-primary btn-sm" data-wa-key="${key}">${icon('phone')} Open WhatsApp with this message</button>` : ''}
          ${key === 'email_professional' ? `<button type="button" class="btn btn-primary btn-sm" data-mail-key="${key}">${icon('mail')} Open email draft</button>` : ''}
        </div>
      </div>`).join('')}
    <p class="small muted mt-2 mb-0">Drafts are not sent by Rayaatta Leads. WhatsApp and email buttons only open your own app with the text prefilled for you to review.</p>`;

  els.draftArea.querySelectorAll('[data-draft-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeDraftTab = btn.dataset.draftTab;
      els.draftArea.querySelectorAll('[data-draft-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      els.draftArea.querySelectorAll('[data-draft-panel]').forEach((p) => p.classList.toggle('active', p.dataset.draftPanel === state.activeDraftTab));
    });
  });
  els.draftArea.querySelectorAll('[data-copy-key]').forEach((btn) => {
    btn.addEventListener('click', () => copyDraft(btn.dataset.copyKey, btn));
  });
  els.draftArea.querySelectorAll('[data-wa-key]').forEach((btn) => {
    btn.addEventListener('click', () => openWhatsApp(btn.dataset.waKey));
  });
  els.draftArea.querySelectorAll('[data-mail-key]').forEach((btn) => {
    btn.addEventListener('click', () => openEmail(btn.dataset.mailKey));
  });
}

function renderAll() {
  const detail = state.detail;
  if (!detail) return;
  renderHeader(detail.lead);
  renderInfo(detail);
  renderAssessment(detail.lead);
  renderWebsiteAudit(detail.lead);
  renderScore(detail.lead);
  renderIntent(detail.lead);
  renderSalesIntelligence(detail.lead);
  renderDecisionMaker(detail.lead);
  renderStage(detail.lead);
  renderProposal(detail.lead);
  renderActivities(detail);
  renderFollowups(detail);
  renderOutreach(detail);
  els.content.classList.remove('hidden');
  els.loading.classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Draft actions (user-initiated only)
// ---------------------------------------------------------------------------
function draftValue(key) {
  return document.getElementById(`draft-${key}`)?.value || state.draft?.drafts?.[key] || '';
}

async function copyDraft(key, btn) {
  const text = draftValue(key);
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.getElementById(`draft-${key}`);
      ta.select();
      document.execCommand('copy');
    }
    toast('Copied to clipboard.', 'success');
  } catch {
    const ta = document.getElementById(`draft-${key}`);
    ta?.select();
    toast('Could not copy automatically — text selected, press Ctrl/Cmd+C.', 'warning');
  }
  if (btn) btn.blur();
}

function openWhatsApp(key) {
  const lead = state.detail?.lead;
  const text = draftValue(key);
  const digits = String(lead?.phone || '').replace(/\D/g, '');
  const url = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function openEmail(key) {
  const lead = state.detail?.lead;
  const text = draftValue(key);
  const lines = text.split('\n');
  let subject = `Website ideas for ${lead?.business_name || 'your business'}`;
  let body = text;
  if (/^subject:\s*/i.test(lines[0] || '')) {
    subject = lines[0].replace(/^subject:\s*/i, '').trim();
    body = lines.slice(1).join('\n').trim();
  }
  const href = `mailto:${encodeURIComponent(lead?.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  window.location.href = href;
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------
async function loadDetail({ silent = false } = {}) {
  if (!leadId) {
    els.loading.classList.add('hidden');
    els.error.innerHTML = errorState('No lead id was provided in the URL.');
    return;
  }
  if (!silent) {
    els.error.innerHTML = '';
    els.loading.classList.remove('hidden');
  }
  try {
    const res = await api.get(`/leads/${encodeURIComponent(leadId)}`);
    state.detail = res.data;
    const latestDraft = latestDraftFromActivities(res.data.activities);
    if (latestDraft) state.draft = latestDraft;
    renderAll();
  } catch (err) {
    els.loading.classList.add('hidden');
    els.error.innerHTML = errorState(err.message || 'Could not load lead.', 'retry-lead');
    document.getElementById('retry-lead')?.addEventListener('click', () => loadDetail());
    els.content.classList.add('hidden');
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
async function handleFollowupAction(action, id) {
  try {
    if (action === 'complete') {
      await api.patch(`/follow-ups/${id}`, { status: 'completed' });
      toast('Follow-up marked complete.', 'success');
    } else if (action === 'reschedule') {
      const input = document.querySelector(`[data-reschedule-input="${id}"]`);
      if (!input || !input.value) { toast('Choose a new due date and time first.', 'warning'); return; }
      await api.patch(`/follow-ups/${id}`, { due_at: new Date(input.value).toISOString(), status: 'pending' });
      toast('Follow-up rescheduled.', 'success');
    }
    await loadDetail({ silent: true });
  } catch (err) {
    toast(err.message || 'Could not update follow-up.', 'error');
  }
}

function openEditModal() {
  const lead = state.detail.lead;
  const field = (id, label, value, type = 'text', extra = '') => `
    <div class="form-group">
      <label for="e-${id}">${escapeHtml(label)}</label>
      <input class="input" id="e-${id}" type="${type}" value="${escapeHtml(value ?? '')}" ${extra}>
      <div class="form-error hidden" id="err-e-${id}"></div>
    </div>`;

  const modal = openModal({
    title: 'Edit lead',
    large: true,
    bodyHtml: `
      <div id="edit-error"></div>
      <form id="edit-lead-form" novalidate>
        <div class="form-row">
          ${field('business_name', 'Business name *', lead.business_name)}
          ${field('category', 'Category *', lead.category)}
        </div>
        <div class="form-row">
          ${field('area', 'Location / area *', lead.area)}
          ${field('address', 'Address', lead.address)}
        </div>
        <div class="form-row">
          ${field('phone', 'Phone', lead.phone, 'tel')}
          ${field('email', 'Email', lead.email, 'email')}
        </div>
        <div class="form-row">
          ${field('website_url', 'Website URL', lead.website_url, 'url')}
          ${field('social_url', 'Social media URL', lead.social_url, 'url')}
        </div>
        <div class="form-row">
          ${field('source_url', 'Source URL', lead.source_url, 'url')}
          <div class="form-group">
            <label for="e-website_status">Website status</label>
            <select class="select" id="e-website_status">
              ${['not_verified', 'no_website', 'exists', 'needs_improvement', 'unavailable'].map((s) => `<option value="${s}" ${lead.website_status === s ? 'selected' : ''}>${escapeHtml(websiteStatusLabel(s))}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="e-notes">Research notes</label>
          <textarea class="textarea" id="e-notes" maxlength="5000">${escapeHtml(lead.notes || '')}</textarea>
        </div>
        <label class="check-item" style="max-width:340px">
          <input type="checkbox" id="e-do_not_contact" ${lead.do_not_contact ? 'checked' : ''}>
          <span>Do Not Contact — block outreach and new follow-ups</span>
        </label>
      </form>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="edit-cancel-btn">Cancel</button>
      <button type="button" class="btn btn-primary" id="edit-save-btn">Save changes</button>`,
  });

  const saveBtn = modal.overlay.querySelector('#edit-save-btn');
  modal.overlay.querySelector('#edit-cancel-btn').addEventListener('click', modal.close);

  saveBtn.addEventListener('click', async () => {
    const val = (id) => modal.overlay.querySelector(`#e-${id}`)?.value.trim() || '';
    const payload = {
      business_name: val('business_name'),
      category: val('category'),
      area: val('area'),
      address: val('address'),
      phone: val('phone'),
      email: val('email'),
      website_url: val('website_url'),
      social_url: val('social_url'),
      source_url: val('source_url'),
      website_status: val('website_status') || 'not_verified',
      notes: val('notes'),
      do_not_contact: modal.overlay.querySelector('#e-do_not_contact').checked,
    };
    modal.overlay.querySelectorAll('.form-error').forEach((el) => { el.textContent = ''; el.classList.add('hidden'); });
    modal.overlay.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));
    const errBox = modal.overlay.querySelector('#edit-error');
    errBox.innerHTML = '';

    setButtonLoading(saveBtn, true, 'Saving…');
    try {
      await api.patch(`/leads/${encodeURIComponent(leadId)}`, payload);
      modal.close();
      toast('Lead updated.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      if (err.details?.fields) {
        for (const [f, msg] of Object.entries(err.details.fields)) {
          const errEl = modal.overlay.querySelector(`#err-e-${f}`);
          if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
          const input = modal.overlay.querySelector(`#e-${f}`);
          if (input) input.classList.add('invalid');
        }
      }
      errBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save changes.')}</span></div>`;
    } finally {
      setButtonLoading(saveBtn, false);
    }
  });
}

function bindStaticEvents() {
  document.getElementById('edit-lead-btn').addEventListener('click', openEditModal);

  document.getElementById('archive-lead-btn').addEventListener('click', async () => {
    const lead = state.detail.lead;
    if (lead.archived_at) {
      const ok = await confirmAction({ title: 'Restore lead', message: `Restore "${lead.business_name}" to your active leads?`, confirmLabel: 'Restore' });
      if (!ok) return;
      try {
        await api.post(`/leads/${encodeURIComponent(leadId)}/restore`);
        toast('Lead restored.', 'success');
        await loadDetail({ silent: true });
      } catch (err) { toast(err.message, 'error'); }
    } else {
      const ok = await confirmAction({
        title: 'Archive lead',
        message: `Archive "${lead.business_name}"? It stays in the database with all history, but is hidden from active lists.`,
        confirmLabel: 'Archive lead',
      });
      if (!ok) return;
      try {
        await api.post(`/leads/${encodeURIComponent(leadId)}/archive`);
        toast('Lead archived.', 'success');
        await loadDetail({ silent: true });
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  document.getElementById('suppress-lead-btn').addEventListener('click', async () => {
    const lead = state.detail.lead;
    const ok = await confirmAction({
      title: 'Mark Do Not Contact',
      message: `Mark "${lead.business_name}" as Do Not Contact? Outreach drafts and new follow-ups will be blocked and the stage will be set to Do Not Contact.`,
      confirmLabel: 'Mark Do Not Contact',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/leads/${encodeURIComponent(leadId)}/suppress`, {});
      toast('Lead marked Do Not Contact.', 'success');
      await loadDetail({ silent: true });
    } catch (err) { toast(err.message, 'error'); }
  });

  document.getElementById('recalc-score-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true);
    try {
      const res = await api.post(`/leads/${encodeURIComponent(leadId)}/score`, {});
      toast(`Score recalculated: ${res.data.score.total}/100 (${res.data.score.classification}).`, 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      toast(err.message || 'Could not recalculate score.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('run-website-audit-btn').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setButtonLoading(btn, true, 'Inspecting…');
    const output = document.getElementById('website-audit-result');
    output.innerHTML = '<div class="loading-block" role="status"><div class="spinner"></div><div class="mt-1">Checking the public homepage…</div></div>';
    try {
      const response = await api.post(`/leads/${encodeURIComponent(leadId)}/website-audit`, {});
      toast(`Homepage audit complete: ${response.data.audit.technical_score}/100 technical checks.`, 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      output.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not inspect the homepage.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('assessment-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('assessment-save-btn');
    const status = document.getElementById('a-website_status').value;
    const dateVal = document.getElementById('a-verified_at').value;
    const assessment = {};
    document.querySelectorAll('#a-checkboxes input[data-key]').forEach((cb) => { assessment[cb.dataset.key] = cb.checked; });
    const payload = {
      website_status: status,
      verified_at: dateVal ? new Date(`${dateVal}T12:00:00`).toISOString() : null,
      website_assessment: assessment,
      assessment_notes: document.getElementById('a-assessment_notes').value.trim(),
    };
    els.assessmentError.innerHTML = '';
    setButtonLoading(btn, true, 'Saving…');
    try {
      const res = await api.patch(`/leads/${encodeURIComponent(leadId)}`, payload);
      toast(`Assessment saved. Opportunity score: ${res.data.opportunity_score}/100.`, 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      els.assessmentError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save assessment.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('recalc-intelligence-btn').addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setButtonLoading(btn, true, 'Refreshing…');
    try {
      await api.post(`/leads/${encodeURIComponent(leadId)}/intelligence/recalculate`, {});
      toast('Sales intelligence refreshed from recorded evidence.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      toast(err.message || 'Could not refresh sales intelligence.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('decision-maker-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const btn = document.getElementById('decision-maker-save-btn');
    const personDate = document.getElementById('dm-verified').value;
    const contactDate = document.getElementById('contact-verified').value;
    const payload = {
      decision_maker_name: document.getElementById('dm-name').value.trim(),
      decision_maker_title: document.getElementById('dm-title').value.trim(),
      decision_maker_source_url: document.getElementById('dm-source').value.trim(),
      decision_maker_verified_at: personDate ? new Date(`${personDate}T12:00:00`).toISOString() : null,
      contact_verified_at: contactDate ? new Date(`${contactDate}T12:00:00`).toISOString() : null,
    };
    const errorEl = document.getElementById('decision-maker-error');
    errorEl.innerHTML = '';
    setButtonLoading(btn, true, 'Saving…');
    try {
      await api.patch(`/leads/${encodeURIComponent(leadId)}`, payload);
      toast('Decision-maker research saved.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      errorEl.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save contact research.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('outcome-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const btn = document.getElementById('outcome-save-btn');
    const errorEl = document.getElementById('outcome-error');
    errorEl.innerHTML = '';
    setButtonLoading(btn, true, 'Saving…');
    try {
      const result = await api.post(`/leads/${encodeURIComponent(leadId)}/feedback`, {
        outcome: document.getElementById('outcome-value').value,
        channel: document.getElementById('outcome-channel').value,
        reason: document.getElementById('outcome-reason').value.trim(),
        notes: document.getElementById('outcome-notes').value.trim(),
      });
      document.getElementById('outcome-reason').value = '';
      document.getElementById('outcome-notes').value = '';
      toast(`Outcome recorded: ${result.data.label}.`, 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      errorEl.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save the outcome.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('stage-save-btn').addEventListener('click', async () => {
    const lead = state.detail.lead;
    const stage = document.getElementById('stage-select').value;
    if (stage === lead.stage) { toast('Stage is already set to that value.', 'info'); return; }
    if (lead.do_not_contact && stage !== 'Do Not Contact') {
      const ok = await confirmAction({
        title: 'Remove Do Not Contact?',
        message: 'Moving this lead out of "Do Not Contact" will also clear its Do Not Contact flag. Continue?',
        confirmLabel: 'Continue',
      });
      if (!ok) return;
    }
    const payload = { stage, do_not_contact: stage === 'Do Not Contact' };
    try {
      await api.patch(`/leads/${encodeURIComponent(leadId)}`, payload);
      toast(`Stage updated to "${stage}".`, 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      toast(err.message || 'Could not update stage.', 'error');
    }
  });

  document.getElementById('proposal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('proposal-save-btn');
    const amountRaw = document.getElementById('proposal-amount').value.trim();
    const amount = amountRaw === '' ? null : Number(amountRaw);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      toast('Enter a valid non-negative proposal amount.', 'warning');
      return;
    }
    setButtonLoading(btn, true, 'Saving…');
    try {
      await api.patch(`/leads/${encodeURIComponent(leadId)}`, {
        proposal_amount: amount,
        proposal_notes: document.getElementById('proposal-notes').value.trim(),
      });
      toast('Proposal info saved.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      toast(err.message || 'Could not save proposal info.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('activity-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('activity-save-btn');
    const type = document.getElementById('act-type').value;
    const description = document.getElementById('act-description').value.trim();
    els.activityError.innerHTML = '';
    if (!description) {
      els.activityError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Description is required.</span></div>`;
      return;
    }
    setButtonLoading(btn, true, 'Saving…');
    try {
      await api.post(`/leads/${encodeURIComponent(leadId)}/activities`, {
        activity_type: type,
        channel: type,
        description,
      });
      document.getElementById('act-description').value = '';
      toast('Activity logged.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      els.activityError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not log activity.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('lead-followup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('lead-followup-save-btn');
    const title = document.getElementById('fu-title').value.trim();
    const due = document.getElementById('fu-due').value;
    const notes = document.getElementById('fu-notes').value.trim();
    els.followupError.innerHTML = '';
    if (!title || !due) {
      els.followupError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Title and due date/time are required.</span></div>`;
      return;
    }
    setButtonLoading(btn, true, 'Scheduling…');
    try {
      await api.post('/follow-ups', {
        lead_id: leadId,
        title,
        due_at: new Date(due).toISOString(),
        notes,
      });
      document.getElementById('fu-title').value = '';
      document.getElementById('fu-due').value = '';
      document.getElementById('fu-notes').value = '';
      toast('Follow-up scheduled.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      els.followupError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not schedule follow-up.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('generate-draft-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const lead = state.detail?.lead;
    if (!lead) return;
    if (lead.do_not_contact) {
      toast('Outreach is blocked for Do Not Contact leads.', 'warning');
      return;
    }
    els.draftError.innerHTML = '';
    setButtonLoading(btn, true, 'Generating…');
    try {
      const res = await api.post(`/leads/${encodeURIComponent(leadId)}/outreach-draft`, {});
      state.draft = res.data;
      state.activeDraftTab = 'whatsapp_initial';
      toast(res.data.provider === 'ai' ? 'AI drafts generated.' : 'Template drafts generated.', 'success');
      await loadDetail({ silent: true });
    } catch (err) {
      els.draftError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not generate drafts.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

async function init() {
  try {
    await initShell({ title: 'Lead Profile', subtitle: 'Research, scoring and outreach', active: 'leads' });
  } catch (err) {
    els.loading.classList.add('hidden');
    els.error.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  bindStaticEvents();
  await loadDetail();
}

init();
