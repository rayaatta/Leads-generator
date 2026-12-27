import { api } from './api.js';
import {
  emptyState,
  errorState,
  escapeHtml,
  formatDateTime,
  icon,
  initShell,
  setButtonLoading,
  toast,
  toDateTimeLocal,
  updateNotificationBadge,
} from './ui.js';

const els = {
  leadSelect: document.getElementById('f-lead'),
  title: document.getElementById('f-title'),
  due: document.getElementById('f-due'),
  notes: document.getElementById('f-notes'),
  form: document.getElementById('followup-form'),
  formError: document.getElementById('followup-form-error'),
  saveBtn: document.getElementById('followup-save-btn'),
  error: document.getElementById('followups-error'),
};

const GROUP_EMPTY = {
  overdue: ['check', 'Nothing overdue', 'Overdue follow-ups will appear here.'],
  due_today: ['calendar', 'Nothing due today', 'Follow-ups due today will appear here.'],
  upcoming: ['clock', 'No upcoming follow-ups', 'Schedule a follow-up above to see it here.'],
  completed: ['check', 'No completed follow-ups yet', 'Completed tasks are kept here for your records.'],
};

async function loadLeadOptions() {
  try {
    const res = await api.get('/leads?page_size=100&archived=active&sort=business_name&order=asc');
    const leads = res.data || [];
    if (leads.length === 0) {
      els.leadSelect.innerHTML = '<option value="">No active leads — add a lead first</option>';
      return;
    }
    els.leadSelect.innerHTML = '<option value="">Select a lead…</option>' + leads.map((l) => {
      const dnc = l.do_not_contact || l.stage === 'Do Not Contact';
      return `<option value="${escapeHtml(l.id)}" ${dnc ? 'disabled' : ''}>${escapeHtml(l.business_name)}${dnc ? ' — Do Not Contact' : ` (${escapeHtml(l.stage)})`}</option>`;
    }).join('');
  } catch (err) {
    els.leadSelect.innerHTML = '<option value="">Could not load leads</option>';
  }
}

function taskHtml(task, group) {
  const pending = group !== 'completed' && group !== 'cancelled';
  return `
    <div class="followup-item">
      <div class="followup-main">
        <div class="followup-title">${escapeHtml(task.title)}</div>
        <div class="followup-meta">
          <a href="/lead-details.html?id=${encodeURIComponent(task.lead_id)}">${escapeHtml(task.lead_name || 'View lead')}</a>
          ${task.lead_do_not_contact ? ' · <span class="badge badge-danger">Do Not Contact</span>' : ''}
          · Due ${escapeHtml(formatDateTime(task.due_at))}
          ${task.completed_at ? ` · Completed ${escapeHtml(formatDateTime(task.completed_at))}` : ''}
        </div>
        ${task.notes ? `<div class="followup-meta" style="white-space:pre-wrap">${escapeHtml(task.notes)}</div>` : ''}
        ${pending ? `
          <div class="followup-actions mt-1">
            <input class="input" type="datetime-local" data-reschedule-input="${escapeHtml(task.id)}" value="${escapeHtml(toDateTimeLocal(task.due_at))}" aria-label="New due date for ${escapeHtml(task.title)}">
            <button type="button" class="btn btn-secondary btn-sm" data-action="reschedule" data-id="${escapeHtml(task.id)}">Reschedule</button>
            <button type="button" class="btn btn-primary btn-sm" data-action="complete" data-id="${escapeHtml(task.id)}">${icon('check')} Complete</button>
          </div>` : `
          <div class="followup-actions mt-1">
            <a class="btn btn-ghost btn-sm" href="/lead-details.html?id=${encodeURIComponent(task.lead_id)}">View lead</a>
            <button type="button" class="btn btn-secondary btn-sm" data-action="reopen" data-id="${escapeHtml(task.id)}">Reopen</button>
          </div>`}
      </div>
    </div>`;
}

function renderGroups(data) {
  const { groups, counts } = data;
  for (const key of ['overdue', 'due_today', 'upcoming', 'completed']) {
    const container = document.getElementById(`group-${key}`);
    const countEl = document.getElementById(`count-${key}`);
    const tasks = groups[key] || [];
    countEl.textContent = String(counts[key] || 0);
    if (tasks.length === 0) {
      const [iconName, title, message] = GROUP_EMPTY[key];
      container.innerHTML = emptyState({ iconName, title, message });
    } else {
      container.innerHTML = tasks.map((t) => taskHtml(t, key)).join('');
    }
  }
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleAction(btn.dataset.action, btn.dataset.id, btn));
  });
}

async function loadFollowups() {
  els.error.innerHTML = '';
  try {
    const res = await api.get('/follow-ups');
    renderGroups({ groups: res.groups, counts: res.counts });
  } catch (err) {
    els.error.innerHTML = errorState(err.message || 'Could not load follow-ups.', 'retry-followups');
    document.getElementById('retry-followups')?.addEventListener('click', loadFollowups);
    for (const key of ['overdue', 'due_today', 'upcoming', 'completed']) {
      document.getElementById(`group-${key}`).innerHTML = '';
    }
  }
}

async function handleAction(action, id, btn) {
  try {
    if (action === 'complete') {
      setButtonLoading(btn, true);
      await api.patch(`/follow-ups/${id}`, { status: 'completed' });
      toast('Follow-up marked complete.', 'success');
    } else if (action === 'reopen') {
      setButtonLoading(btn, true);
      await api.patch(`/follow-ups/${id}`, { status: 'pending' });
      toast('Follow-up reopened.', 'success');
    } else if (action === 'reschedule') {
      const input = document.querySelector(`[data-reschedule-input="${id}"]`);
      if (!input || !input.value) { toast('Choose a new due date and time first.', 'warning'); return; }
      setButtonLoading(btn, true);
      await api.patch(`/follow-ups/${id}`, { due_at: new Date(input.value).toISOString(), status: 'pending' });
      toast('Follow-up rescheduled.', 'success');
    }
    await loadFollowups();
    updateNotificationBadge();
  } catch (err) {
    toast(err.message || 'Could not update follow-up.', 'error');
    setButtonLoading(btn, false);
  }
}

function clearFormErrors() {
  for (const field of ['lead', 'title', 'due']) {
    const errEl = document.getElementById(`err-f-${field}`);
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
  }
  document.querySelectorAll('#followup-form .invalid').forEach((el) => el.classList.remove('invalid'));
  els.formError.innerHTML = '';
}

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFormErrors();
  const payload = {
    lead_id: els.leadSelect.value,
    title: els.title.value.trim(),
    due_at: els.due.value ? new Date(els.due.value).toISOString() : '',
    notes: els.notes.value.trim(),
  };
  const errors = {};
  if (!payload.lead_id) errors.lead = 'Select a lead.';
  if (!payload.title) errors.title = 'Title is required.';
  if (!els.due.value) errors.due = 'Due date and time is required.';
  if (Object.keys(errors).length > 0) {
    for (const [field, msg] of Object.entries(errors)) {
      const errEl = document.getElementById(`err-f-${field}`);
      if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    }
    return;
  }

  setButtonLoading(els.saveBtn, true, 'Scheduling…');
  try {
    await api.post('/follow-ups', payload);
    els.title.value = '';
    els.due.value = '';
    els.notes.value = '';
    toast('Follow-up scheduled.', 'success');
    await loadFollowups();
    updateNotificationBadge();
  } catch (err) {
    if (err.details?.fields) {
      for (const [field, msg] of Object.entries(err.details.fields)) {
        const errEl = document.getElementById(`err-f-${field}`);
        if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
      }
    }
    els.formError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not schedule follow-up.')}</span></div>`;
  } finally {
    setButtonLoading(els.saveBtn, false);
  }
});

async function init() {
  try {
    await initShell({ title: 'Follow-ups', subtitle: 'Tasks, reminders and scheduling', active: 'followups' });
  } catch (err) {
    els.error.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  await loadLeadOptions();
  await loadFollowups();
}

init();
