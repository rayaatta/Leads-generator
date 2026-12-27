import { api, queryString } from './api.js';
import {
  classificationLabel,
  confirmAction,
  debounce,
  emptyState,
  errorState,
  escapeHtml,
  formatDate,
  formatDateTime,
  icon,
  initShell,
  scorePill,
  stageBadge,
  toast,
  websiteStatusBadge,
} from './ui.js';
import { intentBadge, whyMatchedHtml, notAFitReasonHtml } from './intent.js';
import { sourceTypeLabel } from './signals-api.js';

const STAGES = [
  'New', 'Researching', 'Ready to Contact', 'Contacted', 'Responded',
  'Interested', 'Proposal Sent', 'Won', 'Lost', 'Do Not Contact',
];

// Quick filters map directly onto parameters supported by GET /api/leads.
const QUICK_FILTERS = [
  {
    id: 'all',
    label: 'All active',
    apply: () => ({ stage: '', category: '', opportunity: '', archived: 'active', sort: 'created_at', order: 'desc' }),
    matches: (s) => !s.stage && !s.category && !s.opportunity && s.archived === 'active',
  },
  {
    id: 'high',
    label: 'High website opportunity',
    apply: () => ({ stage: '', category: '', opportunity: 'high', archived: 'active', sort: 'score', order: 'desc' }),
    matches: (s) => s.opportunity === 'high' && !s.stage && s.archived === 'active',
  },
  {
    id: 'new-high',
    label: 'New & high website opportunity',
    apply: () => ({ stage: 'New', category: '', opportunity: 'high', archived: 'active', sort: 'score', order: 'desc' }),
    matches: (s) => s.stage === 'New' && s.opportunity === 'high' && s.archived === 'active',
  },
  {
    id: 'ready',
    label: 'Ready to contact',
    apply: () => ({ stage: 'Ready to Contact', category: '', opportunity: '', archived: 'active', sort: 'created_at', order: 'desc' }),
    matches: (s) => s.stage === 'Ready to Contact' && s.archived === 'active',
  },
  {
    id: 'contacted',
    label: 'Contacted',
    apply: () => ({ stage: 'Contacted', category: '', opportunity: '', archived: 'active', sort: 'created_at', order: 'desc' }),
    matches: (s) => s.stage === 'Contacted' && s.archived === 'active',
  },
  {
    id: 'proposal',
    label: 'Proposal sent',
    apply: () => ({ stage: 'Proposal Sent', category: '', opportunity: '', archived: 'active', sort: 'created_at', order: 'desc' }),
    matches: (s) => s.stage === 'Proposal Sent' && s.archived === 'active',
  },
];

const state = {
  page: 1,
  pageSize: 10,
  search: '',
  stage: '',
  category: '',
  opportunity: '',
  archived: 'active',
  sort: 'created_at',
  order: 'desc',
};

const els = {
  search: document.getElementById('leads-search'),
  stage: document.getElementById('filter-stage'),
  category: document.getElementById('filter-category'),
  opportunity: document.getElementById('filter-opportunity'),
  archived: document.getElementById('filter-archived'),
  clear: document.getElementById('clear-filters-btn'),
  quickFilters: document.getElementById('lead-quick-filters'),
  activeFilters: document.getElementById('leads-active-filters'),
  tableWrap: document.getElementById('leads-table-wrap'),
  pagination: document.getElementById('leads-pagination'),
  error: document.getElementById('leads-error'),
};

let requestSeq = 0;

function fillStageFilter() {
  els.stage.innerHTML = '<option value="">All stages</option>'
    + STAGES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
}

async function loadCategoryOptions() {
  try {
    const res = await api.get('/leads?page_size=100&sort=business_name&order=asc');
    const cats = [...new Set((res.data || []).map((l) => l.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const current = state.category;
    els.category.innerHTML = '<option value="">All categories</option>'
      + cats.map((c) => `<option value="${escapeHtml(c)}" ${c === current ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
  } catch {
    // Non-critical: filter simply stays at "All categories".
  }
}

function sourceBadge(lead) {
  const map = {
    google_places: { label: 'Google Maps', cls: 'badge-info' },
    find_ug: { label: 'Find.ug directory', cls: 'badge-teal' },
    nhfr_facilities: { label: 'MoH NHFR facilities', cls: 'badge-teal' },
    licensing_lists: { label: 'Licensing / association lists', cls: 'badge-teal' },
    professional_registers: { label: 'Professional registers', cls: 'badge-teal' },
    jiji_ug: { label: 'Jiji classifieds / local news', cls: 'badge-teal' },
    web_search: { label: 'Web search', cls: 'badge-info' },
    uganda_directory: { label: 'Uganda directory', cls: 'badge-teal' },
    rss_intent: { label: 'RSS / intent feed', cls: 'badge-info' },
    quick_capture: { label: 'Quick-Capture', cls: 'badge-teal' },
    csv: { label: 'CSV import', cls: 'badge-outline' },
    manual: { label: 'Manual', cls: 'badge-outline' },
  };
  const meta = map[lead.source_type] || { label: lead.source_type ? sourceTypeLabel(lead.source_type) : 'Unknown', cls: 'badge-outline' };
  const detail = [
    lead.source_query ? `Query: ${lead.source_query}` : '',
    lead.source_metadata?.preset_name ? `Preset: ${lead.source_metadata.preset_name}` : '',
  ].filter(Boolean).join(' · ');
  const title = detail ? `Lead source — ${detail}` : 'Lead source';
  return `<span class="badge ${meta.cls} source-badge" title="${escapeHtml(title)}">${icon('globe')} ${escapeHtml(meta.label)}</span>`;
}

function priorityLabel(score) {
  if (score === null || score === undefined) return '<span class="lead-priority-label muted">Not scored</span>';
  const label = classificationLabel(Number(score));
  const cls = label === 'High' ? 'is-high' : label === 'Medium' ? 'is-medium' : 'is-low';
  return `<span class="lead-priority-label ${cls}">${escapeHtml(label)} priority</span>`;
}

function salesPriority(lead) {
  const intel = lead.sales_intelligence;
  const score = Number.isFinite(Number(intel?.service_opportunity_score))
    ? Number(intel.service_opportunity_score) : Number(intel?.overall_score);
  if (!intel || !Number.isFinite(score)) {
    return '<span class="badge badge-outline" title="Sales intelligence has not been computed yet">Not scored</span>';
  }
  const tier = intel.service_opportunity_tier || intel.priority_tier;
  const labels = {
    pursue: { label: 'Pursue', cls: 'badge-success' },
    strong_fit: { label: 'Strong fit', cls: 'badge-info' },
    research: { label: 'Research', cls: 'badge-warning' },
    low_fit: { label: 'Low fit', cls: 'badge-outline' },
    suppressed: { label: 'Suppressed', cls: 'badge-danger' },
    priority: { label: 'Priority', cls: 'badge-success' },
    strong: { label: 'Strong', cls: 'badge-info' },
    develop: { label: 'Develop', cls: 'badge-warning' },
  };
  const meta = labels[tier] || labels.research;
  const confidence = intel.confidence ? ` · ${intel.confidence} evidence confidence` : '';
  const title = `${score}/100 service opportunity${confidence}. Buying intent is scored separately; this is not a purchase probability.`;
  return `<span class="sales-priority-cell" title="${escapeHtml(title)}"><span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span><strong>${score}/100</strong><span class="small muted">Service fit</span></span>`;
}

function qualificationBadge(lead) {
  const status = lead.qualification_status || 'unreviewed';
  const map = {
    likely_needs_website: { label: 'Likely needs website', cls: 'qual-likely' },
    needs_review: { label: 'Needs review', cls: 'qual-review' },
    unlikely: { label: 'Unlikely', cls: 'qual-unlikely' },
    unreviewed: { label: 'Unreviewed', cls: 'qual-unreviewed' },
  };
  const meta = map[status] || map.unreviewed;
  const score = lead.qualification_score !== null && lead.qualification_score !== undefined
    ? ` — qualification score ${lead.qualification_score}/100 (server-computed)` : '';
  return `<span class="qual-badge ${meta.cls}" title="Qualification${escapeHtml(score)}">${escapeHtml(meta.label)}</span>`;
}

function renderQuickFilters() {
  els.quickFilters.innerHTML = QUICK_FILTERS.map((f) => {
    const active = f.matches(state);
    return `<button type="button" class="quick-filter-chip ${active ? 'active' : ''}" data-quick-id="${f.id}" aria-pressed="${active}">${escapeHtml(f.label)}</button>`;
  }).join('');
  els.quickFilters.querySelectorAll('[data-quick-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filter = QUICK_FILTERS.find((f) => f.id === btn.dataset.quickId);
      if (!filter) return;
      Object.assign(state, filter.apply());
      state.page = 1;
      els.stage.value = state.stage;
      els.category.value = state.category;
      els.opportunity.value = state.opportunity;
      els.archived.value = state.archived;
      loadLeads();
    });
  });
}

function activeFilterList() {
  const chips = [];
  if (state.search) chips.push({ key: 'search', label: `Search: “${state.search}”` });
  if (state.stage) chips.push({ key: 'stage', label: `Stage: ${state.stage}` });
  if (state.category) chips.push({ key: 'category', label: `Category: ${state.category}` });
  if (state.opportunity) chips.push({ key: 'opportunity', label: `Opportunity: ${state.opportunity}` });
  if (state.archived !== 'active') chips.push({ key: 'archived', label: state.archived === 'only' ? 'Archived only' : 'Active + archived' });
  return chips;
}

function renderActiveFilters() {
  const chips = activeFilterList();
  if (chips.length === 0) {
    els.activeFilters.innerHTML = '<span class="small muted">Showing all active leads. Use a quick filter or refine with the controls below.</span>';
    return;
  }
  els.activeFilters.innerHTML = `
    <span class="small muted">Active filters:</span>
    ${chips.map((c) => `<button type="button" class="filter-chip" data-remove-filter="${c.key}" title="Remove this filter">${escapeHtml(c.label)} <span aria-hidden="true">×</span></button>`).join('')}
    <button type="button" class="btn-link small" id="active-clear-all-btn">Clear all</button>`;
  els.activeFilters.querySelectorAll('[data-remove-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.removeFilter;
      if (key === 'search') { state.search = ''; els.search.value = ''; }
      else if (key === 'stage') { state.stage = ''; els.stage.value = ''; }
      else if (key === 'category') { state.category = ''; els.category.value = ''; }
      else if (key === 'opportunity') { state.opportunity = ''; els.opportunity.value = ''; }
      else if (key === 'archived') { state.archived = 'active'; els.archived.value = 'active'; }
      state.page = 1;
      loadLeads();
    });
  });
  document.getElementById('active-clear-all-btn')?.addEventListener('click', clearFilters);
}

function sortHeader(label, key) {
  const active = state.sort === key;
  const arrow = active ? (state.order === 'asc' ? ' ↑' : ' ↓') : '';
  return `<th class="sortable" data-sort="${key}" title="Sort by ${escapeHtml(label)}">${escapeHtml(label)}${arrow}</th>`;
}

function renderLoadingRows() {
  els.tableWrap.innerHTML = `
    <div class="loading-block" role="status" aria-live="polite">
      <div class="spinner"></div>
      <div class="mt-1">Loading leads…</div>
    </div>
    <div class="table-skeleton" aria-hidden="true">
      ${Array.from({ length: 5 }).map(() => `
        <div class="skeleton-row">
          <div class="skeleton sk-line sk-short"></div>
          <div class="skeleton sk-line sk-badge"></div>
          <div class="skeleton sk-line sk-short"></div>
          <div class="skeleton sk-line sk-badge"></div>
          <div class="skeleton sk-line sk-short"></div>
          <div class="skeleton sk-line sk-badge"></div>
        </div>`).join('')}
    </div>`;
}

function renderRows(rows) {
  if (rows.length === 0) {
    const hasFilters = state.search || state.stage || state.category || state.opportunity || state.archived !== 'active';
    els.tableWrap.innerHTML = hasFilters
      ? emptyState({
        iconName: 'search',
        title: 'No leads match these filters',
        message: 'Try changing or clearing the search and filters, or switch to a different quick filter.',
        actionHtml: '<button type="button" class="btn btn-secondary" id="empty-clear-btn">Clear filters</button>',
      })
      : emptyState({
        iconName: 'users',
        title: 'No leads yet',
        message: 'Add your first lead manually, import a CSV file, or discover businesses with Google Places.',
        actionHtml: `<div class="flex gap-1" style="justify-content:center;flex-wrap:wrap">
          <a class="btn btn-primary" href="/discover.html">Discover businesses</a>
          <a class="btn btn-secondary" href="/discover.html#manual">Add lead manually</a>
          <a class="btn btn-secondary" href="/imports.html">Import CSV</a>
        </div>`,
      });
    document.getElementById('empty-clear-btn')?.addEventListener('click', clearFilters);
    return;
  }

  els.tableWrap.innerHTML = `
    <table class="table">
      <thead>
        <tr>
          ${sortHeader('Business', 'business_name')}
          <th>Category</th>
          <th>Location</th>
          <th>Source</th>
          <th>Website status</th>
          <th>Intent</th>
          <th>Qualification</th>
          <th>Sales priority</th>
          ${sortHeader('Website opportunity', 'score')}
          ${sortHeader('Stage', 'stage')}
          <th>Last contact</th>
          <th>Next follow-up</th>
          <th class="text-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((lead) => `
          <tr>
            <td>
              <div class="cell-main">
                <a href="/lead-details.html?id=${encodeURIComponent(lead.id)}">${escapeHtml(lead.business_name)}</a>
                ${lead.archived_at ? '<span class="badge badge-outline" style="margin-left:4px">Archived</span>' : ''}
                ${lead.do_not_contact ? '<span class="badge badge-danger" style="margin-left:4px">DNC</span>' : ''}
              </div>
              <div class="cell-sub">${escapeHtml(lead.phone || lead.email || 'No contact details yet')}</div>
              ${lead.not_a_fit_reason ? `<div class="cell-sub">${notAFitReasonHtml(lead)}</div>` : ''}
            </td>
            <td>${escapeHtml(lead.category || '—')}</td>
            <td>${escapeHtml(lead.area || '—')}</td>
            <td>${sourceBadge(lead)}</td>
            <td>${websiteStatusBadge(lead.website_status)}</td>
            <td>
              <div class="intent-cell">
                ${intentBadge(lead) || '<span class="muted small">—</span>'}
                ${whyMatchedHtml(lead)}
              </div>
            </td>
            <td>${qualificationBadge(lead)}</td>
            <td>${salesPriority(lead)}</td>
            <td>
              <div class="score-cell">
                ${scorePill(lead.opportunity_score)}
                ${priorityLabel(lead.opportunity_score)}
              </div>
            </td>
            <td>${stageBadge(lead.stage)}</td>
            <td class="nowrap">${lead.last_contact_at ? escapeHtml(formatDate(lead.last_contact_at)) : '<span class="muted">Never</span>'}</td>
            <td class="nowrap">${lead.next_follow_up ? escapeHtml(formatDateTime(lead.next_follow_up)) : '<span class="muted">—</span>'}</td>
            <td>
              <div class="actions-cell">
                <a class="btn btn-ghost btn-sm" href="/lead-details.html?id=${encodeURIComponent(lead.id)}">View</a>
                ${lead.archived_at
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-action="restore" data-id="${escapeHtml(lead.id)}">Restore</button>`
                  : `<button type="button" class="btn btn-ghost btn-sm" data-action="archive" data-id="${escapeHtml(lead.id)}" title="Archive lead">${icon('archive')} Archive</button>`}
                <button type="button" class="btn btn-ghost btn-sm" data-action="delete" data-id="${escapeHtml(lead.id)}" data-name="${escapeHtml(lead.business_name)}" title="Delete lead" style="color:var(--danger)">${icon('trash')}</button>
              </div>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;

  els.tableWrap.querySelectorAll('th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sort === key) state.order = state.order === 'asc' ? 'desc' : 'asc';
      else { state.sort = key; state.order = key === 'business_name' ? 'asc' : 'desc'; }
      state.page = 1;
      loadLeads();
    });
  });

  els.tableWrap.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => handleAction(btn.dataset.action, btn.dataset.id, btn.dataset.name));
  });
}

function renderPagination(pagination) {
  if (!pagination || pagination.total === 0) {
    els.pagination.innerHTML = '';
    return;
  }
  const { page, pageSize, total, totalPages } = pagination;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  els.pagination.innerHTML = `
    <span>Showing <strong>${start}–${end}</strong> of <strong>${total}</strong> lead${total === 1 ? '' : 's'}</span>
    <div class="pagination-controls">
      <label class="small" for="page-size-select">Per page</label>
      <select class="select" id="page-size-select" style="padding:5px 26px 5px 8px;width:auto">
        ${[10, 25, 50].map((n) => `<option value="${n}" ${n === pageSize ? 'selected' : ''}>${n}</option>`).join('')}
      </select>
      <button type="button" class="btn btn-secondary btn-sm" id="prev-page-btn" ${page <= 1 ? 'disabled' : ''}>Previous</button>
      <span>Page ${page} of ${totalPages}</span>
      <button type="button" class="btn btn-secondary btn-sm" id="next-page-btn" ${page >= totalPages ? 'disabled' : ''}>Next</button>
    </div>`;
  document.getElementById('prev-page-btn')?.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; loadLeads(); } });
  document.getElementById('next-page-btn')?.addEventListener('click', () => { if (state.page < totalPages) { state.page += 1; loadLeads(); } });
  document.getElementById('page-size-select')?.addEventListener('change', (e) => {
    state.pageSize = Number(e.target.value) || 10;
    state.page = 1;
    loadLeads();
  });
}

async function loadLeads() {
  const seq = ++requestSeq;
  els.error.innerHTML = '';
  renderQuickFilters();
  renderActiveFilters();
  if (els.tableWrap.querySelector('table') === null) renderLoadingRows();
  els.tableWrap.setAttribute('aria-busy', 'true');
  const params = {
    page: state.page,
    page_size: state.pageSize,
    search: state.search,
    stage: state.stage,
    category: state.category,
    opportunity: state.opportunity,
    archived: state.archived,
    sort: state.sort,
    order: state.order,
  };
  try {
    const res = await api.get(`/leads${queryString(params)}`);
    if (seq !== requestSeq) return;
    renderRows(res.data || []);
    renderPagination(res.pagination);
  } catch (err) {
    if (seq !== requestSeq) return;
    els.tableWrap.innerHTML = '';
    els.pagination.innerHTML = '';
    els.error.innerHTML = errorState(err.message || 'Could not load leads.', 'retry-leads');
    document.getElementById('retry-leads')?.addEventListener('click', loadLeads);
  } finally {
    if (seq === requestSeq) els.tableWrap.removeAttribute('aria-busy');
  }
}

async function handleAction(action, id, name) {
  if (action === 'archive') {
    const ok = await confirmAction({
      title: 'Archive lead',
      message: `Archive "${name}"? It will be hidden from the active list but all data and history are kept.`,
      confirmLabel: 'Archive lead',
    });
    if (!ok) return;
    try {
      await api.post(`/leads/${id}/archive`);
      toast(`"${name}" archived.`, 'success');
      loadLeads();
      loadCategoryOptions();
    } catch (err) {
      toast(err.message || 'Could not archive lead.', 'error');
    }
  } else if (action === 'restore') {
    try {
      await api.post(`/leads/${id}/restore`);
      toast(`"${name}" restored.`, 'success');
      loadLeads();
      loadCategoryOptions();
    } catch (err) {
      toast(err.message || 'Could not restore lead.', 'error');
    }
  } else if (action === 'delete') {
    const ok = await confirmAction({
      title: 'Delete lead permanently',
      message: `Permanently delete "${name}" and all of its activities, follow-ups and score history? This cannot be undone. Consider archiving instead.`,
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/leads/${id}`);
      toast(`"${name}" deleted.`, 'success');
      loadLeads();
      loadCategoryOptions();
    } catch (err) {
      toast(err.message || 'Could not delete lead.', 'error');
    }
  }
}

function clearFilters() {
  state.search = '';
  state.stage = '';
  state.category = '';
  state.opportunity = '';
  state.archived = 'active';
  state.sort = 'created_at';
  state.order = 'desc';
  state.page = 1;
  els.search.value = '';
  els.stage.value = '';
  els.category.value = '';
  els.opportunity.value = '';
  els.archived.value = 'active';
  loadLeads();
}

function bindFilters() {
  els.search.addEventListener('input', debounce(() => {
    state.search = els.search.value.trim();
    state.page = 1;
    loadLeads();
  }, 320));
  els.stage.addEventListener('change', () => { state.stage = els.stage.value; state.page = 1; loadLeads(); });
  els.category.addEventListener('change', () => { state.category = els.category.value; state.page = 1; loadLeads(); });
  els.opportunity.addEventListener('change', () => { state.opportunity = els.opportunity.value; state.page = 1; loadLeads(); });
  els.archived.addEventListener('change', () => { state.archived = els.archived.value; state.page = 1; loadLeads(); });
  els.clear.addEventListener('click', clearFilters);
}

async function init() {
  fillStageFilter();
  bindFilters();
  try {
    await initShell({ title: 'My Leads', subtitle: 'CRM lead list', active: 'leads' });
  } catch (err) {
    els.error.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  loadCategoryOptions();
  loadLeads();
}

init();
