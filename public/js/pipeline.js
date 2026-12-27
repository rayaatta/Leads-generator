import { api } from './api.js';
import {
  emptyState,
  errorState,
  escapeHtml,
  formatDateTime,
  icon,
  initShell,
  scorePill,
  toast,
} from './ui.js';

const STAGES = [
  'New', 'Researching', 'Ready to Contact', 'Contacted', 'Interested', 'Proposal Sent', 'Won', 'Lost',
];
const board = document.getElementById('kanban-board');
const errorBox = document.getElementById('pipeline-error');
const noticeBox = document.getElementById('pipeline-notice');

let leads = [];
let draggedId = null;

async function fetchActiveLeads() {
  const all = [];
  let page = 1;
  let totalPages = 1;
  do {
    const res = await api.get(`/leads?page=${page}&page_size=100&archived=active&sort=score&order=desc`);
    all.push(...(res.data || []));
    totalPages = res.pagination?.totalPages || 1;
    page += 1;
  } while (page <= totalPages);
  return all;
}

function cardHtml(lead) {
  return `
    <article class="kanban-card" draggable="true" data-lead-id="${escapeHtml(lead.id)}" data-stage="${escapeHtml(lead.stage)}">
      <div class="flex justify-between items-start gap-1">
        <a class="kanban-card-name" href="/lead-details.html?id=${encodeURIComponent(lead.id)}">${escapeHtml(lead.business_name)}</a>
        ${scorePill(lead.opportunity_score)}
      </div>
      <div class="kanban-card-meta">
        <span>${escapeHtml(lead.category || '—')}</span>
        <span>${escapeHtml(lead.area || '')}</span>
      </div>
      <div class="kanban-card-meta">
        <span>${lead.next_follow_up ? `Follow-up: ${escapeHtml(formatDateTime(lead.next_follow_up))}` : 'No follow-up'}</span>
      </div>
      <div class="kanban-card-meta">
        <span>${lead.last_contact_at ? `Last contact: ${escapeHtml(formatDateTime(lead.last_contact_at))}` : 'No contact yet'}</span>
      </div>
      <div class="kanban-card-foot">
        <select class="select" data-move-select="${escapeHtml(lead.id)}" aria-label="Move ${escapeHtml(lead.business_name)} to stage" style="padding:4px 24px 4px 7px;font-size:0.74rem;width:auto">
          ${STAGES.map((s) => `<option value="${escapeHtml(s)}" ${s === lead.stage ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
        </select>
        <a class="btn btn-ghost btn-sm" href="/lead-details.html?id=${encodeURIComponent(lead.id)}">Open</a>
      </div>
    </article>`;
}

function renderBoard() {
  const dncCount = leads.filter((l) => l.stage === 'Do Not Contact').length;
  noticeBox.innerHTML = dncCount > 0
    ? `<div class="notice notice-warning">${icon('alert')}<span>${dncCount} lead${dncCount === 1 ? '' : 's'} marked <strong>Do Not Contact</strong> ${dncCount === 1 ? 'is' : 'are'} hidden from this board. Manage them from <a href="/leads.html">My Leads</a>.</span></div>`
    : '';

  const byStage = Object.fromEntries(STAGES.map((s) => [s, []]));
  for (const lead of leads) {
    if (byStage[lead.stage]) byStage[lead.stage].push(lead);
  }

  board.innerHTML = STAGES.map((stage) => {
    const items = byStage[stage];
    return `
      <section class="kanban-col" data-stage="${escapeHtml(stage)}" aria-label="${escapeHtml(stage)} column">
        <div class="kanban-col-head">
          <h3>${escapeHtml(stage)} <span class="kanban-count">${items.length}</span></h3>
        </div>
        <div class="kanban-cards">
          ${items.length > 0
            ? items.map(cardHtml).join('')
            : '<div class="kanban-empty">No leads in this stage</div>'}
        </div>
      </section>`;
  }).join('');

  bindBoardEvents();
}

function bindBoardEvents() {
  // Drag and drop
  board.querySelectorAll('.kanban-card').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      draggedId = card.dataset.leadId;
      card.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', draggedId);
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      draggedId = null;
      board.querySelectorAll('.kanban-col').forEach((c) => c.classList.remove('drag-over'));
    });
  });

  board.querySelectorAll('.kanban-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', (e) => {
      if (!col.contains(e.relatedTarget)) col.classList.remove('drag-over');
    });
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/plain') || draggedId;
      const stage = col.dataset.stage;
      if (id && stage) await moveLead(id, stage);
    });
  });

  // Accessible fallback: stage select on each card
  board.querySelectorAll('[data-move-select]').forEach((select) => {
    select.addEventListener('change', () => moveLead(select.dataset.moveSelect, select.value));
  });
}

async function moveLead(id, stage) {
  const lead = leads.find((l) => l.id === id);
  if (!lead || lead.stage === stage) return;
  const previousStage = lead.stage;
  lead.stage = stage;
  renderBoard();
  try {
    await api.patch(`/leads/${encodeURIComponent(id)}`, { stage });
    toast(`"${lead.business_name}" moved to ${stage}.`, 'success');
  } catch (err) {
    lead.stage = previousStage;
    renderBoard();
    toast(err.message || 'Could not update stage.', 'error');
  }
}

async function load() {
  errorBox.innerHTML = '';
  try {
    leads = await fetchActiveLeads();
    if (leads.length === 0) {
      board.innerHTML = `<div class="card" style="width:100%">${emptyState({
        iconName: 'kanban',
        title: 'Your pipeline is empty',
        message: 'Add leads to your CRM and they will appear here, organised by stage.',
        actionHtml: '<a class="btn btn-primary" href="/discover.html">Discover businesses</a> <a class="btn btn-secondary" href="/discover.html#manual">Add lead manually</a>',
      })}</div>`;
      return;
    }
    renderBoard();
  } catch (err) {
    board.innerHTML = '';
    errorBox.innerHTML = errorState(err.message || 'Could not load pipeline.', 'retry-pipeline');
    document.getElementById('retry-pipeline')?.addEventListener('click', load);
  }
}

async function init() {
  try {
    await initShell({ title: 'Pipeline', subtitle: 'Kanban board by CRM stage', active: 'pipeline' });
  } catch (err) {
    errorBox.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  load();
}

init();
