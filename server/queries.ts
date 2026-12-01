import { getDb } from './db';
import { computeFinance, type FinanceSummary } from '../shared/finance';

export interface PartnerRow {
  id: number;
  slot: number;
  name: string;
  email: string;
  phone: string | null;
  title: string | null;
  color: string;
}

export function getPartners(): PartnerRow[] {
  return getDb().prepare('SELECT id, slot, name, email, phone, title, color FROM users ORDER BY slot').all() as unknown as PartnerRow[];
}

/** All-time financial position computed from live (non-deleted) records. */
export function loadFinance(): FinanceSummary {
  const db = getDb();
  const partners = getPartners();
  const expenses = db
    .prepare('SELECT paid_by AS paidBy, amount_cents AS amountCents FROM expenses WHERE deleted_at IS NULL')
    .all() as unknown as { paidBy: number; amountCents: number }[];
  const settlements = db
    .prepare('SELECT from_user_id AS fromUserId, to_user_id AS toUserId, amount_cents AS amountCents FROM settlements WHERE deleted_at IS NULL')
    .all() as unknown as { fromUserId: number; toUserId: number; amountCents: number }[];
  return computeFinance({ partners, expenses, settlements });
}

// ---------------------------------------------------------------- expenses

export interface ExpenseFilters {
  partner?: number;
  category?: number;
  from?: string;
  to?: string;
  q?: string;
  sort?: 'date' | 'amount' | 'created';
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
  includeDeleted?: boolean;
}

const EXPENSE_SELECT = `
  SELECT e.id, e.title, e.description, e.amount_cents AS amountCents, e.payment_date AS paymentDate,
         e.notes, e.version, e.created_at AS createdAt, e.updated_at AS updatedAt, e.deleted_at AS deletedAt,
         e.category_id AS categoryId, c.name AS categoryName, c.color AS categoryColor, c.cost_group AS costGroup,
         e.paid_by AS paidById, pu.name AS paidByName, pu.slot AS paidBySlot, pu.color AS paidByColor,
         e.created_by AS createdById, cu.name AS createdByName,
         e.updated_by AS updatedById, uu.name AS updatedByName,
         (SELECT COUNT(*) FROM attachments a WHERE a.expense_id = e.id) AS attachmentCount
  FROM expenses e
  JOIN categories c ON c.id = e.category_id
  JOIN users pu ON pu.id = e.paid_by
  JOIN users cu ON cu.id = e.created_by
  JOIN users uu ON uu.id = e.updated_by`;

function buildWhere(f: ExpenseFilters) {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (!f.includeDeleted) where.push('e.deleted_at IS NULL');
  if (f.partner) (where.push('e.paid_by = ?'), params.push(f.partner));
  if (f.category) (where.push('e.category_id = ?'), params.push(f.category));
  if (f.from) (where.push('e.payment_date >= ?'), params.push(f.from));
  if (f.to) (where.push('e.payment_date <= ?'), params.push(f.to));
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push(`(e.title LIKE ? ESCAPE '\\' OR e.description LIKE ? ESCAPE '\\' OR e.notes LIKE ? ESCAPE '\\')`);
    params.push(like, like, like);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function listExpenses(f: ExpenseFilters) {
  const db = getDb();
  const { sql, params } = buildWhere(f);
  const dir = f.order === 'asc' ? 'ASC' : 'DESC';
  const orderBy =
    f.sort === 'amount'
      ? `e.amount_cents ${dir}, e.payment_date DESC, e.id DESC`
      : f.sort === 'created'
        ? `e.created_at ${dir}, e.id ${dir}`
        : `e.payment_date ${dir}, e.id ${dir}`;
  const pageSize = Math.min(Math.max(f.pageSize ?? 50, 1), 500);
  const page = Math.max(f.page ?? 1, 1);

  const agg = db
    .prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(e.amount_cents),0) AS totalCents FROM expenses e ${sql}`)
    .get(...params) as { count: number; totalCents: number };

  const items = db
    .prepare(`${EXPENSE_SELECT} ${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(shapeExpense);

  return { items, page, pageSize, total: agg.count, totalCents: agg.totalCents, pages: Math.max(1, Math.ceil(agg.count / pageSize)) };
}

export function allExpensesForExport(f: ExpenseFilters) {
  const { sql, params } = buildWhere(f);
  return getDb()
    .prepare(`${EXPENSE_SELECT} ${sql} ORDER BY e.payment_date ASC, e.id ASC`)
    .all(...params)
    .map(shapeExpense);
}

export function getExpense(id: number, includeDeleted = false) {
  const row = getDb()
    .prepare(`${EXPENSE_SELECT} WHERE e.id = ? ${includeDeleted ? '' : 'AND e.deleted_at IS NULL'}`)
    .get(id);
  if (!row) return undefined;
  const expense = shapeExpense(row);
  return { ...expense, attachments: listAttachments(id) };
}

export function listAttachments(expenseId: number) {
  return getDb()
    .prepare(
      `SELECT a.id, a.original_name AS name, a.mime_type AS mimeType, a.size_bytes AS size, a.created_at AS createdAt, u.name AS uploadedBy
       FROM attachments a JOIN users u ON u.id = a.uploaded_by WHERE a.expense_id = ? ORDER BY a.id`,
    )
    .all(expenseId);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function shapeExpense(r: any) {
  return {
    id: r.id as number,
    title: r.title as string,
    description: r.description as string | null,
    amountCents: r.amountCents as number,
    paymentDate: r.paymentDate as string,
    notes: r.notes as string | null,
    version: r.version as number,
    createdAt: r.createdAt as string,
    updatedAt: r.updatedAt as string,
    deletedAt: r.deletedAt as string | null,
    category: { id: r.categoryId as number, name: r.categoryName as string, color: r.categoryColor as string, group: r.costGroup as string },
    paidBy: { id: r.paidById as number, name: r.paidByName as string, slot: r.paidBySlot as number, color: r.paidByColor as string },
    createdBy: { id: r.createdById as number, name: r.createdByName as string },
    updatedBy: { id: r.updatedById as number, name: r.updatedByName as string },
    attachmentCount: r.attachmentCount as number,
  };
}

export type Expense = ReturnType<typeof shapeExpense>;

// ---------------------------------------------------------------- settlements

export function listSettlements() {
  return getDb()
    .prepare(
      `SELECT s.id, s.amount_cents AS amountCents, s.settlement_date AS date, s.method, s.notes, s.created_at AS createdAt,
              s.from_user_id AS fromId, f.name AS fromName, f.color AS fromColor,
              s.to_user_id AS toId, t.name AS toName, t.color AS toColor,
              c.name AS createdByName
       FROM settlements s
       JOIN users f ON f.id = s.from_user_id
       JOIN users t ON t.id = s.to_user_id
       JOIN users c ON c.id = s.created_by
       WHERE s.deleted_at IS NULL
       ORDER BY s.settlement_date DESC, s.id DESC`,
    )
    .all() as unknown as SettlementRow[];
}

export interface SettlementRow {
  id: number;
  amountCents: number;
  date: string;
  method: string | null;
  notes: string | null;
  createdAt: string;
  fromId: number;
  fromName: string;
  fromColor: string;
  toId: number;
  toName: string;
  toColor: string;
  createdByName: string;
}

// ---------------------------------------------------------------- reports

export function buildReport(from?: string, to?: string) {
  const db = getDb();
  const partners = getPartners();
  const where = ['e.deleted_at IS NULL'];
  const params: string[] = [];
  if (from) (where.push('e.payment_date >= ?'), params.push(from));
  if (to) (where.push('e.payment_date <= ?'), params.push(to));
  const W = `WHERE ${where.join(' AND ')}`;

  const totals = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents),0) AS totalCents FROM expenses e ${W}`).get(...params) as {
    count: number;
    totalCents: number;
  };
  const pct = (v: number) => (totals.totalCents > 0 ? (v / totals.totalCents) * 100 : 0);

  const byCategory = (
    db
      .prepare(
        `SELECT c.id AS categoryId, c.name, c.color, c.cost_group AS "group", SUM(e.amount_cents) AS totalCents, COUNT(*) AS count
         FROM expenses e JOIN categories c ON c.id = e.category_id ${W}
         GROUP BY c.id ORDER BY totalCents DESC`,
      )
      .all(...params) as unknown as { categoryId: number; name: string; color: string; group: string; totalCents: number; count: number }[]
  ).map((r) => ({ ...r, pct: pct(r.totalCents) }));

  const monthRows = db
    .prepare(
      `SELECT substr(e.payment_date, 1, 7) AS month, e.paid_by AS partnerId, SUM(e.amount_cents) AS cents
       FROM expenses e ${W} GROUP BY month, e.paid_by ORDER BY month`,
    )
    .all(...params) as unknown as { month: string; partnerId: number; cents: number }[];
  const monthly = fillMonths(monthRows.map((r) => r.month)).map((month) => {
    const byPartner: Record<number, number> = {};
    for (const p of partners) byPartner[p.id] = 0;
    for (const r of monthRows) if (r.month === month) byPartner[r.partnerId] = r.cents;
    return { month, totalCents: Object.values(byPartner).reduce((a, b) => a + b, 0), byPartner };
  });

  const partnerRows = db
    .prepare(`SELECT e.paid_by AS id, SUM(e.amount_cents) AS paidCents, COUNT(*) AS count FROM expenses e ${W} GROUP BY e.paid_by`)
    .all(...params) as unknown as { id: number; paidCents: number; count: number }[];
  const partnerStats = partners.map((p) => {
    const r = partnerRows.find((x) => x.id === p.id);
    const paidCents = r?.paidCents ?? 0;
    return { id: p.id, slot: p.slot, name: p.name, color: p.color, paidCents, count: r?.count ?? 0, pct: pct(paidCents), fairShareCents: totals.totalCents / 2 };
  });

  const groupTotals = new Map<string, number>();
  for (const c of byCategory) groupTotals.set(c.group, (groupTotals.get(c.group) ?? 0) + c.totalCents);
  const groups = ['production', 'marketing', 'operations', 'other'].map((g) => ({
    group: g,
    totalCents: groupTotals.get(g) ?? 0,
    pct: pct(groupTotals.get(g) ?? 0),
  }));

  return {
    range: { from: from ?? null, to: to ?? null },
    totalCents: totals.totalCents,
    count: totals.count,
    byCategory,
    monthly,
    partners: partnerStats,
    groups,
  };
}

/** Unified chronological ledger of brand expenses and partner settlements. */
export function buildLedger(from?: string, to?: string) {
  const db = getDb();
  const ew = ['e.deleted_at IS NULL'];
  const sw = ['s.deleted_at IS NULL'];
  const ep: string[] = [];
  const sp: string[] = [];
  if (from) (ew.push('e.payment_date >= ?'), ep.push(from), sw.push('s.settlement_date >= ?'), sp.push(from));
  if (to) (ew.push('e.payment_date <= ?'), ep.push(to), sw.push('s.settlement_date <= ?'), sp.push(to));
  const rows = db
    .prepare(
      `SELECT 'expense' AS kind, e.id, e.payment_date AS date, e.title AS title, c.name AS category, e.amount_cents AS amountCents,
              u.name AS partyA, NULL AS partyB, e.created_at AS createdAt
       FROM expenses e JOIN categories c ON c.id = e.category_id JOIN users u ON u.id = e.paid_by WHERE ${ew.join(' AND ')}
       UNION ALL
       SELECT 'settlement' AS kind, s.id, s.settlement_date AS date, 'Partner reimbursement' AS title, NULL AS category, s.amount_cents AS amountCents,
              f.name AS partyA, t.name AS partyB, s.created_at AS createdAt
       FROM settlements s JOIN users f ON f.id = s.from_user_id JOIN users t ON t.id = s.to_user_id WHERE ${sw.join(' AND ')}
       ORDER BY date ASC, createdAt ASC`,
    )
    .all(...ep, ...sp) as unknown as {
    kind: 'expense' | 'settlement';
    id: number;
    date: string;
    title: string;
    category: string | null;
    amountCents: number;
    partyA: string;
    partyB: string | null;
  }[];
  let running = 0;
  return rows.map((r) => {
    if (r.kind === 'expense') running += r.amountCents;
    return { ...r, runningTotalCents: running };
  });
}

function fillMonths(months: string[]): string[] {
  if (!months.length) return [];
  const sorted = [...new Set(months)].sort();
  const out: string[] = [];
  let [y, m] = sorted[0].split('-').map(Number);
  const [ey, em] = sorted[sorted.length - 1].split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) (m = 1), (y += 1);
  }
  return out;
}
