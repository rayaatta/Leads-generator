// Shared UI for the daily agent runner: Run Agent Now button, last-run summary
// and the settings form (toggle, EAT time, max candidates, sources).
import {
  DEFAULT_SOURCE_OPTIONS,
  normalizeSettings,
  signalsApi,
  sourceOptionLabel,
} from './signals-api.js';
import {
  escapeHtml,
  formatDateTime,
  icon,
  relativeTime,
  setButtonLoading,
  toast,
} from './ui.js';

export function runStatusBadge(status) {
  const map = {
    completed: ['badge-success', 'Completed'],
    partial: ['badge-warning', 'Partial'],
    failed: ['badge-danger', 'Failed'],
    running: ['badge-info', 'Running'],
  };
  const [cls, label] = map[status] || ['badge-outline', status || 'Unknown'];
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function sourceCount(run) {
  const s = run?.sources_checked;
  if (Array.isArray(s)) return s.length;
  if (typeof s === 'number') return s;
  if (s && typeof s === 'object') return Object.keys(s).length;
  return 0;
}

export function lastRunSummaryHtml(run, { compact = false } = {}) {
  if (!run) {
    return `<div class="notice notice-info">${icon('info')}<span>No agent runs yet. Click <strong>Run Agent Now</strong> to search your enabled sources for new signals.</span></div>`;
  }
  const errors = Array.isArray(run.errors) ? run.errors : [];
  return `
    <div class="run-summary">
      <div class="run-summary-head">
        <div class="flex gap-1 items-center flex-wrap">
          ${runStatusBadge(run.status)}
          <span class="badge badge-outline">${icon('play')} ${escapeHtml(run.trigger === 'scheduled' ? 'Scheduled run' : 'Manual run')}</span>
          <span class="small muted">${escapeHtml(run.started_at ? relativeTime(run.started_at) : '')}</span>
        </div>
        ${run.finished_at ? `<span class="small muted">Finished ${escapeHtml(formatDateTime(run.finished_at))}</span>` : ''}
      </div>
      <div class="run-stats">
        <div class="run-stat"><span class="run-stat-value">${escapeHtml(run.candidates_found ?? 0)}</span><span class="run-stat-label">New candidates</span></div>
        <div class="run-stat"><span class="run-stat-value">${escapeHtml(run.duplicates_skipped ?? 0)}</span><span class="run-stat-label">Duplicates skipped</span></div>
        <div class="run-stat"><span class="run-stat-value">${escapeHtml(sourceCount(run))}</span><span class="run-stat-label">Sources checked</span></div>
        <div class="run-stat"><span class="run-stat-value">${escapeHtml(errors.length)}</span><span class="run-stat-label">Warnings</span></div>
      </div>
      ${!compact && Array.isArray(run.sources_checked) && run.sources_checked.length
        ? `<div class="small muted mt-1">Sources: ${escapeHtml(run.sources_checked.map((s) => (typeof s === 'string' ? sourceOptionLabel(s) : s?.name || s?.source || 'source')).join(', '))}</div>` : ''}
      ${errors.length > 0
        ? `<div class="notice notice-warning mt-2">${icon('alert')}<div><strong>Non-fatal warnings</strong><ul class="score-list">${errors.map((e) => `<li>${escapeHtml(typeof e === 'string' ? e : e?.message || JSON.stringify(e))}</li>`).join('')}</ul></div></div>`
        : ''}
      <div class="mt-2"><a class="btn btn-ghost btn-sm" href="/signals.html">${icon('inbox')} Review in Signals Inbox</a></div>
    </div>`;
}

export function runsHistoryHtml(runs) {
  if (!runs || runs.length === 0) return '';
  const rows = runs.slice(0, 8).map((r) => `
    <div class="list-item">
      <div class="li-main">
        <div class="li-title">${runStatusBadge(r.status)} <span class="small muted">${escapeHtml(r.trigger === 'scheduled' ? 'Scheduled' : 'Manual')}</span></div>
        <div class="li-sub">${escapeHtml(r.started_at ? formatDateTime(r.started_at) : '—')}</div>
      </div>
      <div class="text-right small muted">
        ${escapeHtml(r.candidates_found ?? 0)} new · ${escapeHtml(r.duplicates_skipped ?? 0)} dupes
      </div>
    </div>`).join('');
  return `<details class="runs-history mt-2"><summary class="small muted">Recent runs (${runs.length})</summary>${rows}</details>`;
}

export function settingsFormHtml(rawSettings, prefix = 'agent') {
  const s = normalizeSettings(rawSettings);
  const keys = new Set([
    ...DEFAULT_SOURCE_OPTIONS.map(([k]) => k),
    ...Object.keys(s.sources),
  ]);
  const options = [...keys].map((key) => ({
    key,
    label: sourceOptionLabel(key),
    checked: Boolean(s.sources[key]),
  }));
  return `
    <form id="${prefix}-settings-form" class="agent-settings-form" novalidate>
      <div class="form-row">
        <div class="form-group">
          <label for="${prefix}-enabled">Daily agent run</label>
          <label class="check-item" for="${prefix}-enabled">
            <input type="checkbox" id="${prefix}-enabled" ${s.enabled ? 'checked' : ''}>
            <span>Enable automatic daily discovery runs</span>
          </label>
          <div class="form-hint">Runs inside the app process on the schedule below — no external cron needed.</div>
        </div>
        <div class="form-group">
          <label for="${prefix}-time">Preferred run time (EAT, UTC+3)</label>
          <input class="input" id="${prefix}-time" type="time" value="${escapeHtml(s.run_time)}" required>
          <div class="form-hint">Uganda local time (East Africa Time).</div>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="${prefix}-max">Max candidates per run</label>
          <input class="input" id="${prefix}-max" type="number" min="1" max="200" step="1" value="${escapeHtml(s.max_candidates)}">
          <div class="form-hint">Caps how many new signals one run can add.</div>
        </div>
        <div class="form-group">
          <label>Sources to include</label>
          <div class="checkbox-grid">
            ${options.map((o) => `<label class="check-item"><input type="checkbox" data-source-key="${escapeHtml(o.key)}" ${o.checked ? 'checked' : ''}><span>${escapeHtml(o.label)}</span></label>`).join('')}
          </div>
        </div>
      </div>
      <div id="${prefix}-settings-error"></div>
      <div class="flex gap-1 items-center flex-wrap">
        <button type="submit" class="btn btn-primary" id="${prefix}-settings-save">Save agent settings</button>
        <span class="small muted">Only enabled sources are queried. Zero paid APIs are required.</span>
      </div>
    </form>`;
}

export function readSettingsForm(root, prefix = 'agent', originalRaw = null) {
  const s = normalizeSettings(originalRaw);
  const sourcesObj = {};
  root.querySelectorAll(`[data-source-key]`).forEach((cb) => {
    sourcesObj[cb.dataset.sourceKey] = cb.checked;
  });
  const base = { ...s.raw };
  delete base.sources; delete base.enabled_sources;
  delete base.enabled; delete base.daily_enabled; delete base.is_enabled;
  delete base.run_time; delete base.preferred_time; delete base.time;
  delete base.max_candidates; delete base.max_candidates_per_run;
  return {
    ...base,
    enabled: Boolean(root.querySelector(`#${prefix}-enabled`)?.checked),
    run_time: root.querySelector(`#${prefix}-time`)?.value || '09:00',
    max_candidates: Math.max(1, Math.min(200, Number(root.querySelector(`#${prefix}-max`)?.value) || 25)),
    sources: Object.keys(sourcesObj).filter((k) => sourcesObj[k]),
  };
}

export function bindSettingsForm({ root, prefix = 'agent', rawSettings, onSaved }) {
  const form = root.querySelector(`#${prefix}-settings-form`);
  if (!form) return;
  let original = rawSettings;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = form.querySelector(`#${prefix}-settings-error`);
    errorBox.innerHTML = '';
    const btn = form.querySelector(`#${prefix}-settings-save`);
    const payload = readSettingsForm(root, prefix, original);
    setButtonLoading(btn, true, 'Saving…');
    try {
      const saved = await signalsApi.updateSettings(payload);
      original = saved && Object.keys(saved).length ? saved : payload;
      toast('Agent settings saved.', 'success');
      if (typeof onSaved === 'function') onSaved(original);
    } catch (err) {
      const details = err.details?.fields
        ? Object.entries(err.details.fields).map(([f, m]) => `${f}: ${m}`).join('; ')
        : '';
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(details || err.message || 'Could not save agent settings.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

export async function triggerRunNow(btn, { onComplete } = {}) {
  if (btn) setButtonLoading(btn, true, 'Running agent…');
  try {
    const run = await signalsApi.runNow();
    toast(`Agent run finished: ${run?.candidates_found ?? 0} new candidate${Number(run?.candidates_found) === 1 ? '' : 's'}.`, 'success');
    if (typeof onComplete === 'function') onComplete(run);
    return run;
  } catch (err) {
    toast(err.message || 'Agent run failed.', 'error');
    if (typeof onComplete === 'function') onComplete(null, err);
    return null;
  } finally {
    if (btn) setButtonLoading(btn, false);
  }
}
