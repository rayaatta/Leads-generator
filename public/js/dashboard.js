import { api } from './api.js';
import {
  emptyState,
  errorState,
  escapeHtml,
  formatDateTime,
  icon,
  initShell,
  relativeTime,
  scorePill,
  stageBadge,
} from './ui.js';
import { signalsApi } from './signals-api.js';
import {
  bindSettingsForm,
  lastRunSummaryHtml,
  runsHistoryHtml,
  settingsFormHtml,
  triggerRunNow,
} from './agent-ui.js';
import { intentBadge } from './intent.js';

const metricsGrid = document.getElementById('metrics-grid');
const stageChart = document.getElementById('stage-chart');
const recentLeads = document.getElementById('recent-leads');
const upcoming = document.getElementById('upcoming-followups');
const recentActivity = document.getElementById('recent-activity');
const errorBox = document.getElementById('dashboard-error');

function metricCard({ label, value, sub, iconName, tone = '' }) {
  return `<div class="metric-card ${tone === 'danger' ? 'alert' : ''}">
    <div class="metric-top">
      <span class="metric-label">${escapeHtml(label)}</span>
      <span class="metric-icon ${tone}">${icon(iconName)}</span>
    </div>
    <div class="metric-value">${escapeHtml(value)}</div>
    ${sub ? `<div class="metric-sub">${escapeHtml(sub)}</div>` : ''}
  </div>`;
}

function activitySummary(activity) {
  if (activity.activity_type === 'outreach_draft') {
    try {
      const parsed = JSON.parse(activity.description);
      return `Outreach drafts generated (${parsed.provider === 'ai' ? 'AI' : 'template'}${parsed.portfolio ? `, portfolio: ${parsed.portfolio.name}` : ''}).`;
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
    note: 'note',
  };
  return map[type] || 'note';
}

function bucketBadge(bucket) {
  if (bucket === 'overdue') return '<span class="badge badge-danger">Overdue</span>';
  if (bucket === 'due_today') return '<span class="badge badge-warning">Due today</span>';
  return '<span class="badge badge-info">Upcoming</span>';
}

function render(data) {
  const m = data.metrics;
  metricsGrid.innerHTML = [
    metricCard({ label: 'Total saved leads', value: m.total_leads, sub: 'Active, non-archived leads', iconName: 'users', tone: 'teal' }),
    metricCard({ label: 'New leads', value: m.new_leads, sub: 'Stage: New', iconName: 'plus' }),
    metricCard({ label: 'Ready for contact', value: m.ready_for_contact, sub: 'Stage: Ready to Contact', iconName: 'target', tone: 'teal' }),
    metricCard({ label: 'Contacted', value: m.contacted, sub: 'Stage: Contacted', iconName: 'phone', tone: 'info' }),
    metricCard({ label: 'Interested', value: m.interested, sub: 'Stage: Interested', iconName: 'star', tone: 'warn' }),
    metricCard({ label: 'Proposals sent', value: m.proposals_sent, sub: 'Stage: Proposal Sent', iconName: 'briefcase' }),
    metricCard({ label: 'Won projects', value: m.won_projects, sub: 'Stage: Won', iconName: 'check', tone: 'teal' }),
    metricCard({ label: 'Overdue follow-ups', value: m.overdue_follow_ups, sub: `${m.due_today_follow_ups} due today`, iconName: 'clock', tone: m.overdue_follow_ups > 0 ? 'danger' : '' }),
  ].join('');

  // Stage progression bar chart
  const maxCount = Math.max(1, ...data.chart.map((c) => c.count));
  const totalStage = data.chart.reduce((sum, c) => sum + c.count, 0);
  if (totalStage === 0) {
    stageChart.innerHTML = emptyState({
      iconName: 'kanban',
      title: 'No leads yet',
      message: 'Add your first lead manually, import a CSV, or discover businesses to start tracking progression.',
      actionHtml: '<a class="btn btn-primary" href="/discover.html">Discover businesses</a>',
    });
  } else {
    stageChart.innerHTML = `<div class="bar-chart">${data.chart.map((c) => `
      <div class="bar-row">
        <span class="bar-label" title="${escapeHtml(c.stage)}">${escapeHtml(c.stage)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((c.count / maxCount) * 100)}%"></div></div>
        <span class="bar-value">${c.count}</span>
      </div>`).join('')}</div>`;
  }

  // Recently added leads
  if (data.recently_added_leads.length === 0) {
    recentLeads.innerHTML = emptyState({
      iconName: 'users',
      title: 'No leads yet',
      message: 'Your most recently added leads will appear here.',
      actionHtml: '<a class="btn btn-secondary" href="/discover.html#manual">Add a lead manually</a>',
    });
  } else {
    recentLeads.innerHTML = data.recently_added_leads.map((l) => `
      <div class="list-item">
        <div class="li-main">
          <div class="li-title"><a href="/lead-details.html?id=${encodeURIComponent(l.id)}">${escapeHtml(l.business_name)}</a></div>
          <div class="li-sub">${escapeHtml(l.category || '—')} · ${escapeHtml(l.area || '—')} · ${stageBadge(l.stage)} ${intentBadge(l, { withScore: false })}</div>
        </div>
        <div class="text-right">
          ${scorePill(l.opportunity_score)}
          <div class="li-meta">${relativeTime(l.created_at)}</div>
        </div>
      </div>`).join('');
  }

  // Upcoming follow-ups
  if (data.upcoming_follow_ups.length === 0) {
    upcoming.innerHTML = emptyState({
      iconName: 'calendar',
      title: 'Nothing scheduled',
      message: 'Follow-up tasks that are due or coming up will show here.',
      actionHtml: '<a class="btn btn-secondary" href="/follow-ups.html">Schedule a follow-up</a>',
    });
  } else {
    upcoming.innerHTML = data.upcoming_follow_ups.map((t) => `
      <div class="list-item">
        <div class="li-main">
          <div class="li-title">${escapeHtml(t.title)}</div>
          <div class="li-sub">
            <a href="/lead-details.html?id=${encodeURIComponent(t.lead_id)}">${escapeHtml(t.lead_name)}</a>
            · ${escapeHtml(formatDateTime(t.due_at))}
          </div>
        </div>
        <div>${bucketBadge(t.bucket)}</div>
      </div>`).join('');
  }

  // Recent activity
  if (data.recent_activity.length === 0) {
    recentActivity.innerHTML = emptyState({
      iconName: 'note',
      title: 'No activity yet',
      message: 'Stage changes, notes, contact logs and follow-up updates will appear in this timeline.',
    });
  } else {
    recentActivity.innerHTML = `<div class="timeline">${data.recent_activity.map((a) => `
      <div class="timeline-item">
        <div class="li-dot ${a.activity_type === 'outreach_draft' ? 'teal' : ''}">${icon(activityIconName(a.activity_type))}</div>
        <div class="timeline-content">
          <div class="timeline-desc">${escapeHtml(activitySummary(a))}</div>
          <div class="timeline-meta">
            <a href="/lead-details.html?id=${encodeURIComponent(a.lead_id)}">${escapeHtml(a.lead_name)}</a>
            · ${escapeHtml(relativeTime(a.created_at))}
          </div>
        </div>
      </div>`).join('')}</div>`;
  }
}

async function load() {
  errorBox.innerHTML = '';
  try {
    const res = await api.get('/dashboard/summary');
    render(res.data);
  } catch (err) {
    metricsGrid.innerHTML = '';
    errorBox.innerHTML = errorState(err.message || 'Could not load dashboard.', 'retry-dashboard');
    document.getElementById('retry-dashboard')?.addEventListener('click', load);
    stageChart.innerHTML = '';
    recentLeads.innerHTML = '';
    upcoming.innerHTML = '';
    recentActivity.innerHTML = '';
  }
}

// ---------------------------------------------------------------------------
// Discovery agent card (Run Agent Now, last run summary, daily settings)
// ---------------------------------------------------------------------------
async function initAgentCard() {
  const summaryEl = document.getElementById('dash-agent-summary');
  const settingsEl = document.getElementById('dash-agent-settings');
  if (!summaryEl || !settingsEl) return;
  let rawSettings = null;

  async function loadAgent() {
    try {
      const { runs, settings } = await signalsApi.listRuns();
      rawSettings = settings;
      summaryEl.innerHTML = `${lastRunSummaryHtml(runs[0] || null, { compact: true })}${runsHistoryHtml(runs)}`;
      settingsEl.innerHTML = settingsFormHtml(settings || {}, 'dash-agent');
      bindSettingsForm({
        root: settingsEl,
        prefix: 'dash-agent',
        rawSettings,
        onSaved: (saved) => { rawSettings = saved; },
      });
    } catch (err) {
      summaryEl.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not load agent runs: ${escapeHtml(err.message || 'unknown error')}.</span></div>`;
      settingsEl.innerHTML = settingsFormHtml({}, 'dash-agent');
      bindSettingsForm({ root: settingsEl, prefix: 'dash-agent', rawSettings: null });
    }
  }

  const buttons = [document.getElementById('dash-run-now-btn'), document.getElementById('dash-run-now-btn-2')].filter(Boolean);
  buttons.forEach((btn) => btn.addEventListener('click', () => triggerRunNow(btn, { onComplete: () => loadAgent() })));
  document.addEventListener('signals:changed', loadAgent);
  await loadAgent();
}

async function main() {
  try {
    await initShell({ title: 'Overview', subtitle: 'Live pipeline snapshot', active: 'overview' });
  } catch (err) {
    errorBox.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  load();
  initAgentCard();
}

main();
