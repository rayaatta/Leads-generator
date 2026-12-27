import { api } from './api.js';
import { escapeHtml, setButtonLoading } from './ui.js';

const els = {
  form: document.getElementById('auth-form'),
  tabLogin: document.getElementById('tab-login'),
  tabSignup: document.getElementById('tab-signup'),
  nameGroup: document.getElementById('name-group'),
  name: document.getElementById('auth-name'),
  email: document.getElementById('auth-email'),
  password: document.getElementById('auth-password'),
  submit: document.getElementById('auth-submit'),
  heading: document.getElementById('auth-heading'),
  subheading: document.getElementById('auth-subheading'),
  notice: document.getElementById('auth-notice'),
  passwordHint: document.getElementById('password-hint'),
};

let mode = 'login';

function setNotice(html, type = 'warning') {
  els.notice.innerHTML = html ? `<div class="notice notice-${type}"><span>${html}</span></div>` : '';
}

function clearFieldErrors() {
  for (const field of ['name', 'email', 'password']) {
    const errEl = document.getElementById(`err-${field}`);
    if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    const input = document.getElementById(`auth-${field}`);
    if (input) input.classList.remove('invalid');
  }
}

function showFieldErrors(fields) {
  for (const [field, message] of Object.entries(fields || {})) {
    const errEl = document.getElementById(`err-${field}`);
    const input = document.getElementById(`auth-${field}`);
    if (errEl) { errEl.textContent = message; errEl.classList.remove('hidden'); }
    if (input) input.classList.add('invalid');
  }
}

function setMode(next) {
  mode = next;
  const isSignup = mode === 'signup';
  els.tabLogin.classList.toggle('active', !isSignup);
  els.tabSignup.classList.toggle('active', isSignup);
  els.tabLogin.setAttribute('aria-selected', String(!isSignup));
  els.tabSignup.setAttribute('aria-selected', String(isSignup));
  els.nameGroup.classList.toggle('hidden', !isSignup);
  els.name.required = isSignup;
  els.heading.textContent = isSignup ? 'Create your account' : 'Welcome back';
  els.subheading.textContent = isSignup
    ? 'Set up your Rayaatta Leads workspace. It only takes a minute.'
    : 'Sign in to manage your leads, pipeline and follow-ups.';
  els.submit.textContent = isSignup ? 'Create account' : 'Sign in';
  els.password.autocomplete = isSignup ? 'new-password' : 'current-password';
  clearFieldErrors();
}

els.tabLogin.addEventListener('click', () => setMode('login'));
els.tabSignup.addEventListener('click', () => setMode('signup'));

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFieldErrors();

  const payload = {
    email: els.email.value.trim(),
    password: els.password.value,
  };
  if (mode === 'signup') payload.name = els.name.value.trim();

  const errors = {};
  if (mode === 'signup' && !payload.name) errors.name = 'Name is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) errors.email = 'Enter a valid email address.';
  if (payload.password.length < 8) errors.password = 'Password must be at least 8 characters.';
  if (Object.keys(errors).length > 0) {
    showFieldErrors(errors);
    return;
  }

  setButtonLoading(els.submit, true, mode === 'signup' ? 'Creating account…' : 'Signing in…');
  try {
    const res = await api.post(mode === 'signup' ? '/auth/signup' : '/auth/login', payload);
    if (mode === 'signup' && res.data?.requires_confirmation) {
      setNotice(escapeHtml(res.message || 'Account created. Please check your email to confirm, then sign in.'), 'success');
      els.password.value = '';
      setMode('login');
      return;
    }
    location.href = '/index.html';
  } catch (err) {
    if (err.details?.fields) showFieldErrors(err.details.fields);
    setNotice(escapeHtml(err.message || 'Sign in failed. Please try again.'), 'danger');
  } finally {
    setButtonLoading(els.submit, false);
    if (mode === 'signup') els.submit.textContent = 'Create account';
    else els.submit.textContent = 'Sign in';
  }
});

async function init() {
  const stored = sessionStorage.getItem('rl_login_notice');
  if (stored) {
    sessionStorage.removeItem('rl_login_notice');
    setNotice(escapeHtml(stored), 'warning');
  }

  try {
    const health = await api.get('/health');
    const cfg = health.data?.config;
    // JSON-file storage needs no external credentials; only disable the form
    // if the server explicitly reports that local storage is unavailable.
    if (cfg?.storage && cfg.storage.configured === false) {
      setNotice(`<strong>Local data storage is not available.</strong> ${escapeHtml(cfg.storage.message || '')}`, 'warning');
      els.submit.disabled = true;
    }
  } catch {
    setNotice('Could not reach the server. Check that the app is running.', 'danger');
  }

  // If already signed in, go straight to the dashboard.
  try {
    await api.get('/auth/me');
    location.replace('/index.html');
  } catch {
    // Not signed in — stay on login page.
  }
}

init();
