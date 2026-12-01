import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { getDb, nowIso } from './db';
import { COOKIE_SECURE, SESSION_DAYS, TRUST_PROXY } from './config';
import { HttpError } from './http';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export const SESSION_COOKIE = 'bl_sid';

export interface AuthUser {
  id: number;
  slot: number;
  name: string;
  email: string;
  phone: string | null;
  title: string | null;
  color: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
    sessionId?: string;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, saltB64, hashB64] = stored.split('$');
  if (algo !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(expected, actual);
}

/** A dummy hash so login timing does not reveal whether an email exists. */
let dummyHash: Promise<string> | null = null;
export function getDummyHash() {
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummyHash;
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(res: Response, userId: number, userAgent?: string) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  getDb()
    .prepare('INSERT INTO sessions (id, user_id, user_agent, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sha256(token), userId, userAgent?.slice(0, 300) ?? null, now.toISOString(), now.toISOString(), expires.toISOString());
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: COOKIE_SECURE,
    expires,
    path: '/',
  });
}

export function destroySession(req: Request, res: Response) {
  if (req.sessionId) getDb().prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionId);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function userById(id: number): AuthUser | undefined {
  return getDb().prepare('SELECT id, slot, name, email, phone, title, color FROM users WHERE id = ?').get(id) as AuthUser | undefined;
}

export function resolveSession(req: Request): AuthUser | undefined {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string') return undefined;
  const id = sha256(token);
  const db = getDb();
  const row = db.prepare('SELECT user_id, expires_at, last_seen FROM sessions WHERE id = ?').get(id) as
    | { user_id: number; expires_at: string; last_seen: string }
    | undefined;
  if (!row) return undefined;
  if (row.expires_at < nowIso()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return undefined;
  }
  // Touch at most once a minute to avoid write amplification.
  if (Date.now() - Date.parse(row.last_seen) > 60_000) db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(nowIso(), id);
  req.sessionId = id;
  return userById(row.user_id);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const user = resolveSession(req);
  if (!user) return next(new HttpError(401, 'Please sign in to continue.'));
  req.user = user;
  next();
}

/** Blocks cross-site state-changing requests (defence in depth on top of SameSite cookies). */
export function sameOriginGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    // Behind a trusted proxy the public host arrives in X-Forwarded-Host.
    const forwarded = TRUST_PROXY ? String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim() : '';
    const host = forwarded || req.headers.host;
    try {
      if (new URL(origin).host !== host) return next(new HttpError(403, 'Cross-origin request blocked.'));
    } catch {
      return next(new HttpError(403, 'Invalid origin.'));
    }
  }
  next();
}

/** Simple in-memory limiter for login attempts (per IP + email). */
const attempts = new Map<string, { count: number; resetAt: number }>();
export function checkLoginRate(key: string) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return;
  }
  entry.count += 1;
  if (entry.count > 10) {
    const mins = Math.ceil((entry.resetAt - now) / 60_000);
    throw new HttpError(429, `Too many sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
}
export function clearLoginRate(key: string) {
  attempts.delete(key);
}
