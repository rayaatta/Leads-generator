import { api } from './api.js';
import { emptyState, errorState, escapeHtml, initShell } from './ui.js';

const metrics = document.getElementById('feedback-metrics');
const guidance = document.getElementById('feedback-guidance');
const errorBox = document.getElementById('intelligence-error');

function metric({ label, value, sub, tone = '' }) {
  return `<div class="metric-card ${tone}">
    <div class="metric-top"><span class="metric-label">${escapeHtml(label)}</span></div>
    <div class="metric-value">${escapeHtml(value)}</div>
    <div class="metric-sub">${escapeHtml(sub || '')}</div>
  </div>`;
}

function percent(value) {
  return value === null || value === undefined ? '—' : `${Number(value) || 0}%`;
}

function renderGroup(targetId, groups, noun) {
  const el = document.getElementById(targetId);
  if (!Array.isArray(groups) || groups.length === 0) {
    el.innerHTML = emptyState({
      iconName: 'target',
      title: `No ${noun} patterns yet`,
      message: 'Record a few lead outcomes to see how this group performs.',
    });
    return;
  }
  el.innerHTML = `<div class="table-wrap"><table class="data-table">
    <thead><tr><th>${escapeHtml(noun)}</th><th>Outcomes</th><th>Response</th><th>Positive</th><th>Won</th></tr></thead>
    <tbody>${groups.map((row) => `<tr>
      <td><strong>${escapeHtml(row.name)}</strong>${row.sample_size_small ? '<div class="small muted">Small sample</div>' : ''}</td>
      <td>${Number(row.total) || 0}</td>
      <td>${percent(row.response_rate)}</td>
      <td>${percent(row.positive_rate)}</td>
      <td>${Number(row.won) || 0}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function render(data) {
  metrics.innerHTML = [
    metric({ label: 'Outcomes logged', value: data.sample_size, sub: 'Recorded lead results' }),
    metric({ label: 'Response rate', value: percent(data.response_rate), sub: 'Positive or negative replies' }),
    metric({ label: 'Positive outcome rate', value: percent(data.positive_rate), sub: 'Replies, meetings, proposals and wins', tone: 'teal' }),
    metric({ label: 'Won projects', value: data.won, sub: 'Recorded as won', tone: 'teal' }),
  ].join('');
  document.getElementById('feedback-sample').textContent = `${data.sample_size} outcome${data.sample_size === 1 ? '' : 's'}`;
  guidance.innerHTML = `<p class="mb-0">${escapeHtml(data.guidance || 'Record outcomes to start building a reliable feedback loop.')}</p>
    <p class="small muted mt-2 mb-0">Response rate excludes records marked “Not a fit” or “Bad contact”. Rates are based on manually recorded outcomes, not delivery or open tracking. Category, source and area comparisons with fewer than ${Number(data.minimum_sample_size) || 5} records are marked as small samples.</p>`;
  renderGroup('feedback-by-category', data.by_category, 'Industry');
  renderGroup('feedback-by-source', data.by_source, 'Source');
  renderGroup('feedback-by-area', data.by_area, 'Area');
  renderGroup('feedback-by-service', data.by_service, 'Service');
  renderServicePlaybooks(data.service_playbook || []);
}

function renderServicePlaybooks(plays) {
  const el = document.getElementById('service-playbooks');
  if (!el) return;
  if (!Array.isArray(plays) || plays.length === 0) {
    el.innerHTML = emptyState({ iconName: 'compass', title: 'No prospecting plays available', message: 'Refresh the page to load the service focus.' });
    return;
  }
  el.innerHTML = plays.map((play) => `
    <article class="playbook-card">
      <div class="playbook-card-top">
        <span class="badge badge-outline">${escapeHtml(String(play.service_label || '').replace(/_/g, ' '))}</span>
      </div>
      <h3>${escapeHtml(play.title || '')}</h3>
      <p class="small muted">${escapeHtml(play.buyer_problem || '')}</p>
      <p class="small"><strong>Offer angle:</strong> ${escapeHtml(play.angle || '')}</p>
      <div class="small muted">Target areas: ${escapeHtml((play.areas || []).slice(0, 5).join(' · '))}</div>
      ${(play.qualify_when?.length || play.avoid_when?.length) ? `<details class="small mt-2"><summary>How to qualify this segment</summary>${play.qualify_when?.length ? `<strong class="d-block mt-2">Good fit when</strong><ul>${play.qualify_when.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}${play.avoid_when?.length ? `<strong class="d-block mt-2">Avoid when</strong><ul>${play.avoid_when.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</details>` : ''}
      <div class="playbook-searches mt-2">${(play.searches || []).slice(0, 3).map((search) => `<div class="playbook-search-row"><span>${escapeHtml(search.query)}</span><span class="playbook-search-actions"><a href="${escapeHtml(search.url)}" target="_blank" rel="noopener noreferrer">Web</a>${search.maps_url ? `<a href="${escapeHtml(search.maps_url)}" target="_blank" rel="noopener noreferrer">Maps</a>` : ''}</span></div>`).join('')}</div>
    </article>`).join('');
}

async function init() {
  try {
    await initShell({ title: 'Sales intelligence', subtitle: 'Performance and learning', active: 'intelligence' });
    const response = await api.get('/intelligence/feedback-summary');
    render(response.data);
  } catch (error) {
    metrics.innerHTML = '';
    errorBox.innerHTML = errorState(error.message || 'Could not load sales intelligence.');
    guidance.innerHTML = '<p class="small muted mb-0">Try refreshing this page after signing in again.</p>';
  }
}

init();
