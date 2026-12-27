import crypto from 'node:crypto';
import { ApiError } from '../../utils/http.js';

// Local authentication: passwords are hashed with Node's built-in scrypt and
// a per-user random salt. Sessions are random tokens; only their SHA-256 hash
// is stored in the JSON data file, while the raw token lives in an httpOnly
// cookie. No external auth service or extra dependency is needed.

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SCRYPT_KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  let expected;
  try {
    expected = Buffer.from(expectedHex, 'hex');
  } catch {
    return false;
  }
  const actual = crypto.scryptSync(String(password), salt, expected.length || SCRYPT_KEYLEN);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name };
}

export async function findUserByEmail(store, email) {
  const { data, error } = await store
    .from('users')
    .select('*')
    .eq('email', String(email).toLowerCase())
    .maybeSingle();
  if (error) throw new ApiError(500, 'STORAGE_ERROR', 'Could not load account.');
  return data || null;
}

export async function signupUser(store, { name, email, password }) {
  const normalizedEmail = String(email).toLowerCase();
  const existing = await findUserByEmail(store, normalizedEmail);
  if (existing) {
    throw new ApiError(400, 'SIGNUP_FAILED', 'An account with this email already exists. Try signing in.');
  }
  const now = new Date().toISOString();
  const { data: user, error } = await store
    .from('users')
    .insert({
      name,
      email: normalizedEmail,
      password_hash: hashPassword(password),
      created_at: now,
      updated_at: now,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') {
      throw new ApiError(400, 'SIGNUP_FAILED', 'An account with this email already exists. Try signing in.');
    }
    throw new ApiError(500, 'STORAGE_ERROR', 'Could not create account.');
  }
  return user;
}

export async function authenticateUser(store, { email, password }) {
  const user = await findUserByEmail(store, email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  return user;
}

export async function createSession(store, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  const { error } = await store.from('sessions').insert({
    user_id: userId,
    token_hash: hashToken(token),
    created_at: now.toISOString(),
    expires_at: expiresAt,
  });
  if (error) throw new ApiError(500, 'STORAGE_ERROR', 'Could not create session.');
  return { token, expiresAt, maxAgeMs: SESSION_TTL_MS };
}

export async function getSessionUser(store, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const { data: session, error } = await store
    .from('sessions')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle();
  if (error || !session) return null;
  if (!session.expires_at || new Date(session.expires_at).getTime() <= Date.now()) {
    await store.from('sessions').delete().eq('id', session.id);
    return null;
  }
  const { data: user, error: userError } = await store
    .from('users')
    .select('*')
    .eq('id', session.user_id)
    .maybeSingle();
  if (userError || !user) return null;
  return user;
}

export async function deleteSession(store, token) {
  if (!token) return;
  await store.from('sessions').delete().eq('token_hash', hashToken(token));
}

export async function deleteUserSessions(store, userId) {
  await store.from('sessions').delete().eq('user_id', userId);
}
