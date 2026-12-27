import { api } from './api.js';
import {
  NOT_A_FIT_REASONS,
  notAFitReasonLabel,
  contactHintsList,
  normalizeSettings,
  signalsApi,
  sourceTypeLabel,
  SIGNAL_STRENGTH_LABELS,
  WEBSITE_GAP_STATUS_LABELS,
  LEAD_GRADE_LABELS,
} from './signals-api.js';
import {
  intentBadge,
  whyMatchedHtml,
} from './intent.js';
import {
  lastRunSummaryHtml,
  runsHistoryHtml,
  runStatusBadge,
  triggerRunNow,
} from './agent-ui.js';
import {
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  icon,
  initShell,
  setButtonLoading,
  toast,
} from './ui.js';
import { openQuickCapture } from './quick-capture.js';

const state = {
  status: 'new',
  source_type: '',
  strength: '',
  signals: [],
  counts: null,
  runs: [],
  settings: null,
  loading: false,
  busyIds: new Set(),
  dismissOpenId: null,
};

const els = {
  list: document.getElementById('signals-list'),
  error: document.getElementById('signals-error'),
  counts: document.getElementById('signals-counts'),
  statusFilter: document.getElementById('signals-status-filter'),
  sourceFilter: document.getElementById('signals-source-filter'),
  strengthFilter: document.getElementById('signals-strength-filter'),
  refreshBtn: document.getElementById('signals-refresh-btn'),
  runNowBtn: document.getElementById('signals-run-now-btn'),
  captureBtn: document.getElementById('signals-capture-btn'),
  agentSummary: document.getElementById('agent-summary'),
  agentBadge: document.getElementById('agent-status-badge'),
};

function contactHintsHtml(hints) {
  const list = contactHintsList(hints);
  const rows = [];
  if (list.emails.length) rows.push(['mail', 'Email', list.emails.map((e) => `<a href="mailto:${escapeHtml(e)}">${escapeHtml(e)}</a>`).join(', ')]);
  if (list.phones.length) rows.push(['phone', 'Phone', list.phones.map((p) => `<a href="tel:${escapeHtml(String(p).replace(/[^+0-9]/g, ''))}">${escapeHtml(p)}</a>`).join(', ')]);
  if (list.whatsapp.length) rows.push(['phone', 'WhatsApp', list.whatsapp.map((w) => `<a href="${escapeHtml(w)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w)}</a>`).join(', ')]);
  if (list.websites.length) rows.push(['globe', 'Website', list.websites.map((w) => `<a href="${escapeHtml(w)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w)}</a>`).join(', ')]);
  if (rows.length === 0) return '<span class="small muted">No contact hints extracted.</span>';
  return `<div class="signal-hints">${rows.map(([ic, label, value]) => `<span class="signal-hint">${icon(ic)} <strong>${label}:</strong> ${value}</span>`).join('')}</div>`;
}

function websiteResearchHtml(signal) {
  const lookup = signal.website_lookup && typeof signal.website_lookup === 'object'
    ? signal.website_lookup : null;
  const audit = signal.website_audit && typeof signal.website_audit === 'object'
    ? signal.website_audit : null;
  const hooks = audit?.rayaatta_sales_hooks;
  const items = Array.isArray(hooks?.items) ? hooks.items.slice(0, 5) : [];
  const parts = [];

  if (lookup?.status === 'candidate_found' && lookup.website_url) {
    parts.push(`<div class="small"><span class="badge badge-warning">Possible website found — verify</span> <a href="${escapeHtml(lookup.website_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lookup.website_url)}</a><div class="muted mt-1">Search match (${escapeHtml(lookup.engine || 'public search')}, ${escapeHtml(lookup.confidence_score ?? '—')}/100). This is an inferred match, not confirmed ownership.</div></div>`);
  } else if (lookup?.status === 'no_match') {
    parts.push('<div class="small muted">No sufficiently relevant official website was found in the quick search. This does not prove the business has no website.</div>');
  }

  if (items.length) {
    const bonus = Number(hooks?.bonus_score) || 0;
    parts.push(`<div class="small"><strong>Website improvement signals${bonus ? ` · ${bonus} raw points` : ''}</strong><ul class="mt-1 mb-0">${items.map((item) => `<li><strong>${escapeHtml(item.label || item.key || 'Finding')}:</strong> ${escapeHtml(item.observation || item.recommendation || 'Review this item manually.')}</li>`).join('')}</ul><div class="muted mt-1">Static HTML checks only. Confirm each finding on the live site before mentioning it in outreach.</div></div>`);
  }

  if (!parts.length) return '';
  return `<div class="signal-research mt-2">${parts.join('<div class="divider my-1"></div>')}</div>`;
}

function scoreExplanationHtml(signal) {
  const reasons = Array.isArray(signal.score_reasons) ? signal.score_reasons : [];
  if (!reasons.length) return '';
  const total = Number(signal.lead_score);
  const scoreLabel = Number.isFinite(total) ? ` · ${total}/100` : '';
  return `<details class="signal-score-breakdown mt-2">
    <summary>${icon('sliders-horizontal')} Why this score${escapeHtml(scoreLabel)}</summary>
    <div class="signal-score-breakdown-list">${reasons.map((reason) => {
      const points = Number(reason.points) || 0;
      const pointsText = points > 0 ? `+${points}` : points < 0 ? `−${Math.abs(points)}` : 'No change';
      const pointsClass = points < 0 || points === 0 ? 'pts zero' : 'pts';
      return `<div class="score-reason"><div><div>${escapeHtml(reason.label || reason.code || 'Scoring factor')}</div><div class="small muted">${escapeHtml(reason.evidence || 'Recorded scoring factor.')}</div></div><span class="${pointsClass}">${escapeHtml(pointsText)}</span></div>`;
    }).join('')}</div>
  </details>`;
}

function statusBadge(signal) {
  if (signal.status === 'saved') return '<span class="badge badge-success">Added to CRM</span>';
  if (signal.status === 'dismissed') return `<span class="badge badge-outline">${icon('x')} Not a fit${signal.dismiss_reason ? `: ${escapeHtml(notAFitReasonLabel(signal.dismiss_reason))}` : ''}</span>`;
  return '<span class="badge badge-info">New</span>';
}

function strengthBadge(signal) {
  const s = signal.signal_strength;
  if (!s) return '';
  const cls = s === 'high_intent' ? 'intent-high' : s === 'directory_gap' ? 'intent-directory' : s === 'business_prospect' ? 'intent-prospect' : 'intent-medium';
  return `<span class="badge intent-badge ${cls}">${escapeHtml(SIGNAL_STRENGTH_LABELS[s] || s)}</span>`;
}

function signalCardHtml(signal) {
  const id = signal.id;
  const busy = state.busyIds.has(id);
  const isNew = signal.status === 'new';
  const title = signal.title || signal.business_name || signal.source_name || 'Untitled signal';
  const websiteUrl = signal.website_url;
  const sourceUrl = signal.source_url;
  const dismissOpen = state.dismissOpenId === id;
  return `
    <article class="signal-card ${signal.status === 'dismissed' ? 'is-dismissed' : ''}" data-signal-id="${escapeHtml(id)}">
      <div class="signal-card-head">
        <div class="signal-title-wrap">
          <h3>${escapeHtml(title)}</h3>
          <div class="signal-badges">
            ${statusBadge(signal)}
            ${strengthBadge(signal)}
            ${intentBadge(signal)}
            ${signal.lead_grade ? `<span class="badge badge-outline" title="Qualification score ${escapeHtml(signal.lead_score ?? '')}/100">${escapeHtml(LEAD_GRADE_LABELS[signal.lead_grade] || `Grade ${signal.lead_grade}`)}${signal.lead_score !== null && signal.lead_score !== undefined ? ` · ${escapeHtml(signal.lead_score)}` : ''}</span>` : ''}
            ${signal.website_status ? `<span class="badge badge-outline">${escapeHtml(WEBSITE_GAP_STATUS_LABELS[signal.website_status] || signal.website_status)}</span>` : ''}
            ${signal.area || signal.category ? `<span class="badge badge-outline">${escapeHtml([signal.category, signal.area].filter(Boolean).join(' · '))}</span>` : ''}
            <span class="badge badge-outline source-badge">${icon('globe')} ${escapeHtml(sourceTypeLabel(signal.source_type))}${signal.source_name ? ` · ${escapeHtml(signal.source_name)}` : ''}</span>
            ${signal.signal_date ? `<span class="small muted">${icon('clock')} ${escapeHtml(formatDate(signal.signal_date))}</span>` : ''}
          </div>
        </div>
      </div>
      ${signal.snippet ? `<blockquote class="signal-snippet">${escapeHtml(signal.snippet)}</blockquote>` : ''}
      <div class="signal-meta">
        ${contactHintsHtml(signal.contact_hints)}
        <div class="signal-links">
          ${websiteUrl
            ? `<a class="small" href="${escapeHtml(websiteUrl)}" target="_blank" rel="noopener noreferrer">${icon('globe')} ${escapeHtml(websiteUrl)}</a>`
            : '<span class="badge badge-warning">No website listed</span>'}
          ${sourceUrl ? `<a class="small" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${icon('external')} Source page</a>` : ''}
        </div>
      </div>
      ${websiteResearchHtml(signal)}
      ${scoreExplanationHtml(signal)}
      ${whyMatchedHtml(signal)}
      ${signal.not_a_fit_reason || signal.dismiss_reason ? `<div class="not-fit-reason"><span class="badge badge-outline">${icon('x')} Not a fit: ${escapeHtml(notAFitReasonLabel(signal.not_a_fit_reason || signal.dismiss_reason))}</span></div>` : ''}
      ${isNew ? `
        <div class="signal-actions">
          <button type="button" class="btn btn-primary btn-sm" data-signal-add="${escapeHtml(id)}" ${busy ? 'disabled' : ''}>${icon('check')} Verify &amp; Add to CRM</button>
          <button type="button" class="btn btn-secondary btn-sm" data-signal-draft="${escapeHtml(id)}" ${busy ? 'disabled' : ''}>${icon('sparkles')} Draft Outreach</button>
          <button type="button" class="btn btn-ghost btn-sm" data-signal-dismiss-toggle="${escapeHtml(id)}" ${busy ? 'disabled' : ''}>${icon('x')} Not a Fit</button>
        </div>
        <div class="dismiss-reasons ${dismissOpen ? '' : 'hidden'}" data-dismiss-box="${escapeHtml(id)}">
          <div class="small muted mb-1">Why is this not a fit?</div>
          <div class="dismiss-reason-grid">
            ${NOT_A_FIT_REASONS.map((reason) => `<button type="button" class="btn btn-secondary btn-sm" data-signal-dismiss="${escapeHtml(id)}" data-reason="${escapeHtml(reason.id)}" data-reason-label="${escapeHtml(reason.label)}">${escapeHtml(reason.label)}</button>`).join('')}
          </div>
        </div>` : ''}
      ${signal.status === 'saved' && signal.lead_id ? `
        <div class="signal-actions">
          <a class="btn btn-secondary btn-sm" href="/lead-details.html?id=${encodeURIComponent(signal.lead_id)}">${icon('users')} Open lead</a>
          <button type="button" class="btn btn-ghost btn-sm" data-signal-draft="${escapeHtml(id)}" ${busy ? 'disabled' : ''}>${icon('sparkles')} Draft Outreach</button>
        </div>` : ''}
      ${signal.lead_id && signal.status !== 'saved' ? `<div class="small muted mt-1">Linked lead: <a href="/lead-details.html?id=${encodeURIComponent(signal.lead_id)}">open lead</a></div>` : ''}
    </article>`;
}

function renderCounts() {
  const c = state.counts;
  if (!c || typeof c !== 'object') { els.counts.innerHTML = ''; return; }
  const items = [
    ['new', 'New', c.new ?? c.unreviewed],
    ['saved', 'Added to CRM', c.saved],
    ['dismissed', 'Not a fit', c.dismissed],
  ].filter(([, , v]) => v !== undefined && v !== null);
  els.counts.innerHTML = items.map(([key, label, value]) => `
    <button type="button" class="quick-filter-chip ${state.status === key ? 'active' : ''}" data-count-status="${key}">
      ${escapeHtml(label)} <strong>${escapeHtml(value)}</strong>
    </button>`).join('');
  els.counts.querySelectorAll('[data-count-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.status = btn.dataset.countStatus;
      els.statusFilter.value = state.status;
      loadSignals();
    });
  });
}

function renderSignals() {
  if (state.loading && state.signals.length === 0) {
    els.list.innerHTML = '<div class="loading-block"><div class="spinner"></div><div class="mt-1">Loading signals…</div></div>';
    return;
  }
  if (state.signals.length === 0) {
    els.list.innerHTML = emptyState({
      iconName: 'inbox',
      title: state.status === 'new' ? 'No new signals to review' : 'No signals match these filters',
      message: state.status === 'new'
        ? 'Run the agent now, Quick-Capture a URL or post, or import directory URLs from Discover to fill your inbox.'
        : 'Try changing the status, source or strength filters above.',
      actionHtml: state.status === 'new'
        ? `<div class="flex gap-1 flex-wrap" style="justify-content:center">
            <button type="button" class="btn btn-primary" id="empty-run-now">Run Agent Now</button>
            <button type="button" class="btn btn-secondary" id="empty-quick-capture">Quick-Capture</button>
            <a class="btn btn-secondary" href="/discover.html#directory-import">Import directory URLs</a>
          </div>` : '',
    });
    document.getElementById('empty-run-now')?.addEventListener('click', () => triggerRunNow(els.runNowBtn, { onComplete: onRunComplete }));
    document.getElementById('empty-quick-capture')?.addEventListener('click', () => openQuickCapture({ onChanged: loadAll }));
    return;
  }
  els.list.innerHTML = `<div class="signals-grid">${state.signals.map(signalCardHtml).join('')}</div>`;
  bindSignalActions();
}

function bindSignalActions() {
  els.list.querySelectorAll('[data-signal-add]').forEach((btn) => {
    btn.addEventListener('click', () => addToCrm(btn.dataset.signalAdd, btn));
  });
  els.list.querySelectorAll('[data-signal-draft]').forEach((btn) => {
    btn.addEventListener('click', () => draftOutreach(btn.dataset.signalDraft, btn));
  });
  els.list.querySelectorAll('[data-signal-dismiss-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.signalDismissToggle;
      state.dismissOpenId = state.dismissOpenId === id ? null : id;
      renderSignals();
    });
  });
  els.list.querySelectorAll('[data-signal-dismiss]').forEach((btn) => {
    btn.addEventListener('click', () => dismissSignal(btn.dataset.signalDismiss, btn.dataset.reason, btn, btn.dataset.reasonLabel));
  });
}

async function addToCrm(id, btn, confirmDuplicate = false) {
  state.busyIds.add(id);
  setButtonLoading(btn, true, 'Adding…');
  try {
    const result = await signalsApi.addSignalToCrm(id, confirmDuplicate ? { confirm_duplicate: true } : {});
    const lead = result.lead || {};
    toast(`"${lead.business_name || 'Signal'}" added to your CRM.`, 'success');
    state.dismissOpenId = null;
    await loadSignals();
    return lead;
  } catch (err) {
    if (err.code === 'DUPLICATE_WARNING' && !confirmDuplicate) {
      setButtonLoading(btn, false);
      state.busyIds.delete(id);
      if (window.confirm(`${err.message || 'A possible duplicate exists.'}\n\nAdd this signal to the CRM anyway?`)) {
        return addToCrm(id, btn, true);
      }
      return null;
    }
    toast(err.message || 'Could not add signal to CRM.', 'error');
    setButtonLoading(btn, false);
    return null;
  } finally {
    state.busyIds.delete(id);
  }
}

async function draftOutreach(id, btn) {
  const signal = state.signals.find((s) => s.id === id);
  if (!signal) return;
  state.busyIds.add(id);
  setButtonLoading(btn, true, 'Preparing…');
  try {
    let leadId = signal.lead_id;
    if (!leadId) {
      const added = await signalsApi.addSignalToCrm(id, {});
      leadId = (added.lead || {}).id;
      if (!leadId) throw new Error('Signal was added but no lead id was returned.');
    }
    try {
      await api.post(`/leads/${encodeURIComponent(leadId)}/outreach-draft`, {});
    } catch (err) {
      toast(err.message || 'Lead saved, but the draft could not be generated yet.', 'warning');
    }
    toast('Outreach draft ready — opening lead profile.', 'success');
    location.href = `/lead-details.html?id=${encodeURIComponent(leadId)}#outreach-card`;
  } catch (err) {
    toast(err.message || 'Could not draft outreach for this signal.', 'error');
    setButtonLoading(btn, false);
    state.busyIds.delete(id);
  }
}

async function dismissSignal(id, reason, btn, label) {
  state.busyIds.add(id);
  setButtonLoading(btn, true, 'Saving…');
  try {
    await signalsApi.dismissSignal(id, reason);
    toast(`Marked not a fit: ${label || notAFitReasonLabel(reason)}.`, 'success');
    state.dismissOpenId = null;
    await loadSignals();
  } catch (err) {
    toast(err.message || 'Could not dismiss signal.', 'error');
    setButtonLoading(btn, false);
  } finally {
    state.busyIds.delete(id);
  }
}

async function loadSignals() {
  state.loading = true;
  els.error.innerHTML = '';
  els.list.setAttribute('aria-busy', 'true');
  renderSignals();
  try {
    // Fetch all statuses for the current source/strength filters so we can show
    // accurate counts per status and filter client-side.
    const res = await signalsApi.listSignals({
      status: '',
      source_type: state.source_type,
      strength: state.strength,
    });
    const all = res.signals;
    state.counts = {
      new: all.filter((x) => x.status === 'new').length,
      saved: all.filter((x) => x.status === 'saved').length,
      dismissed: all.filter((x) => x.status === 'dismissed').length,
    };
    state.signals = state.status === 'all' ? all : all.filter((x) => x.status === state.status);
    state.loading = false;
    renderCounts();
    renderSignals();
  } catch (err) {
    state.loading = false;
    state.signals = [];
    els.list.innerHTML = '';
    els.error.innerHTML = errorState(err.message || 'Could not load signals.', 'retry-signals');
    document.getElementById('retry-signals')?.addEventListener('click', loadSignals);
  } finally {
    els.list.removeAttribute('aria-busy');
  }
}

async function loadAgent() {
  try {
    const { runs, settings } = await signalsApi.listRuns();
    state.runs = runs;
    state.settings = settings;
    const latest = runs[0] || null;
    if (settings) {
      const s = normalizeSettings(settings);
      els.agentBadge.textContent = s.enabled ? `Daily at ${s.run_time} EAT` : 'Daily run disabled';
      els.agentBadge.className = `badge ${s.enabled ? 'badge-success' : 'badge-outline'}`;
    } else {
      els.agentBadge.textContent = 'Not configured';
      els.agentBadge.className = 'badge badge-outline';
    }
    els.agentSummary.innerHTML = `${lastRunSummaryHtml(latest)}${runsHistoryHtml(runs)}`;
  } catch (err) {
    els.agentBadge.textContent = 'Unavailable';
    els.agentBadge.className = 'badge badge-warning';
    els.agentSummary.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not load agent run history: ${escapeHtml(err.message || 'unknown error')}. You can still review signals below.</span></div>`;
  }
}

async function onRunComplete(run) {
  if (run) await loadAll();
  else await loadAgent();
}

async function loadAll() {
  await Promise.all([loadSignals(), loadAgent()]);
}

async function init() {
  try {
    await initShell({ title: 'Signals Inbox', subtitle: 'Multi-source discovery review', active: 'signals' });
  } catch (err) {
    els.error.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  els.statusFilter.addEventListener('change', () => { state.status = els.statusFilter.value; loadSignals(); });
  els.sourceFilter.addEventListener('change', () => { state.source_type = els.sourceFilter.value; loadSignals(); });
  els.strengthFilter.addEventListener('change', () => { state.strength = els.strengthFilter.value; loadSignals(); });
  els.refreshBtn.addEventListener('click', loadAll);
  els.runNowBtn.addEventListener('click', () => triggerRunNow(els.runNowBtn, { onComplete: onRunComplete }));
  els.captureBtn.addEventListener('click', () => openQuickCapture({ onChanged: loadAll }));
  document.addEventListener('signals:changed', loadAll);
  loadAll();
}

init();
