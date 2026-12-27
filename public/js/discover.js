import { api } from './api.js';
import {
  confirmAction,
  emptyState,
  escapeHtml,
  icon,
  initShell,
  openModal,
  setButtonLoading,
  toast,
  updateNotificationBadge,
} from './ui.js';
import {
  DISCOVERY_PRESETS as FALLBACK_PRESETS,
  PRIORITY_GUIDE,
  WEBSITE_OPPORTUNITY_NOTE,
} from './discovery-presets.js';
import { initMultiSource } from './discover-multisource.js';

const CATEGORIES = [
  'Pharmacies', 'Clinics', 'Restaurants', 'Hotels', 'Boutiques', 'Supermarkets',
  'Hardware stores', 'Real estate agencies', 'Schools', 'Salons', 'Furniture shops',
  'Professional services', 'Other',
];
const LOCATIONS = [
  'Kampala CBD', 'Ntinda', 'Nakawa', 'Bugolobi', 'Kololo', 'Kisementi',
  'Kabalagala', 'Makindye', 'Rubaga', 'Other',
];
const WEBSITE_STATUS_OPTIONS = [
  ['not_verified', 'Not yet verified'],
  ['no_website', 'No website (verified)'],
  ['exists', 'Website exists'],
  ['needs_improvement', 'Website needs improvement'],
  ['unavailable', 'Website unavailable'],
];
const PRIORITY_LABELS = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
  unprioritized: 'Not prioritised',
};
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2, unprioritized: 3 };

const dCategory = document.getElementById('d-category');
const dLocation = document.getElementById('d-location');
const dCustomCategoryGroup = document.getElementById('d-custom-category-group');
const dCustomLocationGroup = document.getElementById('d-custom-location-group');
const dCustomCategory = document.getElementById('d-custom-category');
const dCustomLocation = document.getElementById('d-custom-location');
const discoveryForm = document.getElementById('discovery-form');
const discoverySearchBtn = document.getElementById('discovery-search-btn');
const discoverySetup = document.getElementById('discovery-setup');
const discoveryError = document.getElementById('discovery-error');
const discoveryResults = document.getElementById('discovery-results');
const discoveryBadge = document.getElementById('discovery-status-badge');
const presetGrid = document.getElementById('discovery-presets');
const presetHint = document.getElementById('preset-hint');
const clearPresetBtn = document.getElementById('clear-preset-btn');
const manualForm = document.getElementById('manual-lead-form');
const manualError = document.getElementById('manual-error');
const manualDuplicateBox = document.getElementById('manual-duplicate-box');
const manualSaveBtn = document.getElementById('manual-save-btn');
const qualificationGuideBody = document.getElementById('qualification-guide-body');
const saveSearchForm = document.getElementById('save-search-form');
const saveSearchName = document.getElementById('save-search-name');
const saveSearchBtn = document.getElementById('save-search-btn');
const savedSearchesError = document.getElementById('saved-searches-error');
const savedSearchesList = document.getElementById('saved-searches-list');

let discoveryEnabled = false;
let discoveryState = {
  results: [],
  nextPageToken: null,
  meta: null,
  filters: { priority: 'all', noWebsite: false, sort: 'priority' },
  lastPayload: null,
  activePresetId: null,
  activeSavedSearchId: null,
  presets: [],
  qualificationCriteria: [],
  savedSearches: [],
  loading: false,
  savedPlaceIds: new Set(),
};

function fillSelect(select, items) {
  select.innerHTML = items.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
}

function fillDatalist(id, items) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = items.filter((i) => i !== 'Other').map((i) => `<option value="${escapeHtml(i)}"></option>`).join('');
}

function showErrors(prefix, fields) {
  document.querySelectorAll(`[id^="err-${prefix}"]`).forEach((el) => {
    el.textContent = '';
    el.classList.add('hidden');
  });
  document.querySelectorAll(`#${prefix}form .invalid, .modal .invalid`).forEach((el) => el.classList.remove('invalid'));
  for (const [field, message] of Object.entries(fields || {})) {
    const errEl = document.getElementById(`err-${prefix}${field}`);
    if (errEl) {
      errEl.textContent = message;
      errEl.classList.remove('hidden');
      const input = document.getElementById(`${prefix}${field}`);
      if (input) input.classList.add('invalid');
    }
  }
}

function validateLeadForm(payload) {
  const errors = {};
  if (!payload.business_name || payload.business_name.length < 2) errors.business_name = 'Business name is required.';
  if (!payload.category) errors.category = 'Category is required.';
  if (!payload.area) errors.area = 'Location / area is required.';
  if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errors.email = 'Enter a valid email address.';
  if (payload.phone && !/^[+0-9()\-\s.]{7,24}$/.test(payload.phone)) errors.phone = 'Enter a valid phone number.';
  for (const field of ['website_url', 'social_url', 'source_url']) {
    if (payload[field]) {
      try {
        const url = new URL(payload[field]);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad protocol');
      } catch {
        errors[field] = 'Enter a full URL starting with http:// or https://.';
      }
    }
  }
  return errors;
}

function duplicateBoxHtml(duplicates, buttonId) {
  return `<div class="notice notice-warning">
    <div>
      <strong>Possible duplicate${duplicates.length > 1 ? 's' : ''} found.</strong>
      <ul class="score-list">
        ${duplicates.map((d) => `<li>${escapeHtml(d.business_name)} <span class="muted">(matches on: ${escapeHtml((d.matched_on || []).join(', '))}${d.stage ? ` · stage: ${escapeHtml(d.stage)}` : ''})</span></li>`).join('')}
      </ul>
      <button type="button" class="btn btn-secondary btn-sm mt-1" id="${buttonId}">Save anyway (not merged)</button>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Quick-pick presets & qualification guide
// ---------------------------------------------------------------------------
function normalizePresets(list) {
  return (list || []).map((p) => ({
    id: p.id,
    name: p.name || p.label || `${p.category} in ${p.location}`,
    category: p.category,
    location: p.location,
    query: p.query || `${p.category} in ${p.location}, Kampala, Uganda`,
    keywords: Array.isArray(p.keywords) ? p.keywords : [],
    built_in: p.built_in !== false,
    tag: p.tag || (p.built_in === false ? 'Custom' : 'Preset'),
    hint: p.hint || (Array.isArray(p.keywords) && p.keywords.length
      ? `Search terms: ${p.keywords.join(', ')}`
      : `Search for ${p.category} in ${p.location}.`),
  }));
}

function setFormSelection(category, location) {
  if (CATEGORIES.includes(category)) {
    dCategory.value = category;
    dCustomCategory.value = '';
  } else {
    dCategory.value = 'Other';
    dCustomCategory.value = category || '';
  }
  if (LOCATIONS.includes(location)) {
    dLocation.value = location;
    dCustomLocation.value = '';
  } else {
    dLocation.value = 'Other';
    dCustomLocation.value = location || '';
  }
  syncCustomFields();
}

function renderQualificationGuide() {
  const criteria = discoveryState.qualificationCriteria;
  if (Array.isArray(criteria) && criteria.length > 0) {
    qualificationGuideBody.innerHTML = `
      <p>Qualification score is computed server-side from recorded signals only (0–100). It never invents facts about a business.</p>
      <ul class="criteria-list">
        ${criteria.map((c) => `<li><span>${escapeHtml(c.label)}</span><strong>${Number(c.weight) > 0 ? '+' : ''}${escapeHtml(c.weight)}</strong></li>`).join('')}
      </ul>`;
    return;
  }
  qualificationGuideBody.innerHTML = `
    <ul class="criteria-list">
      ${PRIORITY_GUIDE.map((g) => `<li><span><strong>${escapeHtml(g.label)}:</strong> ${escapeHtml(g.description)}</span></li>`).join('')}
    </ul>`;
}

function renderPresets() {
  presetGrid.innerHTML = discoveryState.presets.map((preset) => `
    <button type="button" class="preset-chip" data-preset-id="${escapeHtml(preset.id)}"
      aria-pressed="false" title="${escapeHtml(preset.hint || '')}">
      <span class="preset-tag">${escapeHtml(preset.tag || 'Search')}</span>
      <span class="preset-label">${escapeHtml(preset.name)}</span>
      <span class="preset-arrow" aria-hidden="true">${icon('search')}</span>
    </button>`).join('');

  presetGrid.querySelectorAll('[data-preset-id]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.presetId));
  });
  syncPresetUi();
}

function syncPresetUi() {
  const active = discoveryState.presets.find((p) => p.id === discoveryState.activePresetId);
  presetGrid.querySelectorAll('[data-preset-id]').forEach((btn) => {
    const isActive = btn.dataset.presetId === discoveryState.activePresetId;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });
  clearPresetBtn.hidden = !active;
  presetHint.textContent = active ? active.hint : '';
}

function applyPreset(presetId) {
  if (!discoveryEnabled) return;
  const preset = discoveryState.presets.find((p) => p.id === presetId);
  if (!preset) return;
  discoveryState.activePresetId = preset.id;
  discoveryState.activeSavedSearchId = null;
  setFormSelection(preset.category, preset.location);
  syncPresetUi();
  renderSavedSearches();
  discoveryForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  runSearch();
}

clearPresetBtn.addEventListener('click', () => {
  discoveryState.activePresetId = null;
  syncPresetUi();
});

function syncCustomFields() {
  const catOther = dCategory.value === 'Other';
  const locOther = dLocation.value === 'Other';
  dCustomCategoryGroup.classList.toggle('hidden', !catOther);
  dCustomLocationGroup.classList.toggle('hidden', !locOther);
  dCustomCategory.required = catOther;
  dCustomLocation.required = locOther;
}
dCategory.addEventListener('change', () => {
  discoveryState.activePresetId = null;
  discoveryState.activeSavedSearchId = null;
  syncPresetUi();
  renderSavedSearches();
  syncCustomFields();
});
dLocation.addEventListener('change', () => {
  discoveryState.activePresetId = null;
  discoveryState.activeSavedSearchId = null;
  syncPresetUi();
  renderSavedSearches();
  syncCustomFields();
});

// ---------------------------------------------------------------------------
// Google Places discovery
// ---------------------------------------------------------------------------
function priorityBadge(priority) {
  if (!priority || priority === 'unprioritized') return '';
  const label = PRIORITY_LABELS[priority] || priority;
  const guide = PRIORITY_GUIDE.find((g) => g.key === priority);
  return `<span class="badge priority-${escapeHtml(priority)}" title="${escapeHtml(guide?.description || '')}">${icon('target')} ${escapeHtml(label)}</span>`;
}

function sourceBadge(result) {
  const sourceLabel = result.source_label || 'Google Places Text Search';
  const query = discoveryState.meta?.query ? ` · Query: ${discoveryState.meta.query}` : '';
  return `<span class="badge badge-outline source-badge" title="Temporary result from ${escapeHtml(sourceLabel + query)} — not saved to your CRM yet">${icon('globe')} Source: ${escapeHtml(sourceLabel)}</span>`;
}

function matchChips(result) {
  const match = result.icp_match;
  if (!match || typeof match !== 'object') return '';
  const chips = [];
  if (match.industry) chips.push('<span class="match-chip match-yes">ICP industry match</span>');
  if (match.location) chips.push('<span class="match-chip match-yes">ICP location match</span>');
  if (match.website_gap) chips.push('<span class="match-chip match-yes">No website listed</span>');
  if (!match.industry && !match.location && !match.website_gap) chips.push('<span class="match-chip match-no">Outside current ICP</span>');
  const reasons = Array.isArray(match.reasons) ? match.reasons : [];
  return chips.length || reasons.length
    ? `<div class="match-row">${chips.join('')}</div>${reasons.length ? `<div class="match-reasons small muted">Why ranked here: ${escapeHtml(reasons.join('; '))}</div>` : ''}`
    : '';
}

function opportunityNote(result) {
  if (!result.website_url) {
    return `<div class="result-opportunity is-opportunity">${icon('sparkles')}<span>${escapeHtml(WEBSITE_OPPORTUNITY_NOTE)}</span></div>`;
  }
  return `<div class="result-opportunity">${icon('globe')}<span>Website listed — check quality and mobile usability before scoring.</span></div>`;
}

function filteredResults() {
  const { results, filters } = discoveryState;
  let list = [...results];
  if (filters.priority !== 'all') {
    list = list.filter((r) => (r.priority || 'unprioritized') === filters.priority);
  }
  if (filters.noWebsite) {
    list = list.filter((r) => !r.website_url);
  }
  const byPriority = (a, b) => (PRIORITY_ORDER[a.priority || 'unprioritized'] ?? 3) - (PRIORITY_ORDER[b.priority || 'unprioritized'] ?? 3);
  const byRating = (a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0);
  if (filters.sort === 'rating') list.sort((a, b) => byRating(a, b) || byPriority(a, b));
  else if (filters.sort === 'name') list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  else list.sort((a, b) => byPriority(a, b) || byRating(a, b));
  return list;
}

function resultCardHtml(r, idx) {
  const saved = discoveryState.savedPlaceIds.has(r.place_id);
  const priority = r.priority || 'unprioritized';
  const phoneHref = String(r.phone || '').replace(/[^+0-9]/g, '');
  return `
    <article class="result-card priority-card-${escapeHtml(priority)}" data-result-index="${idx}">
      <div class="result-card-head">
        <div class="result-title-wrap">
          <h3>${r.rank ? `<span class="result-rank">#${escapeHtml(r.rank)}</span> ` : ''}${escapeHtml(r.name || 'Unnamed business')}</h3>
          <div class="result-badges">
            ${priorityBadge(priority)}
            ${sourceBadge(r)}
          </div>
        </div>
      </div>
      ${matchChips(r)}
      ${opportunityNote(r)}
      <div class="result-meta">
        ${r.category ? `<span class="result-meta-row">${icon('briefcase')}<span><strong>Category:</strong> ${escapeHtml(r.category)}</span></span>` : ''}
        ${r.address ? `<span class="result-meta-row">${icon('target')}<span><strong>Address:</strong> ${escapeHtml(r.address)}</span></span>` : ''}
        ${r.phone ? `<span class="result-meta-row">${icon('phone')}<span><strong>Phone:</strong> <a href="tel:${escapeHtml(phoneHref)}">${escapeHtml(r.phone)}</a></span></span>` : ''}
        ${r.website_url
          ? `<span class="result-meta-row">${icon('globe')}<span><strong>Website:</strong> <a href="${escapeHtml(r.website_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.website_url)}</a></span></span>`
          : `<span class="result-meta-row">${icon('globe')}<span><strong>Website:</strong> not listed in Google Places — verify independently</span></span>`}
        ${r.rating ? `<span class="result-meta-row">${icon('star')}<span><strong>Rating:</strong> ${escapeHtml(r.rating)} (${escapeHtml(r.user_rating_count ?? 0)} reviews)</span></span>` : ''}
        ${r.business_status ? `<span class="result-meta-row">${icon('info')}<span><strong>Status:</strong> ${escapeHtml(r.business_status)}</span></span>` : ''}
      </div>
      <div class="result-actions">
        <button type="button" class="btn btn-primary btn-sm" data-add-index="${idx}" ${saved ? 'disabled' : ''}>
          ${saved ? `${icon('check')} Saved to CRM` : `${icon('plus')} Verify &amp; add to CRM`}
        </button>
        ${r.maps_url ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(r.maps_url)}" target="_blank" rel="noopener noreferrer">${icon('external')} Open in Google Maps</a>` : ''}
        <button type="button" class="btn btn-ghost btn-sm" data-manual-index="${idx}">${icon('edit')} Prefill manual form</button>
      </div>
    </article>`;
}

function renderResultsToolbar(total, shown) {
  const { filters } = discoveryState;
  const activeFilters = filters.priority !== 'all' || filters.noWebsite || filters.sort !== 'priority';
  return `
    <div class="results-toolbar">
      <div class="results-summary">
        <strong>${shown}</strong> of <strong>${total}</strong> temporary result${total === 1 ? '' : 's'}
        ${activeFilters ? `<button type="button" class="btn-link small" id="clear-result-filters-btn">Clear result filters</button>` : ''}
      </div>
      <div class="results-controls">
        <label class="inline-control" for="result-priority-filter">
          <span>Priority</span>
          <select class="select select-sm" id="result-priority-filter">
            <option value="all" ${filters.priority === 'all' ? 'selected' : ''}>All priorities</option>
            <option value="high" ${filters.priority === 'high' ? 'selected' : ''}>High only</option>
            <option value="medium" ${filters.priority === 'medium' ? 'selected' : ''}>Medium only</option>
            <option value="low" ${filters.priority === 'low' ? 'selected' : ''}>Low only</option>
            <option value="unprioritized" ${filters.priority === 'unprioritized' ? 'selected' : ''}>Not prioritised</option>
          </select>
        </label>
        <label class="inline-control">
          <span>Sort</span>
          <select class="select select-sm" id="result-sort">
            <option value="priority" ${filters.sort === 'priority' ? 'selected' : ''}>Priority first</option>
            <option value="rating" ${filters.sort === 'rating' ? 'selected' : ''}>Highest rating</option>
            <option value="name" ${filters.sort === 'name' ? 'selected' : ''}>Name A–Z</option>
          </select>
        </label>
        <label class="check-inline">
          <input type="checkbox" id="result-no-website" ${filters.noWebsite ? 'checked' : ''}>
          <span>No website listed only</span>
        </label>
      </div>
    </div>`;
}

function bindResultControls() {
  document.getElementById('result-priority-filter')?.addEventListener('change', (e) => {
    discoveryState.filters.priority = e.target.value;
    renderResults();
  });
  document.getElementById('result-sort')?.addEventListener('change', (e) => {
    discoveryState.filters.sort = e.target.value;
    renderResults();
  });
  document.getElementById('result-no-website')?.addEventListener('change', (e) => {
    discoveryState.filters.noWebsite = e.target.checked;
    renderResults();
  });
  document.getElementById('clear-result-filters-btn')?.addEventListener('click', () => {
    discoveryState.filters = { priority: 'all', noWebsite: false, sort: 'priority' };
    renderResults();
  });
}

function renderLoading() {
  discoveryResults.innerHTML = `
    <div class="loading-block" role="status" aria-live="polite">
      <div class="spinner"></div>
      <div class="mt-1">Searching Google Places…</div>
    </div>
    <div class="results-grid" aria-hidden="true">
      ${Array.from({ length: 4 }).map(() => `
        <div class="result-card skeleton-card">
          <div class="skeleton sk-line sk-title"></div>
          <div class="skeleton sk-line sk-badge"></div>
          <div class="skeleton sk-line"></div>
          <div class="skeleton sk-line sk-short"></div>
          <div class="skeleton sk-line sk-short"></div>
        </div>`).join('')}
    </div>`;
}

function renderResults() {
  const { results, nextPageToken, meta } = discoveryState;
  if (results.length === 0) {
    discoveryResults.innerHTML = emptyState({
      iconName: 'search',
      title: 'No results returned for this search',
      message: 'Try a different category or neighbourhood, pick another quick-pick preset, or add the business manually below.',
      actionHtml: `<div class="flex gap-1 flex-wrap" style="justify-content:center">
        <a class="btn btn-primary" href="#manual">Add business manually</a>
        <button type="button" class="btn btn-secondary" id="empty-focus-search-btn">Change search</button>
      </div>`,
    });
    document.getElementById('empty-focus-search-btn')?.addEventListener('click', () => {
      dCategory.focus();
      discoveryForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return;
  }

  const list = filteredResults();
  const guideText = PRIORITY_GUIDE.map((g) => `${g.label}: ${g.description}`).join(' ');
  discoveryResults.innerHTML = `
    <div class="notice notice-info">
      ${icon('info')}
      <span><strong>Temporary results workspace.</strong> ${escapeHtml(meta?.attribution || 'Verify each business independently before adding it to the CRM.')} ${meta?.icp_applied ? 'Priority labels are based on your saved ICP profile.' : 'No ICP profile saved yet — results are shown unprioritised.'}</span>
    </div>
    <div class="results-toolbar-wrap" title="${escapeHtml(guideText)}">
      ${renderResultsToolbar(results.length, list.length)}
    </div>
    ${list.length === 0
      ? emptyState({
        iconName: 'search',
        title: 'No results match these card filters',
        message: 'Your search returned businesses, but none match the priority or website filters above.',
        actionHtml: '<button type="button" class="btn btn-secondary" id="empty-result-filter-clear">Clear result filters</button>',
      })
      : `<div class="results-grid">
          ${list.map((r) => resultCardHtml(r, results.indexOf(r))).join('')}
        </div>`}
    ${nextPageToken ? '<div class="mt-2 flex justify-between items-center gap-1 flex-wrap"><button type="button" class="btn btn-secondary" id="load-more-btn">Load more results</button><span class="small muted">Pagination uses the Google Places next-page token.</span></div>' : ''}
  `;
  bindResultControls();
  document.getElementById('empty-result-filter-clear')?.addEventListener('click', () => {
    discoveryState.filters = { priority: 'all', noWebsite: false, sort: 'priority' };
    renderResults();
  });
  discoveryResults.querySelectorAll('[data-add-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const result = results[Number(btn.dataset.addIndex)];
      if (result) openVerifyModal(result);
    });
  });
  discoveryResults.querySelectorAll('[data-manual-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const result = results[Number(btn.dataset.manualIndex)];
      if (result) prefillManualForm(result);
    });
  });
  document.getElementById('load-more-btn')?.addEventListener('click', loadMore);
}

function renderError(err, retryPayload) {
  const message = err?.message || 'Search failed.';
  const canRetry = Boolean(retryPayload) && err?.code !== 'DISCOVERY_NOT_CONFIGURED';
  discoveryError.innerHTML = `
    <div class="notice notice-danger">
      ${icon('alert')}
      <div>
        <strong>Search failed.</strong> ${escapeHtml(message)}
        ${canRetry ? '<div class="mt-1"><button type="button" class="btn btn-secondary btn-sm" id="discovery-retry-btn">' + icon('refresh') + ' Try again</button></div>' : ''}
      </div>
    </div>`;
  if (canRetry) {
    document.getElementById('discovery-retry-btn')?.addEventListener('click', () => runSearch({ payload: retryPayload }));
  }
}

function buildPayload() {
  const category = dCategory.value;
  const location = dLocation.value;
  return {
    category,
    location,
    custom_category: dCustomCategory.value.trim(),
    custom_location: dCustomLocation.value.trim(),
    page_token: null,
  };
}

async function runSearch({ pageToken = null, append = false, payload: suppliedPayload = null } = {}) {
  const payload = suppliedPayload
    ? { ...suppliedPayload, page_token: pageToken }
    : { ...buildPayload(), page_token: pageToken };

  document.querySelectorAll('#discovery-form .form-error').forEach((el) => { el.textContent = ''; el.classList.add('hidden'); });
  const errors = {};
  if (!append) {
    if (payload.category === 'Other' && !payload.custom_category) errors['d-custom-category'] = 'Enter a custom category term.';
    if (payload.location === 'Other' && !payload.custom_location) errors['d-custom-location'] = 'Enter a custom location.';
    if (Object.keys(errors).length > 0) {
      for (const [id, msg] of Object.entries(errors)) {
        const el = document.getElementById(`err-${id}`);
        if (el) { el.textContent = msg; el.classList.remove('hidden'); }
      }
      return;
    }
  }

  discoveryError.innerHTML = '';
  discoveryState.loading = true;
  discoveryResults.setAttribute('aria-busy', 'true');
  if (!append) {
    discoveryState.lastPayload = payload;
    renderLoading();
  }
  setButtonLoading(discoverySearchBtn, true, append ? 'Loading…' : 'Searching…');
  const loadMoreBtn = document.getElementById('load-more-btn');
  if (loadMoreBtn) setButtonLoading(loadMoreBtn, true, 'Loading…');
  try {
    const res = await api.post('/discovery/search', payload);
    const incoming = res.data.results || [];
    discoveryState.results = append ? [...discoveryState.results, ...incoming] : incoming;
    discoveryState.nextPageToken = res.data.next_page_token || null;
    discoveryState.meta = res.data;
    if (!append) {
      if (!discoveryState.pendingSavedFilters) {
        discoveryState.filters = { priority: 'all', noWebsite: false, sort: 'priority' };
      }
      discoveryState.pendingSavedFilters = null;
    }
    discoveryState.loading = false;
    renderResults();
    if (!append && discoveryState.activeSavedSearchId) {
      const savedId = discoveryState.activeSavedSearchId;
      api.post(`/discovery/searches/${savedId}/run`, { result_count: incoming.length })
        .then(() => loadSavedSearches())
        .catch(() => { /* Run counter is non-critical. */ });
    }
  } catch (err) {
    discoveryState.loading = false;
    if (!append) {
      discoveryState.results = [];
      discoveryState.nextPageToken = null;
      discoveryState.meta = null;
      discoveryState.pendingSavedFilters = null;
      discoveryResults.innerHTML = '';
    }
    renderError(err, append ? null : payload);
  } finally {
    discoveryResults.removeAttribute('aria-busy');
    setButtonLoading(discoverySearchBtn, false);
    if (loadMoreBtn) setButtonLoading(loadMoreBtn, false);
  }
}

async function loadMore() {
  if (!discoveryState.nextPageToken) return;
  await runSearch({ pageToken: discoveryState.nextPageToken, append: true, payload: discoveryState.lastPayload });
}

discoveryForm.addEventListener('submit', (e) => {
  e.preventDefault();
  discoveryState.activeSavedSearchId = null;
  renderSavedSearches();
  runSearch();
});

function prefillManualForm(result) {
  const meta = discoveryState.meta || {};
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value || '';
  };
  set('m-business_name', result.name);
  set('m-category', result.category || meta.category || '');
  set('m-area', meta.location || '');
  set('m-address', result.address);
  set('m-phone', result.phone);
  set('m-website_url', result.website_url);
  set('m-notes', result.maps_url ? `Found via Google Places: ${result.maps_url}` : 'Found via Google Places. Verify details independently.');
  showManualErrors({});
  document.getElementById('manual').scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('m-business_name')?.focus();
  toast('Business details copied to the manual form — review before saving.', 'info');
}

function modalLeadFieldsHtml(prefix, values) {
  return `
    <div class="form-row">
      <div class="form-group">
        <label for="${prefix}business_name">Business name <span class="req">*</span></label>
        <input class="input" id="${prefix}business_name" type="text" maxlength="200" value="${escapeHtml(values.business_name || '')}">
        <div class="form-error hidden" id="err-${prefix}business_name"></div>
      </div>
      <div class="form-group">
        <label for="${prefix}category">Category <span class="req">*</span></label>
        <input class="input" id="${prefix}category" type="text" maxlength="100" value="${escapeHtml(values.category || '')}">
        <div class="form-error hidden" id="err-${prefix}category"></div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label for="${prefix}area">Location / area <span class="req">*</span></label>
        <input class="input" id="${prefix}area" type="text" maxlength="100" value="${escapeHtml(values.area || '')}">
        <div class="form-error hidden" id="err-${prefix}area"></div>
      </div>
      <div class="form-group">
        <label for="${prefix}address">Address</label>
        <input class="input" id="${prefix}address" type="text" maxlength="300" value="${escapeHtml(values.address || '')}">
        <div class="form-error hidden" id="err-${prefix}address"></div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label for="${prefix}phone">Phone</label>
        <input class="input" id="${prefix}phone" type="tel" maxlength="40" value="${escapeHtml(values.phone || '')}">
        <div class="form-error hidden" id="err-${prefix}phone"></div>
      </div>
      <div class="form-group">
        <label for="${prefix}email">Email</label>
        <input class="input" id="${prefix}email" type="email" maxlength="254" value="${escapeHtml(values.email || '')}">
        <div class="form-error hidden" id="err-${prefix}email"></div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label for="${prefix}website_url">Website URL</label>
        <input class="input" id="${prefix}website_url" type="url" maxlength="500" value="${escapeHtml(values.website_url || '')}">
        <div class="form-error hidden" id="err-${prefix}website_url"></div>
      </div>
      <div class="form-group">
        <label for="${prefix}social_url">Social media URL</label>
        <input class="input" id="${prefix}social_url" type="url" maxlength="500" value="${escapeHtml(values.social_url || '')}">
        <div class="form-error hidden" id="err-${prefix}social_url"></div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label for="${prefix}source_url">Source URL</label>
        <input class="input" id="${prefix}source_url" type="url" maxlength="500" value="${escapeHtml(values.source_url || '')}">
        <div class="form-error hidden" id="err-${prefix}source_url"></div>
      </div>
      <div class="form-group">
        <label for="${prefix}website_status">Website status</label>
        <select class="select" id="${prefix}website_status">
          ${WEBSITE_STATUS_OPTIONS.map(([v, label]) => `<option value="${v}" ${values.website_status === v ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <div class="form-hint">Confirm the website yourself before marking it verified.</div>
      </div>
    </div>
    <div class="form-group">
      <label for="${prefix}notes">Research notes</label>
      <textarea class="textarea" id="${prefix}notes" maxlength="5000">${escapeHtml(values.notes || '')}</textarea>
    </div>`;
}

function collectModalLead(prefix, placeId) {
  const val = (id) => document.getElementById(`${prefix}${id}`)?.value.trim() || '';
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
    source_type: 'google_places',
    place_id: placeId,
  };
  return payload;
}

function openVerifyModal(result) {
  const meta = discoveryState.meta || {};
  const prefix = 'g-';
  const values = {
    business_name: result.name || '',
    category: result.category || meta.category || '',
    area: meta.location || '',
    address: result.address || '',
    phone: result.phone || '',
    email: '',
    website_url: result.website_url || '',
    social_url: '',
    source_url: result.maps_url || '',
    website_status: 'not_verified',
    notes: 'Discovered via Google Places search. I verified these details independently.',
  };
  const modal = openModal({
    title: 'Verify & add business to CRM',
    large: true,
    bodyHtml: `
      <div class="notice notice-info">${icon('info')}<span>Check and correct these details before saving. Only the Google Place ID reference is stored alongside the CRM record; nothing is copied automatically.</span></div>
      <div id="g-error"></div>
      <form id="g-lead-form" novalidate>${modalLeadFieldsHtml(prefix, values)}</form>
      <div id="g-duplicate-box" class="mt-2"></div>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="g-cancel-btn">Cancel</button>
      <button type="button" class="btn btn-primary" id="g-save-btn">Save to CRM</button>`,
  });

  const saveBtn = modal.overlay.querySelector('#g-save-btn');
  const errorBox = modal.overlay.querySelector('#g-error');
  const duplicateBox = modal.overlay.querySelector('#g-duplicate-box');
  modal.overlay.querySelector('#g-cancel-btn').addEventListener('click', modal.close);

  async function save(confirmDuplicate = false) {
    const payload = collectModalLead(prefix, result.place_id);
    const errors = validateLeadForm(payload);
    document.querySelectorAll('#g-lead-form .form-error').forEach((el) => { el.textContent = ''; el.classList.add('hidden'); });
    document.querySelectorAll('#g-lead-form .invalid').forEach((el) => el.classList.remove('invalid'));
    if (Object.keys(errors).length > 0) {
      for (const [field, msg] of Object.entries(errors)) {
        const errEl = document.getElementById(`err-${prefix}${field}`);
        if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
        const input = document.getElementById(`${prefix}${field}`);
        if (input) input.classList.add('invalid');
      }
      return;
    }
    payload.confirm_duplicate = confirmDuplicate;
    const activePreset = discoveryState.presets.find((p) => p.id === discoveryState.activePresetId);
    payload.source_preset_id = activePreset?.id || null;
    payload.source_query = meta.query || `${payload.category} in ${payload.area}, Kampala, Uganda`;
    payload.source_metadata = {
      preset_id: activePreset?.id || '',
      preset_name: activePreset?.name || '',
      query: meta.query || '',
      category: meta.category || payload.category,
      location: meta.location || payload.area,
      source_label: 'Google Places Text Search',
      captured_at: new Date().toISOString(),
    };
    errorBox.innerHTML = '';
    setButtonLoading(saveBtn, true, 'Saving…');
    try {
      const res = await api.post('/leads', payload);
      modal.close();
      if (result.place_id) discoveryState.savedPlaceIds.add(result.place_id);
      if (discoveryState.results.length > 0) renderResults();
      toast(`"${res.data.business_name}" saved to your CRM.`, 'success');
      updateNotificationBadge();
    } catch (err) {
      if (err.code === 'DUPLICATE_WARNING' && err.details?.duplicates) {
        duplicateBox.innerHTML = duplicateBoxHtml(err.details.duplicates, 'g-dup-confirm');
        modal.overlay.querySelector('#g-dup-confirm')?.addEventListener('click', () => {
          duplicateBox.innerHTML = '';
          save(true);
        });
      } else {
        if (err.details?.fields) {
          for (const [field, msg] of Object.entries(err.details.fields)) {
            const errEl = document.getElementById(`err-${prefix}${field}`);
            if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
          }
        }
        errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save lead.')}</span></div>`;
      }
    } finally {
      setButtonLoading(saveBtn, false);
    }
  }

  saveBtn.addEventListener('click', () => save(false));
}

// ---------------------------------------------------------------------------
// Manual add form
// ---------------------------------------------------------------------------
function collectManualLead() {
  const val = (id) => document.getElementById(id).value.trim();
  return {
    business_name: val('m-business_name'),
    category: val('m-category'),
    area: val('m-area'),
    address: val('m-address'),
    phone: val('m-phone'),
    email: val('m-email'),
    website_url: val('m-website_url'),
    social_url: val('m-social_url'),
    source_url: val('m-source_url'),
    website_status: val('m-website_status') || 'not_verified',
    notes: val('m-notes'),
    source_type: 'manual',
  };
}

function showManualErrors(errors) {
  document.querySelectorAll('#manual-lead-form .form-error').forEach((el) => { el.textContent = ''; el.classList.add('hidden'); });
  document.querySelectorAll('#manual-lead-form .invalid').forEach((el) => el.classList.remove('invalid'));
  for (const [field, msg] of Object.entries(errors || {})) {
    const errEl = document.getElementById(`err-m-${field}`);
    if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
    const input = document.getElementById(`m-${field}`);
    if (input) input.classList.add('invalid');
  }
}

async function submitManual(confirmDuplicate = false) {
  const payload = collectManualLead();
  payload.confirm_duplicate = confirmDuplicate;
  const errors = validateLeadForm(payload);
  if (Object.keys(errors).length > 0) {
    showManualErrors(errors);
    return;
  }
  showManualErrors({});
  manualError.innerHTML = '';
  if (!confirmDuplicate) manualDuplicateBox.innerHTML = '';
  setButtonLoading(manualSaveBtn, true, 'Saving…');
  try {
    const res = await api.post('/leads', payload);
    manualForm.reset();
    manualDuplicateBox.innerHTML = '';
    manualError.innerHTML = `<div class="notice notice-success">${icon('check')}<span><strong>${escapeHtml(res.data.business_name)}</strong> was saved to your CRM. <a href="/lead-details.html?id=${encodeURIComponent(res.data.id)}">Open lead profile</a></span></div>`;
    toast('Lead saved.', 'success');
    updateNotificationBadge();
  } catch (err) {
    if (err.code === 'DUPLICATE_WARNING' && err.details?.duplicates) {
      manualDuplicateBox.innerHTML = duplicateBoxHtml(err.details.duplicates, 'manual-dup-confirm');
      document.getElementById('manual-dup-confirm')?.addEventListener('click', () => {
        manualDuplicateBox.innerHTML = '';
        submitManual(true);
      });
    } else {
      if (err.details?.fields) showManualErrors(err.details.fields);
      manualError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not save lead.')}</span></div>`;
    }
  } finally {
    setButtonLoading(manualSaveBtn, false);
  }
}

manualForm.addEventListener('submit', (e) => {
  e.preventDefault();
  submitManual(false);
});

manualForm.addEventListener('reset', () => {
  showManualErrors({});
  manualDuplicateBox.innerHTML = '';
  manualError.innerHTML = '';
});

// ---------------------------------------------------------------------------
// Saved discovery searches (GET/POST/PATCH/DELETE /api/discovery/searches)
// ---------------------------------------------------------------------------
async function loadSavedSearches() {
  try {
    const res = await api.get('/discovery/searches');
    discoveryState.savedSearches = Array.isArray(res.data) ? res.data : [];
    savedSearchesError.innerHTML = '';
    renderSavedSearches();
  } catch (err) {
    savedSearchesError.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not load saved searches: ${escapeHtml(err.message || 'unknown error')}</span></div>`;
  }
}

function renderSavedSearches() {
  const searches = [...discoveryState.savedSearches].sort((a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned)));
  if (searches.length === 0) {
    savedSearchesList.innerHTML = '<p class="small muted mb-0">No saved searches yet. Run or configure a search above, give it a name and save it here.</p>';
    return;
  }
  savedSearchesList.innerHTML = searches.map((s) => {
    const active = s.id === discoveryState.activeSavedSearchId;
    const lastRun = s.last_run_at
      ? `Last run ${new Date(s.last_run_at).toLocaleDateString()}${s.last_result_count !== null && s.last_result_count !== undefined ? ` · ${s.last_result_count} results` : ''}`
      : 'Not run yet';
    return `
      <div class="saved-search-item ${active ? 'active' : ''}" data-saved-id="${escapeHtml(s.id)}">
        <div class="saved-search-main">
          <div class="saved-search-name">${s.is_pinned ? icon('star') : ''} ${escapeHtml(s.name)}</div>
          <div class="saved-search-meta">${escapeHtml(s.category)} · ${escapeHtml(s.location)} · ${escapeHtml(lastRun)}</div>
        </div>
        <div class="saved-search-actions">
          <button type="button" class="btn btn-primary btn-sm" data-saved-run="${escapeHtml(s.id)}">${icon('search')} Run</button>
          <button type="button" class="btn btn-ghost btn-sm" data-saved-pin="${escapeHtml(s.id)}" title="${s.is_pinned ? 'Unpin saved search' : 'Pin saved search'}">${icon('star')} ${s.is_pinned ? 'Unpin' : 'Pin'}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-saved-delete="${escapeHtml(s.id)}" title="Delete saved search" style="color:var(--danger)">${icon('trash')}</button>
        </div>
      </div>`;
  }).join('');
  savedSearchesList.querySelectorAll('[data-saved-run]').forEach((btn) => {
    btn.addEventListener('click', () => applySavedSearch(btn.dataset.savedRun));
  });
  savedSearchesList.querySelectorAll('[data-saved-pin]').forEach((btn) => {
    btn.addEventListener('click', () => toggleSavedSearchPin(btn.dataset.savedPin));
  });
  savedSearchesList.querySelectorAll('[data-saved-delete]').forEach((btn) => {
    btn.addEventListener('click', () => deleteSavedSearch(btn.dataset.savedDelete));
  });
}

function applySavedSearch(id) {
  if (!discoveryEnabled) return;
  const search = discoveryState.savedSearches.find((s) => s.id === id);
  if (!search) return;
  discoveryState.activeSavedSearchId = search.id;
  const matchingPreset = discoveryState.presets.find((p) => p.id === search.preset_id)
    || discoveryState.presets.find((p) => p.category === search.category && p.location === search.location);
  discoveryState.activePresetId = matchingPreset?.id || null;
  setFormSelection(search.category, search.location);
  const f = search.filters && typeof search.filters === 'object' ? search.filters : {};
  discoveryState.pendingSavedFilters = {
    priority: ['all', 'high', 'medium', 'low', 'unprioritized'].includes(f.priority) ? f.priority : 'all',
    noWebsite: Boolean(f.no_website),
    sort: ['priority', 'rating', 'name'].includes(f.sort) ? f.sort : 'priority',
  };
  discoveryState.filters = { ...discoveryState.pendingSavedFilters };
  syncPresetUi();
  renderSavedSearches();
  document.getElementById('discovery').scrollIntoView({ behavior: 'smooth', block: 'start' });
  runSearch();
}

async function toggleSavedSearchPin(id) {
  const search = discoveryState.savedSearches.find((s) => s.id === id);
  if (!search) return;
  try {
    await api.patch(`/discovery/searches/${id}`, { is_pinned: !search.is_pinned });
    search.is_pinned = !search.is_pinned;
    renderSavedSearches();
    toast(search.is_pinned ? 'Saved search pinned.' : 'Saved search unpinned.', 'success');
  } catch (err) {
    toast(err.message || 'Could not update saved search.', 'error');
  }
}

async function deleteSavedSearch(id) {
  const search = discoveryState.savedSearches.find((s) => s.id === id);
  if (!search) return;
  const ok = await confirmAction({
    title: 'Delete saved search',
    message: `Delete the saved search "${search.name}"? Your CRM leads are not affected.`,
    confirmLabel: 'Delete search',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.delete(`/discovery/searches/${id}`);
    discoveryState.savedSearches = discoveryState.savedSearches.filter((s) => s.id !== id);
    if (discoveryState.activeSavedSearchId === id) discoveryState.activeSavedSearchId = null;
    renderSavedSearches();
    toast('Saved search deleted.', 'success');
  } catch (err) {
    toast(err.message || 'Could not delete saved search.', 'error');
  }
}

saveSearchForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = saveSearchName.value.trim();
  const errEl = document.getElementById('err-save-search-name');
  errEl.textContent = '';
  errEl.classList.add('hidden');
  saveSearchName.classList.remove('invalid');
  if (name.length < 2) {
    errEl.textContent = 'Give this search a name (at least 2 characters).';
    errEl.classList.remove('hidden');
    saveSearchName.classList.add('invalid');
    saveSearchName.focus();
    return;
  }
  const rawCategory = dCategory.value === 'Other' ? dCustomCategory.value.trim() : dCategory.value;
  const rawLocation = dLocation.value === 'Other' ? dCustomLocation.value.trim() : dLocation.value;
  if (!rawCategory || !rawLocation) {
    toast('Choose a category and location before saving the search.', 'warning');
    return;
  }
  const activePreset = discoveryState.presets.find((p) => p.id === discoveryState.activePresetId);
  const query = activePreset?.query || `${rawCategory} in ${rawLocation}, Kampala, Uganda`;
  setButtonLoading(saveSearchBtn, true, 'Saving…');
  try {
    await api.post('/discovery/searches', {
      name,
      category: rawCategory,
      location: rawLocation,
      query,
      preset_id: activePreset?.id || null,
      filters: {
        priority: discoveryState.filters.priority,
        no_website: discoveryState.filters.noWebsite,
        sort: discoveryState.filters.sort,
      },
      is_pinned: false,
    });
    saveSearchName.value = '';
    toast('Search saved.', 'success');
    await loadSavedSearches();
  } catch (err) {
    if (err.details?.fields?.name) {
      errEl.textContent = err.details.fields.name;
      errEl.classList.remove('hidden');
      saveSearchName.classList.add('invalid');
    }
    toast(err.message || 'Could not save search.', 'error');
  } finally {
    setButtonLoading(saveSearchBtn, false);
  }
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
async function init() {
  fillSelect(dCategory, CATEGORIES);
  fillSelect(dLocation, LOCATIONS);
  fillDatalist('category-list', CATEGORIES);
  fillDatalist('location-list', LOCATIONS);
  syncCustomFields();
  discoveryState.presets = normalizePresets(FALLBACK_PRESETS);
  renderQualificationGuide();
  renderPresets();

  try {
    await initShell({ title: 'Discover Businesses', subtitle: 'Google Places search and manual lead entry', active: 'discover' });
  } catch (err) {
    discoveryError.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not initialise the app.')}</span></div>`;
    return;
  }

  try {
    const presetsRes = await api.get('/discovery/presets');
    if (Array.isArray(presetsRes.data?.presets) && presetsRes.data.presets.length > 0) {
      discoveryState.presets = normalizePresets(presetsRes.data.presets);
    }
    discoveryState.qualificationCriteria = Array.isArray(presetsRes.data?.qualification_criteria)
      ? presetsRes.data.qualification_criteria : [];
    renderQualificationGuide();
    renderPresets();
  } catch {
    // Keep the local fallback presets if the presets API is unavailable.
  }
  loadSavedSearches();

  try {
    const statusRes = await api.get('/discovery/status');
    discoveryEnabled = Boolean(statusRes.data?.configured);
    if (discoveryEnabled) {
      discoveryBadge.textContent = 'Configured';
      discoveryBadge.className = 'badge badge-success';
    } else {
      discoveryBadge.textContent = 'Not configured';
      discoveryBadge.className = 'badge badge-warning';
      discoverySetup.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span><strong>Google Places discovery is not set up yet.</strong> ${escapeHtml(statusRes.data?.message || 'Set GOOGLE_PLACES_API_KEY on the server to enable it.')} You can still add leads manually below or import a CSV.</span></div>`;
      discoverySearchBtn.disabled = true;
      discoveryForm.querySelectorAll('select, input').forEach((el) => { el.disabled = true; });
      presetGrid.querySelectorAll('button').forEach((btn) => { btn.disabled = true; });
    }
  } catch (err) {
    discoveryBadge.textContent = 'Unavailable';
    discoveryBadge.className = 'badge badge-danger';
    discoverySetup.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not check discovery status: ${escapeHtml(err.message)}. Manual entry and CSV import still work.</span></div>`;
    discoverySearchBtn.disabled = true;
    presetGrid.querySelectorAll('button').forEach((btn) => { btn.disabled = true; });
  }

  // Multi-source discovery (agent runs, web queries, directory importer, bookmarklet)
  initMultiSource().catch(() => { /* Sections degrade gracefully on their own. */ });
}

init();
