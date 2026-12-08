import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { ApiError } from './db';

export const SESSION_COOKIE = 'cafe_staff';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const IP_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map();

// Dev fallback only; production must set STAFF_SESSION_SECRET.
function sessionSecret() {
  const secret = process.env.STAFF_SESSION_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') throw new ApiError('STAFF_SESSION_SECRET is not set', 500);
  return 'bosslabs-cafe-dev-session-key';
}

function sign(payload) {
  return crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function createSessionToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token) {
  if (typeof token !== 'string') return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number(exp) > Date.now();
  } catch {
    return false;
  }
}

export function sessionCookie() {
  return {
    name: SESSION_COOKIE,
    value: createSessionToken(),
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export function isStaff() {
  return verifySessionToken(cookies().get(SESSION_COOKIE)?.value);
}

export function requireStaff() {
  if (!isStaff()) throw new ApiError('Staff sign-in required', 401);
}

export function assertSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const host = request.headers.get('host');
  try {
    if (new URL(origin).host !== host) throw new ApiError('Cross-site request blocked', 403);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('Cross-site request blocked', 403);
  }
}

export function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'local';
}

export function checkLoginRateLimit(ip) {
  const now = Date.now();
  const record = failures.get(ip) || [];
  const recent = record.filter((t) => now - t < IP_WINDOW_MS);
  failures.set(ip, recent);
  if (recent.length >= MAX_FAILURES) {
    const minutes = Math.ceil((IP_WINDOW_MS - (now - recent[0])) / 60000);
    throw new ApiError(`Too many wrong PIN attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 429);
  }
}

export function recordLoginFailure(ip) {
  const record = failures.get(ip) || [];
  record.push(Date.now());
  failures.set(ip, record);
}

export function clearLoginFailures(ip) {
  failures.delete(ip);
}
