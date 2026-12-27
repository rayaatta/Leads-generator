import { getDefaultStore } from '../database/json-store.js';
import { getSessionUser } from '../services/auth/auth-service.js';
import { ApiError, asyncHandler } from '../utils/http.js';

// The browser holds a random session token in an httpOnly cookie; only its
// SHA-256 hash is stored in the JSON data file.
export const SESSION_COOKIE = 'rayaatta_session';

export function extractSessionToken(req) {
  // Prefer the httpOnly cookie; also accept a Bearer token for API clients/tests.
  const header = req.headers?.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return req.cookies?.[SESSION_COOKIE] || null;
}

// Verifies the local session and attaches:
//   req.user       -> { id, email, name }
//   req.supabase   -> JSON store query interface (kept name to minimise churn)
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractSessionToken(req);
  if (!token) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
  }
  const store = req.store || getDefaultStore();
  const user = await getSessionUser(store, token);
  if (!user) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Your session is invalid or has expired. Please sign in again.');
  }
  req.user = { id: user.id, email: user.email, name: user.name };
  req.supabase = store;
  req.sessionToken = token;
  next();
});

export function setSessionCookie(res, token, maxAgeMs, cookieSecure) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearAuthCookies(res, cookieSecure) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    path: '/',
  });
}
