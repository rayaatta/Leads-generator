import { api } from './api.js';
import {
  errorState,
  escapeHtml,
  icon,
  initShell,
  setButtonLoading,
  toast,
} from './ui.js';
import { signalsApi } from './signals-api.js';
import {
  bindSettingsForm,
  lastRunSummaryHtml,
  settingsFormHtml,
  triggerRunNow,
} from './agent-ui.js';
import { bindBookmarklet, bookmarkletBlockHtml } from './intent.js';

const INDUSTRIES = [
  'Pharmacies', 'Clinics', 'Restaurants', 'Hotels', 'Boutiques', 'Supermarkets',
  'Hardware stores', 'Real estate agencies', 'Schools', 'Salons', 'Furniture shops',
  'Professional services',
];
const LOCATIONS = [
  'Kampala CBD', 'Ntinda', 'Nakawa', 'Bugolobi', 'Kololo', 'Kisementi',
  'Kabalagala', 'Makindye', 'Rubaga',
];
const BUSINESS_TYPES = [
  ['small', 'Small businesses'],
  ['established', 'Established businesses'],
  ['growing', 'Growing businesses'],
];
const CONDITIONS = [
  ['no_website', 'No website'],
  ['needs_improvement', 'Website needs improvement'],
  ['outdated_design', 'Outdated design'],
  ['poor_mobile', 'Poor mobile experience'],
  ['missing_info', 'Missing business information'],
  ['not_verified', 'Not yet verified'],
];
const SERVICES = [
  ['business_website', 'Business websites'],
  ['website_redesign', 'Website redesigns'],
  ['ecommerce_catalogue', 'E-commerce / product catalogues'],
  ['landing_page', 'Landing pages'],
];
const WEIGHT_LABELS = {
  no_website: 'No dedicated website (verified)',
  mobile_usability: 'Significant mobile usability problems (verified)',
  info_hard_to_find: 'Important business info difficult to find (verified)',
  no_enquiry_option: 'No clear customer enquiry option (verified)',
  presentation: 'Product/service presentation needs improvement (verified)',
  service_fit: 'Good fit with offered services',
};

let currentIcp = null;

function checkboxHtml(name, items, selected = []) {
  return items.map((item) => {
    const [value, label] = Array.isArray(item) ? item : [item, item];
    const checked = selected.includes(value) ? 'checked' : '';
    return `<label class="check-item"><input type="checkbox" name="${name}" value="${escapeHtml(value)}" ${checked}><span>${escapeHtml(label)}</span></label>`;
  }).join('');
}

function buildCheckboxes() {
  document.getElementById('icp-industries').innerHTML = checkboxHtml('industries', INDUSTRIES);
  document.getElementById('icp-locations').innerHTML = checkboxHtml('locations', LOCATIONS);
  document.getElementById('icp-business-types').innerHTML = checkboxHtml('business_types', BUSINESS_TYPES);
  document.getElementById('icp-conditions').innerHTML = checkboxHtml('conditions', CONDITIONS);
  document.getElementById('icp-services').innerHTML = checkboxHtml('services', SERVICES);
}

function checkedValues(name) {
  return [...document.querySelectorAll(`#icp-form input[name="${name}"]:checked`)].map((el) => el.value);
}

function setChecked(name, values = []) {
  const set = new Set(values);
  document.querySelectorAll(`#icp-form input[name="${name}"]`).forEach((el) => {
    el.checked = set.has(el.value);
  });
}

function renderIcpForm() {
  const icp = currentIcp;
  document.getElementById('icp-name').value = icp?.profile_name || 'Kampala ICP';
  setChecked('industries', icp?.industries || []);
  setChecked('locations', icp?.locations || []);
  setChecked('business_types', icp?.target_business_types || []);
  setChecked('conditions', icp?.target_conditions || []);
  setChecked('services', icp?.target_services || []);

  // Show custom values that are not in the standard checkbox lists.
  const customIndustries = (icp?.industries || []).filter((v) => !INDUSTRIES.includes(v));
  const customLocations = (icp?.locations || []).filter((v) => !LOCATIONS.includes(v));
  document.getElementById('icp-custom-industries').value = customIndustries.join(', ');
  document.getElementById('icp-custom-locations').value = customLocations.join(', ');

  document.getElementById('icp-notice').innerHTML = icp
    ? `<div class="notice notice-info">${icon('info')}<span>Editing your saved ICP profile. It is used to prioritise discovery results and score service fit.</span></div>`
    : `<div class="notice notice-info">${icon('info')}<span>No ICP profile saved yet. Fill this in and save to start prioritising discovered businesses.</span></div>`;
}

async function loadIcp() {
  try {
    const res = await api.get('/icp');
    const profiles = res.data || [];
    currentIcp = profiles.length > 0 ? profiles[0] : null;
    renderIcpForm();
  } catch (err) {
    document.getElementById('icp-notice').innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not load ICP profile.')}</span></div>`;
  }
}

function splitList(text) {
  return String(text || '').split(',').map((s) => s.trim()).filter(Boolean);
}

document.getElementById('icp-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('icp-save-btn');
  const errorBox = document.getElementById('icp-error');
  errorBox.innerHTML = '';
  const profileName = document.getElementById('icp-name').value.trim();
  if (!profileName) {
    errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Profile name is required.</span></div>`;
    return;
  }
  const industries = [...new Set([...checkedValues('industries'), ...splitList(document.getElementById('icp-custom-industries').value)])];
  const locations = [...new Set([...checkedValues('locations'), ...splitList(document.getElementById('icp-custom-locations').value)])];
  const payload = {
    profile_name: profileName,
    industries,
    locations,
    target_business_types: checkedValues('business_types'),
    target_conditions: checkedValues('conditions'),
    target_services: checkedValues('services'),
  };

  setButtonLoading(btn, true, 'Saving…');
  try {
    let res;
    if (currentIcp?.id) res = await api.patch(`/icp/${currentIcp.id}`, payload);
    else res = await api.post('/icp', payload);
    currentIcp = res.data;
    renderIcpForm();
    toast('ICP profile saved.', 'success');
  } catch (err) {
    if (err.details?.fields) {
      const messages = Object.entries(err.details.fields).map(([f, m]) => `${f}: ${m}`).join('; ');
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(messages)}</span></div>`;
    } else {
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save ICP profile.')}</span></div>`;
    }
  } finally {
    setButtonLoading(btn, false);
  }
});

function renderStorageStatus(storage) {
  const el = document.getElementById('storage-status');
  if (!el) return;
  if (!storage) {
    el.innerHTML = '<div class="notice notice-warning"><span>Storage status is unavailable.</span></div>';
    return;
  }
  const tableRows = Object.entries(storage.tables || {})
    .map(([name, count]) => `<tr><td><code>${escapeHtml(name)}</code></td><td class="text-right">${escapeHtml(count)}</td></tr>`)
    .join('');
  const sizeKb = storage.size_bytes ? `${(storage.size_bytes / 1024).toFixed(1)} KB` : '0 KB';
  el.innerHTML = `
    <div class="config-row">
      <div>
        <div class="config-name">JSON data file</div>
        <div class="config-msg"><code>${escapeHtml(storage.path || '')}</code></div>
      </div>
      <span class="badge ${storage.exists ? 'badge-success' : 'badge-warning'}">${storage.exists ? 'Active' : 'Missing'}</span>
    </div>
    <dl class="kv mt-2">
      <dt>Format</dt><dd>Single JSON file (schema v${escapeHtml(storage.schema_version ?? '—')})</dd>
      <dt>File size</dt><dd>${escapeHtml(sizeKb)}</dd>
      <dt>Last write</dt><dd>${escapeHtml(storage.updated_at ? new Date(storage.updated_at).toLocaleString() : '—')}</dd>
    </dl>
    <div class="table-wrap mt-2">
      <table class="table">
        <thead><tr><th>Data collection</th><th class="text-right">Records</th></tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
    <p class="small muted mt-2 mb-0">All changes are saved immediately to this JSON file and persist across page refreshes and server restarts. Back up or copy the file to keep a snapshot of your CRM data. No database server or Supabase account is required.</p>`;
}

function renderConfigStatus(config) {
  const rows = [
    ['Local JSON data storage', config.storage],
    ['Google Places (business discovery)', config.googlePlaces],
    ['Free web search providers', config.freeSearch],
    ['AI outreach provider', config.aiOutreach],
  ];
  document.getElementById('config-status').innerHTML = rows.map(([name, item]) => `
    <div class="config-row">
      <div>
        <div class="config-name">${escapeHtml(name)}</div>
        <div class="config-msg">${escapeHtml(item?.message || '')}</div>
      </div>
      <span class="badge ${item?.configured ? 'badge-success' : 'badge-warning'}">${item?.configured ? 'Configured' : 'Not configured'}</span>
    </div>`).join('') + `
    <p class="small muted mt-2 mb-0">To change these values, edit the server <code>.env</code> file (see <code>.env.example</code>) and restart the server. No secrets are ever sent to the browser.</p>`;
}

function renderWeights(weights) {
  const el = document.getElementById('scoring-weights');
  if (!weights) {
    el.innerHTML = '<p class="small muted">Weights are defined server-side in the scoring service.</p>';
    return;
  }
  el.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Scoring criterion (verified observations only)</th><th class="text-right">Points</th></tr></thead>
        <tbody>
          ${Object.entries(weights).map(([key, pts]) => `<tr><td>${escapeHtml(WEIGHT_LABELS[key] || key)}</td><td class="text-right"><strong>+${escapeHtml(pts)}</strong></td></tr>`).join('')}
          <tr><td><strong>Maximum total</strong></td><td class="text-right"><strong>100</strong></td></tr>
        </tbody>
      </table>
    </div>
    <p class="small muted mt-2 mb-0">Scores are computed on the server from verified observations only; missing or unverified data earns 0 points. Weights are fixed in the MVP and can be made adjustable later.</p>`;
}

async function initAgentSettings() {
  const summaryEl = document.getElementById('settings-agent-summary');
  const settingsEl = document.getElementById('settings-agent-settings');
  const runBtn = document.getElementById('settings-run-now-btn');
  if (!summaryEl || !settingsEl) return;
  let rawSettings = null;

  async function loadAgent() {
    try {
      const { runs, settings } = await signalsApi.listRuns();
      rawSettings = settings;
      summaryEl.innerHTML = lastRunSummaryHtml(runs[0] || null, { compact: true });
      settingsEl.innerHTML = settingsFormHtml(settings || {}, 'settings-agent');
      bindSettingsForm({
        root: settingsEl,
        prefix: 'settings-agent',
        rawSettings,
        onSaved: (saved) => { rawSettings = saved; },
      });
    } catch (err) {
      summaryEl.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not load agent runs: ${escapeHtml(err.message || 'unknown error')}.</span></div>`;
      settingsEl.innerHTML = settingsFormHtml({}, 'settings-agent');
      bindSettingsForm({ root: settingsEl, prefix: 'settings-agent', rawSettings: null });
    }
  }

  runBtn?.addEventListener('click', () => triggerRunNow(runBtn, { onComplete: () => loadAgent() }));
  await loadAgent();
}

function initBookmarklet() {
  const box = document.getElementById('settings-bookmarklet-box');
  if (!box) return;
  box.innerHTML = bookmarkletBlockHtml(location.origin);
  bindBookmarklet(box);
}

async function init() {
  buildCheckboxes();
  initBookmarklet();
  let user;
  try {
    user = await initShell({ title: 'Settings', subtitle: 'Account, integrations and ICP', active: 'settings' });
  } catch (err) {
    document.getElementById('config-status').innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }

  document.getElementById('account-info').innerHTML = `
    <dl class="kv">
      <dt>Name</dt><dd>${escapeHtml(user.name || '—')}</dd>
      <dt>Email</dt><dd>${escapeHtml(user.email || '—')}</dd>
      <dt>Account ID</dt><dd><code>${escapeHtml(user.id || '')}</code></dd>
    </dl>
    <p class="small muted mt-2 mb-0">You are signed in with local authentication. Passwords are hashed with scrypt and sessions use httpOnly cookies; your leads and other records are scoped to your account in the local JSON data file.</p>`;

  try {
    const health = await api.get('/health');
    renderConfigStatus(health.data.config);
    renderWeights(health.data.scoring_weights);
  } catch (err) {
    document.getElementById('config-status').innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not load configuration status.')}</span></div>`;
    renderWeights(null);
  }

  try {
    const storageRes = await api.get('/storage');
    renderStorageStatus(storageRes.data);
  } catch (err) {
    renderStorageStatus(null);
  }

  await loadIcp();
  initAgentSettings();
}

init();
