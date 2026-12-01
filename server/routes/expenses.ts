import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { getDb, nowIso, tx } from '../db';
import { HttpError, idParam, notFound, parse } from '../http';
import { expenseQuerySchema, expenseSchema, expenseUpdateSchema } from '../schemas';
import { getExpense, listExpenses } from '../queries';
import { record } from '../activity';
import { UPLOAD_DIR } from '../config';
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '../../shared/constants';
import { formatEGP } from '../../shared/finance';

export const expensesRouter = Router();

function assertRefs(categoryId: number, paidBy: number) {
  const db = getDb();
  const cat = db.prepare('SELECT id, archived FROM categories WHERE id = ?').get(categoryId) as { id: number; archived: number } | undefined;
  if (!cat) throw new HttpError(400, 'Unknown category.', { fields: { categoryId: 'Unknown category' } });
  const partner = db.prepare('SELECT id FROM users WHERE id = ?').get(paidBy);
  if (!partner) throw new HttpError(400, 'Paid-by must be one of the two partners.', { fields: { paidBy: 'Unknown partner' } });
  return cat;
}

expensesRouter.get('/', (req, res) => {
  const f = parse(expenseQuerySchema, req.query);
  res.json(listExpenses(f));
});

expensesRouter.get('/:id', (req, res) => {
  const e = getExpense(idParam(req));
  if (!e) throw notFound('Expense');
  res.json(e);
});

expensesRouter.post('/', (req, res) => {
  const body = parse(expenseSchema, req.body);
  const cat = assertRefs(body.categoryId, body.paidBy);
  if (cat.archived) throw new HttpError(400, 'That category is archived.', { fields: { categoryId: 'Archived category' } });
  const me = req.user!;
  const now = nowIso();
  const id = Number(
    getDb()
      .prepare(
        `INSERT INTO expenses (title, description, amount_cents, payment_date, category_id, paid_by, notes, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(body.title, body.description, body.amount, body.paymentDate, body.categoryId, body.paidBy, body.notes, me.id, me.id, now, now)
      .lastInsertRowid,
  );
  const created = getExpense(id)!;
  record(me, 'create', 'expense', id, `${me.name} added "${created.title}" — ${formatEGP(created.amountCents)} paid by ${created.paidBy.name}`, undefined, created);
  res.status(201).json(created);
});

expensesRouter.put('/:id', (req, res) => {
  const id = idParam(req);
  const body = parse(expenseUpdateSchema, req.body);
  const me = req.user!;
  const before = getExpense(id);
  if (!before) throw notFound('Expense');
  if (before.version !== body.version) {
    throw new HttpError(409, `This expense was changed by ${before.updatedBy.name} while you were editing. Reload to see the latest version.`, {
      latest: before,
    });
  }
  assertRefs(body.categoryId, body.paidBy);
  const info = getDb()
    .prepare(
      `UPDATE expenses SET title = ?, description = ?, amount_cents = ?, payment_date = ?, category_id = ?, paid_by = ?, notes = ?,
         updated_by = ?, updated_at = ?, version = version + 1
       WHERE id = ? AND version = ? AND deleted_at IS NULL`,
    )
    .run(body.title, body.description, body.amount, body.paymentDate, body.categoryId, body.paidBy, body.notes, me.id, nowIso(), id, body.version);
  if (Number(info.changes) !== 1) throw new HttpError(409, 'This expense was changed by your partner. Reload and try again.');
  const after = getExpense(id)!;
  record(me, 'update', 'expense', id, `${me.name} edited "${after.title}"${describeChanges(before, after)}`, before, after);
  res.json(after);
});

expensesRouter.delete('/:id', (req, res) => {
  const id = idParam(req);
  const me = req.user!;
  const before = getExpense(id);
  if (!before) throw notFound('Expense');
  getDb().prepare('UPDATE expenses SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL').run(nowIso(), me.id, id);
  record(me, 'delete', 'expense', id, `${me.name} deleted "${before.title}" (${formatEGP(before.amountCents)})`, before);
  res.json({ ok: true });
});

expensesRouter.post('/:id/restore', (req, res) => {
  const id = idParam(req);
  const me = req.user!;
  const info = getDb().prepare('UPDATE expenses SET deleted_at = NULL, deleted_by = NULL, version = version + 1 WHERE id = ? AND deleted_at IS NOT NULL').run(id);
  if (Number(info.changes) !== 1) throw notFound('Deleted expense');
  const after = getExpense(id)!;
  record(me, 'restore', 'expense', id, `${me.name} restored "${after.title}" (${formatEGP(after.amountCents)})`, undefined, after);
  res.json(after);
});

function describeChanges(a: NonNullable<ReturnType<typeof getExpense>>, b: NonNullable<ReturnType<typeof getExpense>>) {
  const parts: string[] = [];
  if (a.amountCents !== b.amountCents) parts.push(`amount ${formatEGP(a.amountCents)} → ${formatEGP(b.amountCents)}`);
  if (a.paidBy.id !== b.paidBy.id) parts.push(`paid by ${a.paidBy.name} → ${b.paidBy.name}`);
  if (a.category.id !== b.category.id) parts.push(`category ${a.category.name} → ${b.category.name}`);
  if (a.paymentDate !== b.paymentDate) parts.push(`date ${a.paymentDate} → ${b.paymentDate}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

// ---------------------------------------------------------------- attachments

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${ALLOWED_UPLOAD_TYPES[file.mimetype] ?? ''}`),
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_UPLOAD_TYPES[file.mimetype]) cb(null, true);
    else cb(new HttpError(415, 'Only PDF and image files (JPG, PNG, WEBP, GIF, HEIC) are allowed.'));
  },
});

expensesRouter.post('/:id/attachments', upload.array('files', 5), (req, res) => {
  const id = idParam(req);
  const me = req.user!;
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const expense = getExpense(id);
  if (!expense) {
    files.forEach((f) => fs.rmSync(f.path, { force: true }));
    throw notFound('Expense');
  }
  if (!files.length) throw new HttpError(400, 'No files received.');
  tx(() => {
    const insert = getDb().prepare(
      'INSERT INTO attachments (expense_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const f of files) insert.run(id, path.basename(f.originalname).slice(0, 200), f.filename, f.mimetype, f.size, me.id, nowIso());
  });
  record(me, 'attach', 'expense', id, `${me.name} attached ${files.length} file${files.length > 1 ? 's' : ''} to "${expense.title}"`);
  res.status(201).json(getExpense(id));
});
