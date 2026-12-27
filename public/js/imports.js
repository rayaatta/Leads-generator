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
} from './ui.js';

const els = {
  form: document.getElementById('import-form'),
  file: document.getElementById('csv-file'),
  fileHint: document.getElementById('file-hint'),
  source: document.getElementById('source-description'),
  error: document.getElementById('import-error'),
  previewBtn: document.getElementById('preview-btn'),
  preview: document.getElementById('import-preview'),
  history: document.getElementById('import-history'),
  template: document.getElementById('csv-template'),
  downloadTemplate: document.getElementById('download-template-btn'),
};

let loadedFile = null; // { name, text }
let previewData = null;

function setFileHint(text, isError = false) {
  els.fileHint.textContent = text;
  els.fileHint.style.color = isError ? 'var(--danger)' : '';
}

els.file.addEventListener('change', async () => {
  els.error.innerHTML = '';
  previewData = null;
  els.preview.innerHTML = '';
  const file = els.file.files?.[0];
  if (!file) {
    loadedFile = null;
    setFileHint('Choose a .csv file (max 1 MB).');
    return;
  }
  if (file.size > 1_000_000) {
    loadedFile = null;
    els.file.value = '';
    setFileHint('File is too large. Maximum size is 1 MB.', true);
    return;
  }
  if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
    loadedFile = null;
    els.file.value = '';
    setFileHint('Please choose a .csv file.', true);
    return;
  }
  try {
    const text = await file.text();
    loadedFile = { name: file.name, text };
    setFileHint(`Loaded "${file.name}" (${text.length.toLocaleString()} characters). Click Preview import.`);
  } catch {
    loadedFile = null;
    setFileHint('Could not read the selected file. Try again.', true);
  }
});

function renderPreview(data) {
  const rows = data.valid_rows || [];
  const invalid = data.invalid_rows || [];
  const duplicates = data.duplicates || [];

  els.preview.innerHTML = `
    <div class="notice notice-info">
      ${icon('info')}
      <span><strong>Preview only — nothing has been saved yet.</strong> ${escapeHtml(data.total_rows)} data row(s): ${escapeHtml(data.valid_count)} valid, ${escapeHtml(data.invalid_count)} invalid, ${escapeHtml(data.duplicate_count)} duplicate(s).${data.unknown_columns?.length ? ` Ignored unknown column(s): ${escapeHtml(data.unknown_columns.join(', '))}.` : ''}</span>
    </div>

    ${invalid.length > 0 ? `
      <h3>Invalid rows (${invalid.length}) — will be skipped</h3>
      <div class="table-wrap mb-3">
        <table class="table">
          <thead><tr><th>Row</th><th>Business</th><th>Errors</th></tr></thead>
          <tbody>
            ${invalid.map((r) => `<tr>
              <td>${escapeHtml(r.row_number)}</td>
              <td>${escapeHtml(r.business_name || '—')}</td>
              <td>${escapeHtml(Object.entries(r.errors || {}).map(([f, m]) => `${f}: ${m}`).join('; '))}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}

    ${duplicates.length > 0 ? `
      <h3>Possible duplicates (${duplicates.length}) — will be skipped, never auto-merged</h3>
      <div class="table-wrap mb-3">
        <table class="table">
          <thead><tr><th>Row</th><th>Business</th><th>Matches</th></tr></thead>
          <tbody>
            ${duplicates.map((d) => `<tr>
              <td>${escapeHtml(d.row_number)}</td>
              <td>${escapeHtml(d.business_name)}</td>
              <td>
                ${(d.existing_matches || []).map((m) => `Existing lead: ${escapeHtml(m.business_name)} (${escapeHtml((m.matched_on || []).join(', '))})`).join('<br>')}
                ${(d.within_file_matches || []).map((m) => `Duplicate earlier in file at row ${escapeHtml(m.row_number)} (${escapeHtml(m.matched_on)})`).join('<br>')}
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}

    <h3>Valid rows to import (${rows.length})</h3>
    ${rows.length === 0
      ? '<p class="small muted">No valid new rows to import.</p>'
      : `<div class="table-wrap mb-3" style="max-height:340px;overflow-y:auto">
          <table class="table">
            <thead><tr><th>Row</th><th>Business</th><th>Category</th><th>Area</th><th>Phone</th><th>Website</th></tr></thead>
            <tbody>
              ${rows.slice(0, 100).map((r) => `<tr>
                <td>${escapeHtml(r.row_number)}</td>
                <td class="cell-main">${escapeHtml(r.data.business_name)}</td>
                <td>${escapeHtml(r.data.category)}</td>
                <td>${escapeHtml(r.data.area)}</td>
                <td>${escapeHtml(r.data.phone || '—')}</td>
                <td>${escapeHtml(r.data.website_url || '—')}</td>
              </tr>`).join('')}
            </tbody>
          </table>
          ${rows.length > 100 ? `<p class="small muted" style="padding:8px 12px">Showing first 100 of ${rows.length} valid rows.</p>` : ''}
        </div>`}

    <div class="flex gap-1 items-center flex-wrap">
      <button type="button" class="btn btn-primary" id="confirm-import-btn" ${rows.length === 0 ? 'disabled' : ''}>${icon('check')} Confirm import (${rows.length} row${rows.length === 1 ? '' : 's'})</button>
      <button type="button" class="btn btn-ghost" id="cancel-import-btn">Cancel</button>
    </div>`;

  document.getElementById('confirm-import-btn')?.addEventListener('click', confirmImport);
  document.getElementById('cancel-import-btn')?.addEventListener('click', () => {
    previewData = null;
    els.preview.innerHTML = '';
  });
}

async function previewImport(e) {
  e.preventDefault();
  els.error.innerHTML = '';
  if (!loadedFile) {
    els.error.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>Choose a CSV file first.</span></div>`;
    return;
  }
  setButtonLoading(els.previewBtn, true, 'Checking…');
  try {
    const res = await api.post('/leads/import', {
      file_name: loadedFile.name,
      source_description: els.source.value.trim(),
      csv_text: loadedFile.text,
      mode: 'preview',
    });
    previewData = res.data;
    renderPreview(previewData);
  } catch (err) {
    previewData = null;
    els.preview.innerHTML = '';
    const details = err.details?.missing_columns?.length
      ? ` Missing column(s): ${err.details.missing_columns.join(', ')}.`
      : '';
    els.error.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Could not preview CSV.')}${escapeHtml(details)}</span></div>`;
  } finally {
    setButtonLoading(els.previewBtn, false);
  }
}

async function confirmImport() {
  if (!loadedFile || !previewData) return;
  const btn = document.getElementById('confirm-import-btn');
  setButtonLoading(btn, true, 'Importing…');
  els.error.innerHTML = '';
  try {
    const res = await api.post('/leads/import', {
      file_name: loadedFile.name,
      source_description: els.source.value.trim(),
      csv_text: loadedFile.text,
      mode: 'commit',
    });
    const r = res.data;
    els.preview.innerHTML = `<div class="notice notice-success">${icon('check')}<span><strong>Import complete.</strong> ${escapeHtml(r.imported_count)} lead(s) imported, ${escapeHtml(r.rejected_count)} row(s) skipped (${escapeHtml(r.invalid_count)} invalid, ${escapeHtml(r.duplicate_count)} duplicate). <a href="/leads.html">View leads</a></span></div>`;
    previewData = null;
    loadedFile = null;
    els.file.value = '';
    els.form.reset();
    setFileHint('Choose a .csv file (max 1 MB).');
    toast(`Imported ${r.imported_count} lead(s).`, 'success');
    await loadHistory();
  } catch (err) {
    if (err.details?.fields) {
      els.error.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Import failed.')}</span></div>`;
    } else {
      els.error.innerHTML = `<div class="notice notice-danger">${icon('alert')}<span>${escapeHtml(err.message || 'Import failed.')} Your preview is still shown below; you can try again.</span></div>`;
    }
    setButtonLoading(btn, false);
  }
}

async function loadHistory() {
  try {
    const res = await api.get('/imports');
    const batches = res.data || [];
    if (batches.length === 0) {
      els.history.innerHTML = emptyState({
        iconName: 'upload',
        title: 'No imports yet',
        message: 'Completed CSV imports will be listed here with how many rows were imported and rejected.',
      });
      return;
    }
    els.history.innerHTML = `<div class="table-wrap">
      <table class="table">
        <thead><tr><th>Date</th><th>File</th><th>Source description</th><th>Imported</th><th>Rejected / skipped</th></tr></thead>
        <tbody>
          ${batches.map((b) => `<tr>
            <td class="nowrap">${escapeHtml(formatDateTime(b.created_at))}</td>
            <td class="cell-main">${escapeHtml(b.file_name)}</td>
            <td>${escapeHtml(b.source_description || '—')}</td>
            <td><span class="badge badge-success">${escapeHtml(b.rows_imported)}</span></td>
            <td><span class="badge ${b.rows_rejected > 0 ? 'badge-warning' : 'badge-outline'}">${escapeHtml(b.rows_rejected)}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  } catch (err) {
    els.history.innerHTML = errorState(err.message || 'Could not load import history.', 'retry-history');
    document.getElementById('retry-history')?.addEventListener('click', loadHistory);
  }
}

els.form.addEventListener('submit', previewImport);

els.downloadTemplate.addEventListener('click', () => {
  const csv = `${els.template.textContent}\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'rayaatta-leads-template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

async function init() {
  try {
    await initShell({ title: 'Import Leads', subtitle: 'CSV validation, preview and import history', active: 'imports' });
  } catch (err) {
    els.error.innerHTML = errorState(err.message || 'Could not initialise the app.');
    return;
  }
  loadHistory();
}

init();
