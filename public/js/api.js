// Thin Fetch API wrapper. Uses httpOnly session cookies (credentials: include),
// so no access tokens are ever stored in localStorage.

export class ApiClientError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler = null;
let refreshInFlight = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

// Ask the backend to rotate the session using the httpOnly refresh cookie.
async function tryRefreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

export async function apiRequest(path, { method = 'GET', body, signal, headers = {}, _retried = false } = {}) {
  const options = {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json', ...headers },
    signal,
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection and try again.');
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  // If the short-lived access cookie expired, try one silent refresh and retry.
  if (response.status === 401 && !path.startsWith('/auth/') && !_retried) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest(path, { method, body, signal, headers, _retried: true });
    }
  }

  if (!response.ok) {
    const error = payload?.error || {};
    const apiError = new ApiClientError(
      response.status,
      error.code || 'REQUEST_FAILED',
      error.message || `Request failed (${response.status}).`,
      error.details
    );
    if (response.status === 401 && !path.startsWith('/auth/')) {
      if (unauthorizedHandler) unauthorizedHandler();
    }
    throw apiError;
  }

  return payload || { data: null };
}

export const api = {
  get: (path, opts) => apiRequest(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => apiRequest(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => apiRequest(path, { ...opts, method: 'PATCH', body }),
  delete: (path, opts) => apiRequest(path, { ...opts, method: 'DELETE' }),
};

export function queryString(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}
