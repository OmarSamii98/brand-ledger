import { Router } from 'express';
import crypto from 'node:crypto';
import { getDb, getMeta, nowIso, setMeta, tx } from '../db';
import {
  checkLoginRate,
  clearLoginRate,
  createSession,
  destroySession,
  getDummyHash,
  hashPassword,
  requireAuth,
  resolveSession,
  userById,
  verifyPassword,
} from '../auth';
import { HttpError, parse } from '../http';
import { loginSchema, passwordChangeSchema, profileSchema, setupSchema } from '../schemas';
import { SETUP_TOKEN } from '../config';
import { PARTNER_COLORS } from '../../shared/constants';
import { record } from '../activity';
import { getPartners } from '../queries';
import { onlineUserIds } from '../realtime';

export const authRouter = Router();

function userCount() {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
}

authRouter.get('/setup/status', (_req, res) => {
  res.json({ needsSetup: userCount() === 0, requiresToken: Boolean(SETUP_TOKEN), brandName: getMeta('brand_name') });
});

/** First-run: creates exactly two partner accounts. Locked forever afterwards. */
authRouter.post('/setup', async (req, res) => {
  const body = parse(setupSchema, req.body);
  if (SETUP_TOKEN) {
    const given = Buffer.from(body.setupToken ?? '');
    const expected = Buffer.from(SETUP_TOKEN);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw new HttpError(403, 'Invalid setup token.');
  }
  const hashes = await Promise.all(body.partners.map((p) => hashPassword(p.password)));
  const ids = tx(() => {
    if (userCount() > 0) throw new HttpError(409, 'The workspace has already been set up.');
    const insert = getDb().prepare(
      'INSERT INTO users (slot, name, email, password_hash, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const now = nowIso();
    const created = body.partners.map((p, i) => Number(insert.run(i + 1, p.name, p.email, hashes[i], PARTNER_COLORS[i], now, now).lastInsertRowid));
    setMeta('brand_name', body.brandName);
    return created;
  });
  const me = userById(ids[0])!;
  record(me, 'setup', 'settings', null, `Workspace "${body.brandName}" created for ${body.partners.map((p) => p.name).join(' & ')}`);
  createSession(res, me.id, req.headers['user-agent']);
  res.status(201).json({ user: me });
});

authRouter.post('/auth/login', async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const key = `${req.ip}|${email}`;
  checkLoginRate(key);
  const row = getDb().prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email) as { id: number; password_hash: string } | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? (await getDummyHash()));
  if (!row || !ok) throw new HttpError(401, 'Incorrect email or password.');
  clearLoginRate(key);
  createSession(res, row.id, req.headers['user-agent']);
  res.json({ user: userById(row.id) });
});

authRouter.post('/auth/logout', (req, res) => {
  resolveSession(req);
  destroySession(req, res);
  res.json({ ok: true });
});

authRouter.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user, partners: getPartners(), brandName: getMeta('brand_name'), online: onlineUserIds() });
});

authRouter.put('/auth/profile', requireAuth, (req, res) => {
  const body = parse(profileSchema, req.body);
  const me = req.user!;
  const clash = getDb().prepare('SELECT id FROM users WHERE email = ? AND id <> ?').get(body.email, me.id);
  if (clash) throw new HttpError(409, 'That email is already used by your partner.', { fields: { email: 'Already in use' } });
  getDb()
    .prepare('UPDATE users SET name = ?, email = ?, phone = ?, title = ?, color = ?, updated_at = ? WHERE id = ?')
    .run(body.name, body.email, body.phone, body.title, body.color, nowIso(), me.id);
  const updated = userById(me.id)!;
  record(updated, 'update', 'user', me.id, `${updated.name} updated their profile`, me, updated);
  res.json({ user: updated });
});

authRouter.put('/auth/password', requireAuth, async (req, res) => {
  const body = parse(passwordChangeSchema, req.body);
  const me = req.user!;
  const row = getDb().prepare('SELECT password_hash FROM users WHERE id = ?').get(me.id) as { password_hash: string };
  if (!(await verifyPassword(body.currentPassword, row.password_hash)))
    throw new HttpError(400, 'Current password is incorrect.', { fields: { currentPassword: 'Incorrect password' } });
  const hash = await hashPassword(body.newPassword);
  tx(() => {
    getDb().prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, nowIso(), me.id);
    // Sign out every other device.
    getDb().prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(me.id, req.sessionId ?? '');
  });
  record(me, 'password', 'user', me.id, `${me.name} changed their password`);
  res.json({ ok: true });
});

authRouter.post('/auth/logout-others', requireAuth, (req, res) => {
  const info = getDb().prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(req.user!.id, req.sessionId ?? '');
  res.json({ ok: true, removed: Number(info.changes) });
});
