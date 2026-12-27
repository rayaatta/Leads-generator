// Multi-source discovery UI on the Discover page: daily agent controls,
// one-click web search query launchers, Directory URL Importer and bookmarklet.
import {
  NOT_A_FIT_REASONS,
  notAFitReasonLabel,
  contactHintsList,
  normalizeSettings,
  signalsApi,
  sourceTypeLabel,
} from './signals-api.js';
import {
  bindSettingsForm,
  lastRunSummaryHtml,
  runsHistoryHtml,
  settingsFormHtml,
  triggerRunNow,
} from './agent-ui.js';
import {
  bindBookmarklet,
  bookmarkletBlockHtml,
  intentBadge,
  whyMatchedHtml,
} from './intent.js';
import {
  emptyState,
  escapeHtml,
  icon,
  setButtonLoading,
  toast,
} from './ui.js';

// Built-in Uganda / Kampala ICP queries — used when the backend query-links
// endpoint is not available. Launch links always work without any API key.
const FALLBACK_QUERIES = [
  { label: 'Businesses asking for a web developer', query: '"looking for a web developer" Kampala' },
  { label: 'Businesses saying they need a website', query: '"need a website" Uganda' },
  { label: 'Posts asking for someone to build a site', query: '"looking for someone to build a website" Kampala' },
  { label: 'Group posts mentioning websites', query: 'site:facebook.com/groups OR site:reddit.com "website" Kampala' },
  { label: 'Kampala businesses without https', query: 'Kampala clinic OR hotel OR restaurant OR school -"https"' },
  { label: 'Website designer wanted in Uganda', query: '"website designer needed" Uganda' },
  { label: 'Online shop / WhatsApp sellers', query: '"online shop" Kampala WhatsApp -site:instagram.com' },
  { label: 'Website redesign requests', query: '"redesign my website" OR "update my website" Uganda' },
];

function launchLinks(query) {
  const q = encodeURIComponent(query);
  return [
    ['Google', `https://www.google.com/search?q=${q}`, 'search'],
    ['DuckDuckGo', `https://duckduckgo.com/?q=${q}`, 'globe'],
    ['Bing', `https://www.bing.com/search?q=${q}`, 'globe'],
  ];
}

function normalizeQuery(item) {
  if (typeof item === 'string') return { label: item, query: item };
  const query = item.query || item.q || item.text || item.label || '';
  const links = item.launch_links || item.links || {};
  const label = item.label || item.name
    || (item.category ? `${item.category}: ${query}` : query);
  return {
    label,
    query,
    links: {
      google: links.google || item.google_url || item.google,
      duckduckgo: links.duckduckgo || links.ddg || item.duckduckgo_url || item.duckduckgo,
      bing: links.bing || item.bing_url || item.bing,
    },
  };
}

function renderQueryLauncher(queries) {
  const grid = document.getElementById('ms-query-grid');
  if (!grid) return;
  if (!queries.length) {
    grid.innerHTML = emptyState({ iconName: 'search', title: 'No query templates available', message: 'Add ICP keywords in Settings to generate Uganda search queries.' });
    return;
  }
  grid.innerHTML = queries.map((q) => {
    const links = q.links || {};
    const generated = launchLinks(q.query);
    const engines = [
      { name: 'Google', href: links.google || generated[0][1], ic: 'search' },
      { name: 'DuckDuckGo', href: links.duckduckgo || generated[1][1], ic: 'globe' },
      { name: 'Bing', href: links.bing || generated[2][1], ic: 'globe' },
    ];
    return `<div class="query-card">
      <div class="query-text"><strong>${escapeHtml(q.label)}</strong><code class="query-string">${escapeHtml(q.query)}</code></div>
      <div class="query-launchers">
        ${engines.map((e) => `<a class="btn btn-secondary btn-sm" href="${escapeHtml(e.href)}" target="_blank" rel="noopener noreferrer" title="Open this query in ${e.name}">${icon(e.ic)} ${e.name}</a>`).join('')}
        <button type="button" class="btn btn-ghost btn-sm" data-copy-query="${escapeHtml(q.query)}" title="Copy query">${icon('copy')}</button>
      </div>
    </div>`;
  }).join('');
  grid.querySelectorAll('[data-copy-query]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyQuery);
        toast('Query copied.', 'success');
      } catch {
        toast('Could not copy — select the query text manually.', 'warning');
      }
    });
  });
}

function directoryCandidateHtml(c, idx) {
  const signal = c.signal || c;
  const title = c.title || c.business_name || c.name || signal.title || `Listing ${idx + 1}`;
  const hints = c.contact_hints || signal.contact_hints;
  const list = contactHintsList(hints);
  const id = c.id || signal.id;
  const websiteFlag = c.website_missing || c.website_broken || c.website_status === 'missing' || c.website_status === 'broken';
  const websiteLabel = c.website_broken ? 'Website link appears broken' : c.website_missing || !c.website_url ? 'No website found' : '';
  return `<article class="result-card directory-card" data-candidate-index="${idx}">
    <div class="result-card-head">
      <div class="result-title-wrap">
        <h3>${escapeHtml(title)}</h3>
        <div class="result-badges">
          <span class="badge badge-outline">${icon('globe')} ${escapeHtml(sourceTypeLabel(signal.source_type || 'uganda_directory'))}</span>
          ${intentBadge(c)}
          ${websiteLabel ? `<span class="badge ${websiteFlag ? 'badge-warning' : 'badge-outline'}">${icon('globe')} ${escapeHtml(websiteLabel)}</span>` : ''}
        </div>
      </div>
    </div>
    ${(c.snippet || signal.snippet) ? `<p class="small muted mb-0">${escapeHtml(c.snippet || signal.snippet)}</p>` : ''}
    <div class="result-meta">
      ${list.emails.length ? `<span class="result-meta-row">${icon('mail')}<span><strong>Email:</strong> ${list.emails.map((e) => `<a href="mailto:${escapeHtml(e)}">${escapeHtml(e)}</a>`).join(', ')}</span></span>` : ''}
      ${list.phones.length ? `<span class="result-meta-row">${icon('phone')}<span><strong>Phone:</strong> ${list.phones.map((p) => `<a href="tel:${escapeHtml(String(p).replace(/[^+0-9]/g, ''))}">${escapeHtml(p)}</a>`).join(', ')}</span></span>` : ''}
      ${list.whatsapp.length ? `<span class="result-meta-row">${icon('phone')}<span><strong>WhatsApp:</strong> ${list.whatsapp.map((w) => `<a href="${escapeHtml(w)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w)}</a>`).join(', ')}</span></span>` : ''}
      ${c.website_url ? `<span class="result-meta-row">${icon('globe')}<span><strong>Website:</strong> <a href="${escapeHtml(c.website_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.website_url)}</a></span></span>` : ''}
      ${(c.source_url || signal.source_url) ? `<span class="result-meta-row">${icon('external')}<span><strong>Listing:</strong> <a href="${escapeHtml(c.source_url || signal.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.source_url || signal.source_url)}</a></span></span>` : ''}
    </div>
    ${whyMatchedHtml({ ...signal, ...c })}
    <div class="result-actions">
      ${id ? `<button type="button" class="btn btn-primary btn-sm" data-dir-add="${escapeHtml(id)}">${icon('check')} Verify &amp; Add to CRM</button>
        <button type="button" class="btn btn-secondary btn-sm" data-dir-dismiss-toggle="${escapeHtml(id)}">${icon('x')} Not a Fit</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-dir-prefill="${idx}">${icon('edit')} Prefill manual form</button>
    </div>
    <div class="dismiss-reasons hidden" data-dir-dismiss-box="${escapeHtml(id || '')}">
      <div class="small muted mb-1">Why is this not a fit?</div>
      <div class="dismiss-reason-grid">
        ${NOT_A_FIT_REASONS.map((r) => `<button type="button" class="btn btn-secondary btn-sm" data-dir-dismiss="${escapeHtml(id || '')}" data-reason="${escapeHtml(r.id)}" data-reason-label="${escapeHtml(r.label)}">${escapeHtml(r.label)}</button>`).join('')}
      </div>
    </div>
    <div class="mt-1" data-dir-message="${escapeHtml(id || '')}"></div>
  </article>`;
}

function bindDirectoryResults(candidates, onPrefillManual) {
  const results = document.getElementById('ms-directory-results');
  results.querySelectorAll('[data-dir-add]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.dirAdd;
      setButtonLoading(btn, true, 'Adding…');
      try {
        const added = await signalsApi.addSignalToCrm(id, {});
        const lead = added.lead || {};
        toast(`"${lead.business_name || 'Listing'}" added to your CRM.`, 'success');
        const msg = results.querySelector(`[data-dir-message="${CSS.escape(id)}"]`);
        if (msg) msg.innerHTML = `<div class="notice notice-success">${icon('check')}<span>Added to CRM. ${lead.id ? `<a href="/lead-details.html?id=${encodeURIComponent(lead.id)}">Open lead</a>` : ''}</span></div>`;
        setButtonLoading(btn, false);
      } catch (err) {
        if (err.code === 'DUPLICATE_WARNING' && window.confirm(`${err.message || 'Possible duplicate.'}\n\nAdd anyway?`)) {
          try {
            const added = await signalsApi.addSignalToCrm(id, { confirm_duplicate: true });
            toast(`"${(added.lead || {}).business_name || 'Listing'}" added to your CRM.`, 'success');
            setButtonLoading(btn, false);
            return;
          } catch (e2) {
            toast(e2.message || 'Could not add to CRM.', 'error');
          }
        } else {
          toast(err.message || 'Could not add to CRM.', 'error');
        }
        setButtonLoading(btn, false);
      }
    });
  });
  results.querySelectorAll('[data-dir-dismiss-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = results.querySelector(`[data-dir-dismiss-box="${CSS.escape(btn.dataset.dirDismissToggle)}"]`);
      box?.classList.toggle('hidden');
    });
  });
  results.querySelectorAll('[data-dir-dismiss]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.dirDismiss;
      if (!id) return;
      setButtonLoading(btn, true, 'Saving…');
      try {
        await signalsApi.dismissSignal(id, btn.dataset.reason);
        toast(`Marked not a fit: ${btn.dataset.reasonLabel || notAFitReasonLabel(btn.dataset.reason)}.`, 'success');
        const msg = results.querySelector(`[data-dir-message="${CSS.escape(id)}"]`);
        if (msg) msg.innerHTML = `<div class="notice notice-info">${icon('check')}<span>Marked not a fit.</span></div>`;
      } catch (err) {
        toast(err.message || 'Could not dismiss.', 'error');
        setButtonLoading(btn, false);
      }
    });
  });
  results.querySelectorAll('[data-dir-prefill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = candidates[Number(btn.dataset.dirPrefill)];
      if (c && typeof onPrefillManual === 'function') onPrefillManual(c);
    });
  });
}

function prefillManualFromCandidate(c) {
  const signal = c.signal || c;
  const hints = contactHintsList(c.contact_hints || signal.contact_hints);
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value || '';
  };
  set('m-business_name', c.title || c.business_name || c.name || signal.title || '');
  set('m-category', c.category || '');
  set('m-area', c.area || 'Kampala');
  set('m-phone', (hints.phones[0] || ''));
  set('m-email', (hints.emails[0] || ''));
  set('m-website_url', c.website_url || '');
  set('m-source_url', c.source_url || signal.source_url || '');
  set('m-notes', `Imported from directory: ${c.source_url || signal.source_url || 'public listing'}`);
  document.getElementById('manual')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.getElementById('m-business_name')?.focus();
  toast('Listing details copied to the manual form — review before saving.', 'info');
}

async function initDirectoryImporter() {
  const form = document.getElementById('ms-directory-form');
  if (!form) return;
  const textarea = document.getElementById('ms-directory-urls');
  const btn = document.getElementById('ms-directory-import-btn');
  const errorBox = document.getElementById('ms-directory-error');
  const results = document.getElementById('ms-directory-results');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.innerHTML = '';
    const urls = textarea.value.split(/\s+/).map((s) => s.trim()).filter(Boolean);
    if (urls.length === 0) {
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Paste at least one listing URL (one per line).</span></div>`;
      return;
    }
    if (urls.length > 20) {
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Import up to 20 URLs at a time.</span></div>`;
      return;
    }
    const invalid = urls.find((u) => !/^https?:\/\//i.test(u));
    if (invalid) {
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Not a valid URL: ${escapeHtml(invalid)}. Use full http:// or https:// links.</span></div>`;
      return;
    }
    setButtonLoading(btn, true, 'Importing…');
    results.innerHTML = '<div class="loading-block"><div class="spinner"></div><div class="mt-1">Fetching public listing metadata…</div></div>';
    try {
      const res = await signalsApi.importDirectoryUrls(urls);
      const candidates = res.candidates || [];
      const checked = res.checked ?? urls.length;
      if (candidates.length === 0) {
        results.innerHTML = emptyState({
          iconName: 'globe',
          title: 'No candidates extracted',
          message: res.errors.length ? res.errors.map((e) => (typeof e === 'string' ? e : e.message || e.url || 'Fetch failed')).join(' · ') : 'The pages returned no usable title or contact details. Try another public listing URL.',
        });
      } else {
        results.innerHTML = `
          <div class="notice notice-info">${icon('info')}<span>Checked ${escapeHtml(checked)} URL${checked === 1 ? '' : 's'} — ${candidates.length} candidate${candidates.length === 1 ? '' : 's'} extracted. Review each listing before adding it to your CRM.</span></div>
          ${res.errors.length ? `<div class="notice notice-warning">${icon('alert')}<span>${res.errors.length} URL${res.errors.length === 1 ? '' : 's'} failed: ${escapeHtml(res.errors.map((er) => (typeof er === 'string' ? er : er.message || er.url || 'failed')).join('; '))}</span></div>` : ''}
          <div class="results-grid mt-2">${candidates.map((c, i) => directoryCandidateHtml(c, i)).join('')}</div>`;
        bindDirectoryResults(candidates, prefillManualFromCandidate);
      }
      toast(`${candidates.length} candidate${candidates.length === 1 ? '' : 's'} imported.`, candidates.length ? 'success' : 'info');
    } catch (err) {
      results.innerHTML = '';
      const details = err.details?.fields ? Object.entries(err.details.fields).map(([f, m]) => `${f}: ${m}`).join('; ') : '';
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(details || err.message || 'Directory import failed.')}</span></div>`;
    } finally {
      setButtonLoading(btn, false);
    }
  });
}

async function initAgentSection() {
  const summaryEl = document.getElementById('ms-agent-summary');
  const settingsEl = document.getElementById('ms-agent-settings');
  const runBtn = document.getElementById('ms-run-now-btn');
  if (!summaryEl || !settingsEl) return;

  let rawSettings = null;

  async function loadAgent() {
    try {
      const { runs, settings } = await signalsApi.listRuns();
      rawSettings = settings;
      summaryEl.innerHTML = `${lastRunSummaryHtml(runs[0] || null)}${runsHistoryHtml(runs)}`;
      settingsEl.innerHTML = settingsFormHtml(settings || {}, 'ms-agent');
      bindSettingsForm({
        root: settingsEl,
        prefix: 'ms-agent',
        rawSettings,
        onSaved: (saved) => { rawSettings = saved; },
      });
    } catch (err) {
      summaryEl.innerHTML = `<div class="notice notice-warning">${icon('alert')}<span>Could not load agent runs: ${escapeHtml(err.message || 'unknown error')}.</span></div>`;
      settingsEl.innerHTML = settingsFormHtml({}, 'ms-agent');
      bindSettingsForm({ root: settingsEl, prefix: 'ms-agent', rawSettings: null });
    }
  }

  runBtn?.addEventListener('click', () => triggerRunNow(runBtn, { onComplete: () => loadAgent() }));
  await loadAgent();
}

export async function initMultiSource() {
  // Bookmarklet generator
  const bm = document.getElementById('bookmarklet-box');
  if (bm) {
    bm.innerHTML = bookmarkletBlockHtml(location.origin);
    bindBookmarklet(bm);
  }

  // Query launcher
  const grid = document.getElementById('ms-query-grid');
  if (grid) {
    grid.innerHTML = '<div class="loading-block"><div class="spinner"></div></div>';
    try {
      const res = await signalsApi.getQueryLinks();
      const queries = (res.queries || []).map(normalizeQuery).filter((q) => q.query);
      renderQueryLauncher(queries.length ? queries : FALLBACK_QUERIES);
    } catch {
      renderQueryLauncher(FALLBACK_QUERIES);
    }
  }

  initDirectoryImporter();
  await initAgentSection();
}

// Re-exported for discover.js manual prefill integration.
export { normalizeSettings };
