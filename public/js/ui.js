import { api, setUnauthorizedHandler } from './api.js';

// ---------------------------------------------------------------------------
// Icons (inline SVG, no external icon library)
// ---------------------------------------------------------------------------
const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  kanban: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  play: '<path d="m6 3 14 9-14 9V3z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
};

export function icon(name, cls = '') {
  const path = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------
export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function relativeTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return diff > 0 ? `${mins}m ago` : `in ${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return diff > 0 ? `${hours}h ago` : `in ${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return diff > 0 ? `${days}d ago` : `in ${days}d`;
  return formatDate(iso);
}

export function toDateTimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const STAGE_CLASSES = {
  'New': 'stage-new',
  'Researching': 'stage-researching',
  'Ready to Contact': 'stage-ready',
  'Contacted': 'stage-contacted',
  'Responded': 'stage-responded',
  'Interested': 'stage-interested',
  'Proposal Sent': 'stage-proposal',
  'Won': 'stage-won',
  'Lost': 'stage-lost',
  'Do Not Contact': 'stage-dnc',
};

export function stageBadge(stage) {
  return `<span class="badge stage-badge ${STAGE_CLASSES[stage] || ''}">${escapeHtml(stage || '—')}</span>`;
}

export function scoreClass(score) {
  if (score === null || score === undefined) return 'score-none';
  if (score >= 70) return 'score-high';
  if (score >= 40) return 'score-medium';
  return 'score-low';
}

export function scorePill(score) {
  const n = Number.isFinite(Number(score)) ? Number(score) : 0;
  return `<span class="score-pill ${scoreClass(n)}" title="Opportunity score (internal prioritisation)">${n}</span>`;
}

export function classificationLabel(score) {
  if (score >= 70) return 'High';
  if (score >= 40) return 'Medium';
  return 'Low';
}

const WEBSITE_LABELS = {
  not_verified: 'Not yet verified',
  no_website: 'No website',
  exists: 'Website exists',
  needs_improvement: 'Needs improvement',
  unavailable: 'Unavailable',
};

export function websiteStatusLabel(status) {
  return WEBSITE_LABELS[status] || status || 'Not yet verified';
}

export function websiteStatusBadge(status) {
  const cls = status === 'no_website' ? 'badge-warning'
    : status === 'exists' ? 'badge-success'
      : status === 'needs_improvement' ? 'badge-warning'
        : status === 'unavailable' ? 'badge-danger' : 'badge-outline';
  return `<span class="badge ${cls}">${escapeHtml(websiteStatusLabel(status))}</span>`;
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ---------------------------------------------------------------------------
// Toast & modal
// ---------------------------------------------------------------------------
function toastContainer() {
  let el = document.getElementById('toast-container');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast-container';
    el.className = 'toast-container';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  return el;
}

export function toast(message, type = 'info', timeout = 4200) {
  const container = toastContainer();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warning' ? 'alert' : 'info';
  el.innerHTML = `${icon(iconName)}<span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), timeout);
}

export function openModal({ title, bodyHtml = '', footerHtml = '', large = false }) {
  const previousFocus = document.activeElement;
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 9)}`;
  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop';
  overlay.innerHTML = `
    <div class="modal ${large ? 'modal-lg' : ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
      <div class="modal-header">
        <h2 id="${titleId}">${escapeHtml(title)}</h2>
        <button class="modal-close" type="button" aria-label="Close dialog">${icon('x')}</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>`;
  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');

  const dialog = overlay.querySelector('[role="dialog"]');
  const closeButton = overlay.querySelector('.modal-close');
  let closed = false;
  const focusableSelector = [
    'a[href]', 'button:not([disabled])', 'input:not([disabled])',
    'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  };

  const onKey = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll(focusableSelector)]
      .filter((element) => element.getClientRects().length > 0);
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  closeButton.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  (dialog.querySelector(focusableSelector) || dialog).focus();

  return {
    overlay,
    close,
    body: overlay.querySelector('.modal-body'),
    footer: overlay.querySelector('.modal-footer'),
  };
}

export function confirmAction({ title = 'Please confirm', message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const modal = openModal({
      title,
      bodyHtml: `<p style="margin:0;color:var(--text)">${escapeHtml(message)}</p>`,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-action="cancel">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">${escapeHtml(confirmLabel)}</button>`,
    });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      modal.close();
      resolve(value);
    };
    modal.footer.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(false));
    modal.footer.querySelector('[data-action="confirm"]').addEventListener('click', () => finish(true));
    modal.overlay.addEventListener('click', (e) => { if (e.target === modal.overlay) finish(false); });
  });
}

export function setButtonLoading(btn, loading, loadingText) {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('is-loading');
    if (loadingText) btn.textContent = loadingText;
  } else {
    btn.disabled = false;
    btn.classList.remove('is-loading');
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

export function debounce(fn, wait = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function emptyState({ iconName = 'info', title, message, actionHtml = '' }) {
  return `<div class="empty-state">
    <div class="empty-icon">${icon(iconName)}</div>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(message)}</p>
    ${actionHtml}
  </div>`;
}

export function errorState(message, retryId = '') {
  return `<div class="empty-state">
    <div class="empty-icon" style="background:var(--danger-soft);color:var(--danger)">${icon('alert')}</div>
    <h3>Something went wrong</h3>
    <p>${escapeHtml(message)}</p>
    ${retryId ? `<button type="button" class="btn btn-secondary" id="${retryId}">${icon('refresh')} Try again</button>` : ''}
  </div>`;
}

// ---------------------------------------------------------------------------
// App shell (sidebar + topbar)
// ---------------------------------------------------------------------------
const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { key: 'overview', label: 'Overview', href: '/index.html', icon: 'home' },
      { key: 'discover', label: 'Discover businesses', href: '/discover.html', icon: 'search' },
      { key: 'signals', label: 'Signals inbox', href: '/signals.html', icon: 'inbox' },
      { key: 'leads', label: 'My leads', href: '/leads.html', icon: 'users' },
    ],
  },
  {
    label: 'Manage',
    items: [
      { key: 'pipeline', label: 'Pipeline', href: '/pipeline.html', icon: 'kanban' },
      { key: 'followups', label: 'Follow-ups', href: '/follow-ups.html', icon: 'calendar' },
      { key: 'intelligence', label: 'Sales intelligence', href: '/intelligence.html', icon: 'target' },
      { key: 'imports', label: 'Import leads', href: '/imports.html', icon: 'upload' },
    ],
  },
  {
    label: 'Workspace setup',
    items: [
      { key: 'settings', label: 'Settings', href: '/settings.html', icon: 'settings' },
    ],
  },
];

function sidebarHtml(active) {
  return `
    <a class="sidebar-brand" href="/index.html" aria-label="Rayaatta Leads home">
      <span class="brand-mark" aria-hidden="true">RL</span>
      <span class="brand-text"><strong>RAYAATTA</strong><span>Leads workspace</span></span>
    </a>
    <nav class="sidebar-nav" aria-label="Main navigation">
      ${NAV_GROUPS.map((group) => `
        <div class="nav-section-label">${escapeHtml(group.label)}</div>
        ${group.items.map((item) => `
          <a class="nav-link ${active === item.key ? 'active' : ''}" href="${item.href}"
            title="${escapeHtml(item.label)}" ${active === item.key ? 'aria-current="page"' : ''}>
            ${icon(item.icon)}<span class="nav-label">${escapeHtml(item.label)}</span>
          </a>`).join('')}`).join('')}
    </nav>
    <div class="sidebar-footer">
      <button type="button" class="sidebar-collapse-btn" id="sidebar-collapse-btn" title="Collapse sidebar" aria-label="Collapse sidebar" aria-expanded="true">
        ${icon('chevronLeft')}<span>Collapse sidebar</span>
      </button>
    </div>`;
}

function topbarHtml({ title, subtitle, user }) {
  const name = user?.name || user?.email || 'Account';
  return `
    <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Open navigation" aria-expanded="false" aria-controls="sidebar">${icon('menu')}</button>
    <div class="topbar-heading">
      <p class="topbar-title">${escapeHtml(title || 'Rayaatta Leads')}</p>
      ${subtitle ? `<div class="topbar-subtitle">${escapeHtml(subtitle)}</div>` : ''}
    </div>
    <div class="topbar-spacer"></div>
    <a href="/follow-ups.html" class="icon-btn" id="notif-btn" title="Follow-up notifications" aria-label="Follow-up notifications">
      ${icon('bell')}
      <span class="notif-badge hidden" id="notif-badge">0</span>
    </a>
    <div class="user-menu">
      <button type="button" class="user-menu-btn" id="user-menu-btn" aria-haspopup="true" aria-expanded="false" aria-controls="user-dropdown">
        <span class="avatar">${escapeHtml(initials(name))}</span>
        <span class="user-menu-name">${escapeHtml(name)}</span>
      </button>
      <div class="user-dropdown hidden" id="user-dropdown" role="menu">
        <div class="dropdown-head">
          <strong>${escapeHtml(name)}</strong>
          <span>${escapeHtml(user?.email || '')}</span>
        </div>
        <a class="dropdown-item" href="/settings.html" role="menuitem">${icon('settings')} Settings</a>
        <button type="button" class="dropdown-item danger" id="logout-btn" role="menuitem">${icon('logout')} Sign out</button>
      </div>
    </div>`;
}

export async function updateNotificationBadge() {
  try {
    const res = await api.get('/follow-ups?summary=1');
    const counts = res.data?.counts || {};
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    const due = (counts.overdue || 0) + (counts.due_today || 0);
    if (due > 0) {
      badge.textContent = due > 99 ? '99+' : String(due);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  } catch {
    // Non-critical: keep header usable if the summary request fails.
  }
}

export async function initShell({ title, subtitle = '', active = '' }) {
  setUnauthorizedHandler(() => {
    if (!location.pathname.endsWith('/login.html')) location.replace('/login.html');
  });

  let user;
  try {
    const me = await api.get('/auth/me');
    user = me.data.user;
  } catch (err) {
    if (err.status === 401) {
      location.replace('/login.html');
      return new Promise(() => {});
    }
    throw err;
  }

  const sidebar = document.getElementById('sidebar');
  const topbar = document.getElementById('topbar');
  if (sidebar) sidebar.innerHTML = sidebarHtml(active);
  if (topbar) topbar.innerHTML = topbarHtml({ title, subtitle, user });

  // Keep the collapse preference optional: storage can be unavailable in
  // private browsing or when the browser blocks local storage.
  let isCollapsed = false;
  try { isCollapsed = localStorage.getItem('rl_sidebar_collapsed') === '1'; } catch { /* Ignore unavailable storage. */ }
  document.body.classList.toggle('sidebar-collapsed', isCollapsed);
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const collapseLabel = collapseBtn?.querySelector('span');
  const syncCollapseControl = () => {
    if (!collapseBtn) return;
    const collapsed = document.body.classList.contains('sidebar-collapsed');
    if (collapseLabel) collapseLabel.textContent = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    collapseBtn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
    collapseBtn.setAttribute('aria-label', collapseBtn.title);
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    collapseBtn.querySelector('svg')?.classList.toggle('flip', collapsed);
  };
  syncCollapseControl();

  const overlay = document.createElement('div');
  overlay.className = 'sidebar-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  document.body.appendChild(overlay);
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const closeMobileNav = ({ restoreFocus = false } = {}) => {
    document.body.classList.remove('sidebar-open');
    overlay.classList.remove('show');
    mobileBtn?.setAttribute('aria-expanded', 'false');
    mobileBtn?.setAttribute('aria-label', 'Open navigation');
    if (restoreFocus) mobileBtn?.focus();
  };
  const openMobileNav = () => {
    document.body.classList.add('sidebar-open');
    overlay.classList.add('show');
    mobileBtn?.setAttribute('aria-expanded', 'true');
    mobileBtn?.setAttribute('aria-label', 'Close navigation');
    sidebar?.querySelector('.nav-link')?.focus();
  };
  overlay.addEventListener('click', () => closeMobileNav({ restoreFocus: true }));
  mobileBtn?.addEventListener('click', () => {
    if (document.body.classList.contains('sidebar-open')) closeMobileNav();
    else openMobileNav();
  });

  collapseBtn?.addEventListener('click', () => {
    const collapsed = document.body.classList.toggle('sidebar-collapsed');
    try { localStorage.setItem('rl_sidebar_collapsed', collapsed ? '1' : '0'); } catch { /* Preference remains session-local. */ }
    syncCollapseControl();
  });

  const userBtn = document.getElementById('user-menu-btn');
  const dropdown = document.getElementById('user-dropdown');
  const closeUserMenu = ({ restoreFocus = false } = {}) => {
    dropdown?.classList.add('hidden');
    userBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) userBtn?.focus();
  };
  userBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    const shouldOpen = dropdown?.classList.contains('hidden');
    dropdown?.classList.toggle('hidden', !shouldOpen);
    userBtn.setAttribute('aria-expanded', String(Boolean(shouldOpen)));
  });
  document.addEventListener('click', (event) => {
    if (!dropdown?.contains(event.target) && !userBtn?.contains(event.target)) closeUserMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (document.body.classList.contains('sidebar-open')) closeMobileNav({ restoreFocus: true });
      if (dropdown && !dropdown.classList.contains('hidden')) closeUserMenu({ restoreFocus: true });
    }
  });

  const logoutBtn = document.getElementById('logout-btn');
  logoutBtn?.addEventListener('click', async () => {
    logoutBtn.disabled = true;
    try { await api.post('/auth/logout'); } catch { /* Cookie is cleared on the next sign-in if the server is offline. */ }
    location.href = '/login.html';
  });

  sidebar?.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', () => closeMobileNav()));

  updateNotificationBadge();
  setInterval(updateNotificationBadge, 60000);

  // Quick-Capture is available on every signed-in screen.
  import('./quick-capture.js')
    .then((mod) => mod.initQuickCapture())
    .catch(() => { /* The rest of the workspace stays usable if capture fails. */ });

  return user;
}
