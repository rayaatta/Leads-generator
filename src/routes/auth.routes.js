import { Router } from 'express';
import { env } from '../config/environment.js';
import { getDefaultStore } from '../database/json-store.js';
import {
  clearAuthCookies,
  extractSessionToken,
  requireAuth,
  setSessionCookie,
} from '../middleware/auth.js';
import { validateAuthInput } from '../middleware/validate.js';
import {
  authenticateUser,
  createSession,
  deleteSession,
  getSessionUser,
  publicUser,
  signupUser,
} from '../services/auth/auth-service.js';
import { ApiError, asyncHandler, ok } from '../utils/http.js';

const router = Router();

function storeFor(req) {
  return req.store || getDefaultStore();
}

router.post('/signup', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateAuthInput(req.body, { signup: true });
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const store = storeFor(req);
  const user = await signupUser(store, value);
  const session = await createSession(store, user.id);
  setSessionCookie(res, session.token, session.maxAgeMs, env.cookieSecure);
  return ok(res, { user: publicUser(user), requires_confirmation: false }, 201);
}));

router.post('/login', asyncHandler(async (req, res) => {
  const { ok: valid, errors, value } = validateAuthInput(req.body);
  if (!valid) throw new ApiError(400, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', { fields: errors });

  const store = storeFor(req);
  const user = await authenticateUser(store, value);
  const session = await createSession(store, user.id);
  setSessionCookie(res, session.token, session.maxAgeMs, env.cookieSecure);
  return ok(res, { user: publicUser(user) });
}));

// The session cookie is long-lived, but this endpoint lets the frontend recover
// silently after a 401 by confirming/refreshing the httpOnly cookie.
router.post('/refresh', asyncHandler(async (req, res) => {
  const token = extractSessionToken(req);
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'No session available.');
  const store = storeFor(req);
  const user = await getSessionUser(store, token);
  if (!user) {
    clearAuthCookies(res, env.cookieSecure);
    throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired. Please sign in again.');
  }
  setSessionCookie(res, token, 30 * 24 * 60 * 60 * 1000, env.cookieSecure);
  return ok(res, { user: publicUser(user) });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const token = extractSessionToken(req);
  if (token) {
    try {
      await deleteSession(storeFor(req), token);
    } catch {
      // Even if storage is unavailable, always clear the browser cookie.
    }
  }
  clearAuthCookies(res, env.cookieSecure);
  return ok(res, { logged_out: true });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { user: req.user });
}));

export default router;
