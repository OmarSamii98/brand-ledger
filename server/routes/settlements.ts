import { Router } from 'express';
import { getDb, nowIso } from '../db';
import { HttpError, idParam, notFound, parse } from '../http';
import { settlementSchema } from '../schemas';
import { getPartners, listSettlements, loadFinance } from '../queries';
import { record } from '../activity';
import { formatEGP } from '../../shared/finance';

export const settlementsRouter = Router();

/** Settlement status + history. Reimbursements never touch brand-expense totals. */
settlementsRouter.get('/', (_req, res) => {
  res.json({ summary: loadFinance(), settlements: listSettlements() });
});

settlementsRouter.post('/', (req, res) => {
  const body = parse(settlementSchema, req.body);
  const me = req.user!;
  const partners = getPartners();
  const from = partners.find((p) => p.id === body.fromUserId);
  const to = partners.find((p) => p.id === body.toUserId);
  if (!from || !to) throw new HttpError(400, 'Settlements must be between the two partners.');
  const id = Number(
    getDb()
      .prepare(
        `INSERT INTO settlements (from_user_id, to_user_id, amount_cents, settlement_date, method, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(from.id, to.id, body.amount, body.date, body.method, body.notes, me.id, nowIso()).lastInsertRowid,
  );
  const summary = loadFinance();
  record(me, 'create', 'settlement', id, `${me.name} recorded a reimbursement: ${from.name} paid ${to.name} ${formatEGP(body.amount)}`, undefined, {
    id,
    ...body,
  });
  res.status(201).json({ id, summary });
});

settlementsRouter.delete('/:id', (req, res) => {
  const id = idParam(req);
  const me = req.user!;
  const row = listSettlements().find((s) => s.id === id);
  if (!row) throw notFound('Settlement');
  getDb().prepare('UPDATE settlements SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(nowIso(), me.id, id);
  record(me, 'delete', 'settlement', id, `${me.name} removed a reimbursement of ${formatEGP(row.amountCents)} (${row.fromName} → ${row.toName})`, row);
  res.json({ ok: true, summary: loadFinance() });
});
