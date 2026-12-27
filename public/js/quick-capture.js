// Global Quick-Capture modal/drawer + floating launcher. Loaded on every page
// by initShell() so capture is available from anywhere in the app, and it also
// opens automatically when the browser bookmarklet passes ?capture_url=… .
import {
  NOT_A_FIT_REASONS,
  contactHintsList,
  signalsApi,
  sourceTypeLabel,
} from './signals-api.js';
import { intentBadge, whyMatchedHtml } from './intent.js';
import {
  escapeHtml,
  icon,
  openModal,
  setButtonLoading,
  toast,
} from './ui.js';

let launcherMounted = false;
let activeModal = null;

function contactHintsHtml(hints) {
  const list = contactHintsList(hints);
  const rows = [];
  if (list.emails.length) rows.push(['mail', 'Email', list.emails.map((e) => `<a href="mailto:${escapeHtml(e)}">${escapeHtml(e)}</a>`).join(', ')]);
  if (list.phones.length) rows.push(['phone', 'Phone', list.phones.map((p) => `<a href="tel:${escapeHtml(String(p).replace(/[^+0-9]/g, ''))}">${escapeHtml(p)}</a>`).join(', ')]);
  if (list.whatsapp.length) rows.push(['phone', 'WhatsApp', list.whatsapp.map((w) => `<a href="${escapeHtml(w)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w)}</a>`).join(', ')]);
  if (list.websites.length) rows.push(['globe', 'Website', list.websites.map((w) => `<a href="${escapeHtml(w)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w)}</a>`).join(', ')]);
  if (rows.length === 0) return '<p class="small muted mb-0">No email, phone, WhatsApp or website hints were found in this capture.</p>';
  return `<dl class="kv capture-hints">${rows.map(([ic, label, value]) => `<dt>${icon(ic)} ${label}</dt><dd>${value}</dd>`).join('')}</dl>`;
}

function candidateSummaryHtml(result) {
  const signal = result.signal || {};
  const candidate = result.candidate || signal;
  const title = candidate.business_name || candidate.name || candidate.title || signal.title || 'Captured candidate';
  const snippet = candidate.snippet || signal.snippet || candidate.intent_signal || '';
  const hints = result.contact_hints || candidate.contact_hints || signal.contact_hints;
  return `
    <div class="capture-result">
      <div class="capture-result-head">
        <div>
          <div class="small muted">Candidate created</div>
          <h3 class="mb-0">${escapeHtml(title)}</h3>
        </div>
        <div class="flex gap-1 items-center flex-wrap">
          ${intentBadge({ ...candidate, ...signal }, { withScore: true })}
          <span class="badge badge-outline">${icon('sparkles')} ${escapeHtml(sourceTypeLabel(signal.source_type || 'quick_capture'))}</span>
        </div>
      </div>
      ${snippet ? `<p class="small capture-snippet">“${escapeHtml(String(snippet).slice(0, 400))}${String(snippet).length > 400 ? '…' : ''}”</p>` : ''}
      ${(signal.source_url || candidate.source_url) ? `<div class="small"><a href="${escapeHtml(signal.source_url || candidate.source_url)}" target="_blank" rel="noopener noreferrer">${icon('external')} ${escapeHtml(signal.source_url || candidate.source_url)}</a></div>` : ''}
      <div class="mt-2">
        <div class="small muted mb-1"><strong>Parsed contact hints</strong></div>
        ${contactHintsHtml(hints)}
      </div>
      ${whyMatchedHtml({ ...candidate, ...signal })}
      ${result.fetch?.fetch_error ? `<div class="notice notice-warning mt-2">${icon('alert')}<span>Page metadata could not be fetched (${escapeHtml(result.fetch.fetch_error)}). The signal was saved from the URL alone — paste the page text for richer contact hints.</span></div>` : ''}
      ${result.duplicate ? `<div class="notice notice-warning mt-2">${icon('alert')}<span>A possible duplicate lead already exists in your CRM. Review it in the Signals Inbox before adding.</span></div>` : ''}
      <div id="capture-result-actions" class="capture-result-actions mt-3">
        ${(signal.id || candidate.id)
          ? `<button type="button" class="btn btn-primary btn-sm" data-capture-add>${icon('check')} Verify &amp; Add to CRM</button>
             <button type="button" class="btn btn-secondary btn-sm" data-capture-dismiss-toggle>${icon('x')} Not a Fit</button>`
          : ''}
        <a class="btn btn-ghost btn-sm" href="/signals.html">${icon('bell')} Open Signals Inbox</a>
      </div>
      <div id="capture-dismiss-box" class="dismiss-reasons hidden mt-2"></div>
      <div id="capture-result-message" class="mt-2"></div>
    </div>`;
}

function bindResultActions(modal, result, onChanged) {
  const signal = result.signal || {};
  const candidate = result.candidate || {};
  const id = signal.id || candidate.id;
  const addBtn = modal.overlay.querySelector('[data-capture-add]');
  const dismissToggle = modal.overlay.querySelector('[data-capture-dismiss-toggle]');
  const dismissBox = modal.overlay.querySelector('#capture-dismiss-box');
  const messageBox = modal.overlay.querySelector('#capture-result-message');
  const actionsBox = modal.overlay.querySelector('#capture-result-actions');

  async function addToCrm(confirmDuplicate = false) {
    if (!id) return;
    setButtonLoading(addBtn, true, 'Adding…');
    try {
      const added = await signalsApi.addSignalToCrm(id, confirmDuplicate ? { confirm_duplicate: true } : {});
      const lead = added.lead || {};
      messageBox.innerHTML = `<div class="notice notice-success">${icon('check')}<span><strong>${escapeHtml(lead.business_name || candidate.business_name || 'Lead')}</strong> added to your CRM.
        ${lead.id ? `<a href="/lead-details.html?id=${encodeURIComponent(lead.id)}">Open lead profile</a>` : ''}</span></div>`;
      if (actionsBox) {
        actionsBox.innerHTML = `${lead.id ? `<a class="btn btn-primary btn-sm" href="/lead-details.html?id=${encodeURIComponent(lead.id)}#outreach-card">${icon('sparkles')} Draft Outreach</a>` : ''}
          <a class="btn btn-ghost btn-sm" href="/signals.html">${icon('bell')} Open Signals Inbox</a>`;
      }
      toast('Added to CRM.', 'success');
      if (typeof onChanged === 'function') onChanged();
    } catch (err) {
      if (err.code === 'DUPLICATE_WARNING' && !confirmDuplicate) {
        messageBox.innerHTML = `<div class="notice notice-warning">${icon('alert')}<div><strong>Possible duplicate found.</strong> ${escapeHtml(err.message || 'A similar lead already exists.')}
          <div class="mt-1"><button type="button" class="btn btn-secondary btn-sm" id="capture-dup-confirm">Add anyway</button></div></div></div>`;
        modal.overlay.querySelector('#capture-dup-confirm')?.addEventListener('click', () => addToCrm(true));
      } else {
        messageBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not add to CRM.')}</span></div>`;
      }
      setButtonLoading(addBtn, false);
    }
  }

  addBtn?.addEventListener('click', () => addToCrm(false));

  dismissToggle?.addEventListener('click', () => {
    dismissBox.classList.toggle('hidden');
    if (!dismissBox.dataset.built) {
      dismissBox.dataset.built = '1';
      dismissBox.innerHTML = `<div class="small muted mb-1">Why is this not a fit?</div>
        <div class="dismiss-reason-grid">
          ${NOT_A_FIT_REASONS.map((reason) => `<button type="button" class="btn btn-secondary btn-sm" data-dismiss-reason="${escapeHtml(reason.id)}" data-dismiss-label="${escapeHtml(reason.label)}">${escapeHtml(reason.label)}</button>`).join('')}
        </div>`;
      dismissBox.querySelectorAll('[data-dismiss-reason]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          setButtonLoading(btn, true, 'Saving…');
          try {
            await signalsApi.dismissSignal(id, btn.dataset.dismissReason);
            messageBox.innerHTML = `<div class="notice notice-info">${icon('check')}<span>Marked as not a fit: <strong>${escapeHtml(btn.dataset.dismissLabel || btn.dataset.dismissReason)}</strong>. It won't be resurfaced.</span></div>`;
            dismissBox.classList.add('hidden');
            if (actionsBox) actionsBox.innerHTML = '<a class="btn btn-ghost btn-sm" href="/signals.html">' + icon('bell') + ' Open Signals Inbox</a>';
            toast('Signal dismissed.', 'success');
            if (typeof onChanged === 'function') onChanged();
          } catch (err) {
            toast(err.message || 'Could not dismiss signal.', 'error');
            setButtonLoading(btn, false);
          }
        });
      });
    }
  });
}

export function openQuickCapture({ mode = 'url', url = '', text = '', sourceUrl = '', title = '', onChanged } = {}) {
  if (activeModal) activeModal.close();
  const modal = openModal({
    title: 'Quick-Capture a lead',
    large: true,
    bodyHtml: `
      <p class="small muted">Paste a business page URL, or paste raw text / a social post. We extract contact hints and create a candidate in your Signals Inbox — nothing is sent or posted anywhere.</p>
      <div class="tabs capture-tabs" role="tablist">
        <button type="button" class="tab-btn ${mode === 'url' ? 'active' : ''}" data-capture-tab="url" role="tab">${icon('globe')} Paste a URL</button>
        <button type="button" class="tab-btn ${mode === 'text' ? 'active' : ''}" data-capture-tab="text" role="tab">${icon('note')} Paste text / social post</button>
      </div>
      <div id="capture-error"></div>
      <form id="capture-form" novalidate>
        <div class="tab-panel ${mode === 'url' ? 'active' : ''}" data-capture-panel="url">
          <div class="form-group">
            <label for="qc-url">Page URL <span class="req">*</span></label>
            <input class="input" id="qc-url" type="url" maxlength="1000" placeholder="https://example.com/business-page" value="${escapeHtml(url)}">
            <div class="form-hint">The backend fetches only public page metadata (title, description, tel/mailto/wa.me/website links). Gated social posts should be pasted as text instead.</div>
          </div>
        </div>
        <div class="tab-panel ${mode === 'text' ? 'active' : ''}" data-capture-panel="text">
          <div class="form-group">
            <label for="qc-text">Raw text or social post <span class="req">*</span></label>
            <textarea class="textarea" id="qc-text" maxlength="8000" rows="7" placeholder="Paste the post or message, e.g. “Looking for someone to build a website for my boutique in Ntinda. Call 0772 123 456”">${escapeHtml(text)}</textarea>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="qc-source">Source link (optional)</label>
              <input class="input" id="qc-source" type="url" maxlength="1000" placeholder="https://facebook.com/groups/…" value="${escapeHtml(sourceUrl)}">
            </div>
            <div class="form-group">
              <label for="qc-title">Title / business name (optional)</label>
              <input class="input" id="qc-title" type="text" maxlength="200" placeholder="e.g. Ntinda boutique post" value="${escapeHtml(title)}">
            </div>
          </div>
        </div>
        <div id="capture-result-area"></div>
      </form>`,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-capture-close>Close</button>
      <button type="submit" class="btn btn-primary" form="capture-form" id="qc-submit-btn">${icon('sparkles')} Capture candidate</button>`,
  });
  activeModal = modal;
  const originalClose = modal.close;
  modal.close = () => { activeModal = null; originalClose(); };

  let currentMode = mode;
  const tabs = modal.overlay.querySelectorAll('[data-capture-tab]');
  const panels = modal.overlay.querySelectorAll('[data-capture-panel]');
  const errorBox = modal.overlay.querySelector('#capture-error');
  const resultArea = modal.overlay.querySelector('#capture-result-area');
  const submitBtn = modal.overlay.querySelector('#qc-submit-btn');
  const form = modal.overlay.querySelector('#capture-form');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      currentMode = tab.dataset.captureTab;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      panels.forEach((p) => p.classList.toggle('active', p.dataset.capturePanel === currentMode));
      errorBox.innerHTML = '';
    });
  });

  modal.overlay.querySelector('[data-capture-close]')?.addEventListener('click', () => modal.close());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.innerHTML = '';
    let payload;
    if (currentMode === 'url') {
      const u = modal.overlay.querySelector('#qc-url').value.trim();
      if (!/^https?:\/\//i.test(u)) {
        errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Enter a full URL starting with http:// or https://.</span></div>`;
        return;
      }
      payload = { mode: 'url', url: u, source_url: u };
    } else {
      const t = modal.overlay.querySelector('#qc-text').value.trim();
      if (t.length < 5) {
        errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Paste at least a few words of text to capture.</span></div>`;
        return;
      }
      const source = modal.overlay.querySelector('#qc-source').value.trim();
      if (source && !/^https?:\/\//i.test(source)) {
        errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Source link must start with http:// or https://.</span></div>`;
        return;
      }
      payload = {
        mode: 'text',
        text: t,
        source_url: source || undefined,
        title: modal.overlay.querySelector('#qc-title').value.trim() || undefined,
      };
    }
    setButtonLoading(submitBtn, true, 'Capturing…');
    try {
      const result = await signalsApi.capture(payload);
      resultArea.innerHTML = candidateSummaryHtml(result);
      bindResultActions(modal, result, onChanged);
      modal.body.scrollTop = 0;
      toast('Candidate captured.', 'success');
      if (typeof onChanged === 'function') onChanged();
      resultArea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      const details = err.details?.fields
        ? Object.entries(err.details.fields).map(([f, m]) => `${f}: ${m}`).join('; ')
        : '';
      errorBox.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(details || err.message || 'Could not capture this item.')}</span></div>`;
    } finally {
      setButtonLoading(submitBtn, false);
    }
  });

  return modal;
}

export function initQuickCapture() {
  if (launcherMounted) return;
  launcherMounted = true;

  // Floating launcher, injected once per page.
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'quick-capture-fab';
  btn.id = 'quick-capture-fab';
  btn.title = 'Quick-Capture a URL or post';
  btn.innerHTML = `${icon('sparkles')}<span>Quick-Capture</span>`;
  btn.addEventListener('click', () => openQuickCapture({ onChanged: () => document.dispatchEvent(new CustomEvent('signals:changed')) }));
  document.body.appendChild(btn);

  // Bookmarklet deep link: /discover.html?capture_url=…&capture_title=…&capture_text=…
  const params = new URLSearchParams(location.search);
  const captureUrl = params.get('capture_url');
  const captureText = params.get('capture_text');
  const captureTitle = params.get('capture_title');
  if (captureUrl || captureText) {
    const mode = captureUrl && !captureText ? 'url' : 'text';
    openQuickCapture({
      mode,
      url: captureUrl || '',
      text: captureText || '',
      title: captureTitle || '',
      sourceUrl: captureUrl || '',
      onChanged: () => document.dispatchEvent(new CustomEvent('signals:changed')),
    });
    // Clean the address bar so refreshing doesn't reopen the capture.
    params.delete('capture_url');
    params.delete('capture_text');
    params.delete('capture_title');
    const qs = params.toString();
    history.replaceState({}, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  }
}
