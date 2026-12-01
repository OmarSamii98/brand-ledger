/**
 * Ledger engine — the complete Brand Ledger API implemented over one JSON document.
 *
 * Used by the GitHub-hosted edition: the document lives as `ledger.json` in a private
 * GitHub repository and this engine runs in the browser. Same business rules and
 * response shapes as the Node server, so the UI works unchanged on both.
 *
 * `handle()` is pure apart from mutating the ledger object passed in (callers pass a
 * fresh copy, so a write conflict can simply be retried against the latest version).
 */
import { ZodError, type z } from 'zod';
import { computeFinance, formatEGP, type FinanceSummary } from './finance';
import { DEFAULT_CATEGORIES, PARTNER_COLORS, type CostGroup } from './constants';
import {
  brandSchema,
  categorySchema,
  categoryUpdateSchema,
  expenseQuerySchema,
  expenseSchema,
  expenseUpdateSchema,
  profileSchema,
  rangeQuerySchema,
  settlementSchema,
} from './schemas';

// ------------------------------------------------------------------ document types

export interface LedgerPartner {
  id: number;
  slot: number;
  name: string;
  email: string;
  phone: string | null;
  title: string | null;
  color: string;
}
export interface LedgerCategory {
  id: number;
  name: string;
  color: string;
  group: CostGroup;
  isDefault: boolean;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
}
export interface LedgerExpense {
  id: number;
  title: string;
  description: string | null;
  amountCents: number;
  paymentDate: string;
  categoryId: number;
  paidBy: number;
  notes: string | null;
  version: number;
  createdBy: number;
  updatedBy: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  deletedBy: number | null;
}
export interface LedgerAttachment {
  id: number;
  expenseId: number;
  name: string;
  path: string;
  mimeType: string;
  size: number;
  uploadedBy: number;
  createdAt: string;
}
export interface LedgerSettlement {
  id: number;
  fromUserId: number;
  toUserId: number;
  amountCents: number;
  date: string;
  method: string | null;
  notes: string | null;
  createdBy: number;
  createdAt: string;
  deletedAt: string | null;
  deletedBy: number | null;
}
export interface LedgerActivity {
  id: number;
  userId: number | null;
  action: string;
  entity: string;
  entityId: number | null;
  summary: string;
  createdAt: string;
}
export interface Ledger {
  schema: 1;
  brandName: string;
  nextId: number;
  partners: LedgerPartner[];
  categories: LedgerCategory[];
  expenses: LedgerExpense[];
  attachments: LedgerAttachment[];
  settlements: LedgerSettlement[];
  activity: LedgerActivity[];
}

/** Activity entries kept in the document (git history keeps everything forever anyway). */
const MAX_ACTIVITY = 2000;

export function createLedger(brandName: string, partners: { name: string; email: string }[], now: string): Ledger {
  if (partners.length !== 2) throw new Error('Exactly two partners are required');
  const l: Ledger = {
    schema: 1,
    brandName,
    nextId: 1,
    partners: [],
    categories: [],
    expenses: [],
    attachments: [],
    settlements: [],
    activity: [],
  };
  partners.forEach((p, i) =>
    l.partners.push({ id: newId(l), slot: i + 1, name: p.name.trim(), email: p.email.trim().toLowerCase(), phone: null, title: null, color: PARTNER_COLORS[i] }),
  );
  DEFAULT_CATEGORIES.forEach((c, i) =>
    l.categories.push({ id: newId(l), name: c.name, color: c.color, group: c.group, isDefault: true, archived: false, sortOrder: i + 1, createdAt: now }),
  );
  l.activity.push({
    id: newId(l),
    userId: l.partners[0].id,
    action: 'setup',
    entity: 'settings',
    entityId: null,
    summary: `Workspace "${brandName}" created for ${l.partners.map((p) => p.name).join(' & ')}`,
    createdAt: now,
  });
  return l;
}

function newId(l: Ledger) {
  return l.nextId++;
}

// ------------------------------------------------------------------ request handling

export class ApiProblem extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: Record<string, string> = {},
    public details?: unknown,
  ) {
    super(message);
  }
}

export interface LedgerRequest {
  method: string;
  path: string; // e.g. /expenses/12
  query?: Record<string, string>;
  body?: unknown;
}

export interface LedgerContext {
  meId: number;
  now: string;
}

export interface LedgerChange {
  entity: string;
  action: string;
  summary: string;
}

export interface LedgerResponse {
  status: number;
  json: unknown;
  /** Present when the request modified the ledger (caller must persist it). */
  change?: LedgerChange;
}

type Handler = (l: Ledger, req: { params: string[]; query: Record<string, string>; body: unknown }, ctx: Ctx) => LedgerResponse;

interface Ctx extends LedgerContext {
  me: LedgerPartner;
}

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
const route = (method: string, pattern: RegExp, handler: Handler) => routes.push({ method, pattern, handler });

export function isMutation(method: string) {
  return method !== 'GET';
}

/** Dispatch one API call against the ledger. Throws ApiProblem for 4xx outcomes. */
export function handle(ledger: Ledger, req: LedgerRequest, ctx: LedgerContext): LedgerResponse {
  const me = ledger.partners.find((p) => p.id === ctx.meId);
  if (!me) throw new ApiProblem(401, 'Please sign in to continue.');
  const method = req.method.toUpperCase();
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.pattern.exec(req.path);
    if (!m) continue;
    try {
      return r.handler(ledger, { params: m.slice(1), query: req.query ?? {}, body: req.body }, { ...ctx, me });
    } catch (err) {
      throw toProblem(err);
    }
  }
  throw new ApiProblem(404, 'API route not found');
}

export function toProblem(err: unknown): ApiProblem {
  if (err instanceof ApiProblem) return err;
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    return new ApiProblem(400, 'Please check the highlighted fields.', fields);
  }
  return new ApiProblem(500, (err as Error)?.message ?? 'Unexpected error');
}

const parse = <T extends z.ZodType>(schema: T, data: unknown): z.infer<T> => schema.parse(data);
const idOf = (s: string, what = 'id') => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new ApiProblem(400, `Invalid ${what}`);
  return n;
};
const notFound = (what: string) => new ApiProblem(404, `${what} not found`);

function log(l: Ledger, ctx: Ctx, action: string, entity: string, entityId: number | null, summary: string): LedgerChange {
  l.activity.push({ id: newId(l), userId: ctx.me.id, action, entity, entityId, summary, createdAt: ctx.now });
  if (l.activity.length > MAX_ACTIVITY) l.activity.splice(0, l.activity.length - MAX_ACTIVITY);
  return { entity, action, summary };
}

// ------------------------------------------------------------------ shaping helpers

const partnerRef = (l: Ledger, id: number) => {
  const p = l.partners.find((x) => x.id === id);
  return p ?? { id, slot: 0, name: 'Unknown', color: '#888888', email: '', phone: null, title: null };
};
const categoryRef = (l: Ledger, id: number) =>
  l.categories.find((c) => c.id === id) ?? { id, name: 'Unknown', color: '#888888', group: 'other' as CostGroup };

export function shapeExpense(l: Ledger, e: LedgerExpense) {
  const cat = categoryRef(l, e.categoryId);
  const paid = partnerRef(l, e.paidBy);
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    amountCents: e.amountCents,
    paymentDate: e.paymentDate,
    notes: e.notes,
    version: e.version,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    deletedAt: e.deletedAt,
    category: { id: cat.id, name: cat.name, color: cat.color, group: cat.group },
    paidBy: { id: paid.id, name: paid.name, slot: paid.slot, color: paid.color },
    createdBy: { id: e.createdBy, name: partnerRef(l, e.createdBy).name },
    updatedBy: { id: e.updatedBy, name: partnerRef(l, e.updatedBy).name },
    attachmentCount: l.attachments.filter((a) => a.expenseId === e.id).length,
  };
}

function expenseDetail(l: Ledger, e: LedgerExpense) {
  return {
    ...shapeExpense(l, e),
    attachments: l.attachments
      .filter((a) => a.expenseId === e.id)
      .map((a) => ({ id: a.id, name: a.name, mimeType: a.mimeType, size: a.size, createdAt: a.createdAt, uploadedBy: partnerRef(l, a.uploadedBy).name })),
  };
}

const live = (l: Ledger) => l.expenses.filter((e) => !e.deletedAt);
const liveSettlements = (l: Ledger) => l.settlements.filter((s) => !s.deletedAt);

export function financeOf(l: Ledger): FinanceSummary {
  return computeFinance({
    partners: l.partners,
    expenses: live(l).map((e) => ({ paidBy: e.paidBy, amountCents: e.amountCents })),
    settlements: liveSettlements(l).map((s) => ({ fromUserId: s.fromUserId, toUserId: s.toUserId, amountCents: s.amountCents })),
  });
}

interface Filters {
  partner?: number;
  category?: number;
  from?: string;
  to?: string;
  q?: string;
  sort?: 'date' | 'amount' | 'created';
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

function filterExpenses(l: Ledger, f: Filters) {
  const q = f.q?.trim().toLowerCase();
  return live(l).filter(
    (e) =>
      (!f.partner || e.paidBy === f.partner) &&
      (!f.category || e.categoryId === f.category) &&
      (!f.from || e.paymentDate >= f.from) &&
      (!f.to || e.paymentDate <= f.to) &&
      (!q || [e.title, e.description, e.notes].some((t) => t?.toLowerCase().includes(q))),
  );
}

function sortExpenses(rows: LedgerExpense[], sort: Filters['sort'] = 'date', order: Filters['order'] = 'desc') {
  const dir = order === 'asc' ? 1 : -1;
  const cmp = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
  return [...rows].sort((a, b) => {
    if (sort === 'amount') return dir * cmp(a.amountCents, b.amountCents) || -cmp(a.paymentDate, b.paymentDate) || -(a.id - b.id);
    if (sort === 'created') return dir * (cmp(a.createdAt, b.createdAt) || a.id - b.id);
    return dir * (cmp(a.paymentDate, b.paymentDate) || a.id - b.id);
  });
}

export function listExpenses(l: Ledger, f: Filters) {
  const rows = sortExpenses(filterExpenses(l, f), f.sort, f.order);
  const pageSize = Math.min(Math.max(f.pageSize ?? 50, 1), 500);
  const page = Math.max(f.page ?? 1, 1);
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize).map((e) => shapeExpense(l, e)),
    page,
    pageSize,
    total: rows.length,
    totalCents: rows.reduce((a, e) => a + e.amountCents, 0),
    pages: Math.max(1, Math.ceil(rows.length / pageSize)),
  };
}

export function exportExpenses(l: Ledger, f: Filters) {
  return sortExpenses(filterExpenses(l, f), 'date', 'asc').map((e) => shapeExpense(l, e));
}

export function listSettlements(l: Ledger) {
  return liveSettlements(l)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
    .map((s) => {
      const f = partnerRef(l, s.fromUserId);
      const t = partnerRef(l, s.toUserId);
      return {
        id: s.id,
        amountCents: s.amountCents,
        date: s.date,
        method: s.method,
        notes: s.notes,
        createdAt: s.createdAt,
        fromId: f.id,
        fromName: f.name,
        fromColor: f.color,
        toId: t.id,
        toName: t.name,
        toColor: t.color,
        createdByName: partnerRef(l, s.createdBy).name,
      };
    });
}

function listCategories(l: Ledger) {
  return [...l.categories]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((c) => {
      const rows = live(l).filter((e) => e.categoryId === c.id);
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        group: c.group,
        isDefault: c.isDefault,
        archived: c.archived,
        expenseCount: rows.length,
        totalCents: rows.reduce((a, e) => a + e.amountCents, 0),
      };
    });
}

export function buildReport(l: Ledger, from?: string, to?: string) {
  const rows = live(l).filter((e) => (!from || e.paymentDate >= from) && (!to || e.paymentDate <= to));
  const totalCents = rows.reduce((a, e) => a + e.amountCents, 0);
  const pct = (v: number) => (totalCents > 0 ? (v / totalCents) * 100 : 0);

  const catMap = new Map<number, { totalCents: number; count: number }>();
  for (const e of rows) {
    const c = catMap.get(e.categoryId) ?? { totalCents: 0, count: 0 };
    c.totalCents += e.amountCents;
    c.count += 1;
    catMap.set(e.categoryId, c);
  }
  const byCategory = [...catMap.entries()]
    .map(([id, v]) => {
      const c = categoryRef(l, id);
      return { categoryId: id, name: c.name, color: c.color, group: c.group, totalCents: v.totalCents, count: v.count, pct: pct(v.totalCents) };
    })
    .sort((a, b) => b.totalCents - a.totalCents);

  const months = fillMonths(rows.map((e) => e.paymentDate.slice(0, 7)));
  const monthly = months.map((month) => {
    const byPartner: Record<number, number> = {};
    for (const p of l.partners) byPartner[p.id] = 0;
    for (const e of rows) if (e.paymentDate.startsWith(month)) byPartner[e.paidBy] = (byPartner[e.paidBy] ?? 0) + e.amountCents;
    return { month, totalCents: Object.values(byPartner).reduce((a, b) => a + b, 0), byPartner };
  });

  const partners = [...l.partners]
    .sort((a, b) => a.slot - b.slot)
    .map((p) => {
      const mine = rows.filter((e) => e.paidBy === p.id);
      const paidCents = mine.reduce((a, e) => a + e.amountCents, 0);
      return { id: p.id, slot: p.slot, name: p.name, color: p.color, paidCents, count: mine.length, pct: pct(paidCents), fairShareCents: totalCents / 2 };
    });

  const groups = (['production', 'marketing', 'operations', 'other'] as const).map((g) => {
    const t = byCategory.filter((c) => c.group === g).reduce((a, c) => a + c.totalCents, 0);
    return { group: g, totalCents: t, pct: pct(t) };
  });

  return { range: { from: from ?? null, to: to ?? null }, totalCents, count: rows.length, byCategory, monthly, partners, groups };
}

export function buildLedgerRows(l: Ledger, from?: string, to?: string) {
  const inRange = (d: string) => (!from || d >= from) && (!to || d <= to);
  const rows = [
    ...live(l)
      .filter((e) => inRange(e.paymentDate))
      .map((e) => ({
        kind: 'expense' as const,
        id: e.id,
        date: e.paymentDate,
        title: e.title,
        category: categoryRef(l, e.categoryId).name,
        amountCents: e.amountCents,
        partyA: partnerRef(l, e.paidBy).name,
        partyB: null as string | null,
        createdAt: e.createdAt,
      })),
    ...liveSettlements(l)
      .filter((s) => inRange(s.date))
      .map((s) => ({
        kind: 'settlement' as const,
        id: s.id,
        date: s.date,
        title: 'Partner reimbursement',
        category: null as string | null,
        amountCents: s.amountCents,
        partyA: partnerRef(l, s.fromUserId).name,
        partyB: partnerRef(l, s.toUserId).name as string | null,
        createdAt: s.createdAt,
      })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  let running = 0;
  return rows.map(({ createdAt: _c, ...r }) => {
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

function describeChanges(l: Ledger, a: LedgerExpense, b: LedgerExpense) {
  const parts: string[] = [];
  if (a.amountCents !== b.amountCents) parts.push(`amount ${formatEGP(a.amountCents)} → ${formatEGP(b.amountCents)}`);
  if (a.paidBy !== b.paidBy) parts.push(`paid by ${partnerRef(l, a.paidBy).name} → ${partnerRef(l, b.paidBy).name}`);
  if (a.categoryId !== b.categoryId) parts.push(`category ${categoryRef(l, a.categoryId).name} → ${categoryRef(l, b.categoryId).name}`);
  if (a.paymentDate !== b.paymentDate) parts.push(`date ${a.paymentDate} → ${b.paymentDate}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function assertRefs(l: Ledger, categoryId: number, paidBy: number) {
  const cat = l.categories.find((c) => c.id === categoryId);
  if (!cat) throw new ApiProblem(400, 'Unknown category.', { categoryId: 'Unknown category' });
  if (!l.partners.some((p) => p.id === paidBy)) throw new ApiProblem(400, 'Paid-by must be one of the two partners.', { paidBy: 'Unknown partner' });
  return cat;
}

// ------------------------------------------------------------------ routes: insights

route('GET', /^\/summary$/, (l) => {
  const report = buildReport(l);
  return {
    status: 200,
    json: {
      brandName: l.brandName,
      finance: financeOf(l),
      recentExpenses: listExpenses(l, { sort: 'date', order: 'desc', pageSize: 6 }).items,
      recentSettlements: listSettlements(l).slice(0, 3),
      byCategory: report.byCategory,
      monthly: report.monthly.slice(-12),
      groups: report.groups,
      online: [],
    },
  };
});

route('GET', /^\/reports$/, (l, { query }) => {
  const { from, to } = parse(rangeQuerySchema, query);
  return { status: 200, json: { ...buildReport(l, from, to), ledger: buildLedgerRows(l, from, to) } };
});

route('GET', /^\/activity$/, (l, { query }) => {
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  const rows = [...l.activity]
    .reverse()
    .slice(0, limit)
    .map((a) => {
      const u = a.userId ? l.partners.find((p) => p.id === a.userId) : undefined;
      const canRestore =
        a.entity === 'expense' && a.action === 'delete' && Boolean(l.expenses.find((e) => e.id === a.entityId)?.deletedAt) ? 1 : 0;
      return {
        id: a.id,
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        summary: a.summary,
        createdAt: a.createdAt,
        userId: u?.id ?? null,
        userName: u?.name ?? null,
        userColor: u?.color ?? null,
        canRestore,
      };
    });
  return { status: 200, json: rows };
});

route('PUT', /^\/settings\/brand$/, (l, { body }, ctx) => {
  const { brandName } = parse(brandSchema, body);
  l.brandName = brandName;
  return { status: 200, json: { brandName }, change: log(l, ctx, 'update', 'settings', null, `${ctx.me.name} renamed the brand to "${brandName}"`) };
});

route('PUT', /^\/auth\/profile$/, (l, { body }, ctx) => {
  const b = parse(profileSchema, body);
  if (l.partners.some((p) => p.id !== ctx.me.id && p.email === b.email))
    throw new ApiProblem(409, 'That email is already used by your partner.', { email: 'Already in use' });
  const me = l.partners.find((p) => p.id === ctx.me.id)!;
  Object.assign(me, { name: b.name, email: b.email, phone: b.phone, title: b.title, color: b.color });
  return { status: 200, json: { user: me }, change: log(l, ctx, 'update', 'user', me.id, `${me.name} updated their profile`) };
});

// ------------------------------------------------------------------ routes: expenses

route('GET', /^\/expenses$/, (l, { query }) => ({ status: 200, json: listExpenses(l, parse(expenseQuerySchema, query)) }));

route('GET', /^\/expenses\/(\d+)$/, (l, { params }) => {
  const e = live(l).find((x) => x.id === idOf(params[0]));
  if (!e) throw notFound('Expense');
  return { status: 200, json: expenseDetail(l, e) };
});

route('POST', /^\/expenses$/, (l, { body }, ctx) => {
  const b = parse(expenseSchema, body);
  const cat = assertRefs(l, b.categoryId, b.paidBy);
  if (cat.archived) throw new ApiProblem(400, 'That category is archived.', { categoryId: 'Archived category' });
  const e: LedgerExpense = {
    id: newId(l),
    title: b.title,
    description: b.description,
    amountCents: b.amount,
    paymentDate: b.paymentDate,
    categoryId: b.categoryId,
    paidBy: b.paidBy,
    notes: b.notes,
    version: 1,
    createdBy: ctx.me.id,
    updatedBy: ctx.me.id,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    deletedAt: null,
    deletedBy: null,
  };
  l.expenses.push(e);
  const change = log(l, ctx, 'create', 'expense', e.id, `${ctx.me.name} added "${e.title}" — ${formatEGP(e.amountCents)} paid by ${partnerRef(l, e.paidBy).name}`);
  return { status: 201, json: expenseDetail(l, e), change };
});

route('PUT', /^\/expenses\/(\d+)$/, (l, { params, body }, ctx) => {
  const id = idOf(params[0]);
  const b = parse(expenseUpdateSchema, body);
  const e = live(l).find((x) => x.id === id);
  if (!e) throw notFound('Expense');
  if (e.version !== b.version)
    throw new ApiProblem(
      409,
      `This expense was changed by ${partnerRef(l, e.updatedBy).name} while you were editing. Reload to see the latest version.`,
      {},
      { latest: shapeExpense(l, e) },
    );
  assertRefs(l, b.categoryId, b.paidBy);
  const before = { ...e };
  Object.assign(e, {
    title: b.title,
    description: b.description,
    amountCents: b.amount,
    paymentDate: b.paymentDate,
    categoryId: b.categoryId,
    paidBy: b.paidBy,
    notes: b.notes,
    updatedBy: ctx.me.id,
    updatedAt: ctx.now,
    version: e.version + 1,
  });
  const change = log(l, ctx, 'update', 'expense', id, `${ctx.me.name} edited "${e.title}"${describeChanges(l, before, e)}`);
  return { status: 200, json: expenseDetail(l, e), change };
});

route('DELETE', /^\/expenses\/(\d+)$/, (l, { params }, ctx) => {
  const e = live(l).find((x) => x.id === idOf(params[0]));
  if (!e) throw notFound('Expense');
  e.deletedAt = ctx.now;
  e.deletedBy = ctx.me.id;
  return { status: 200, json: { ok: true }, change: log(l, ctx, 'delete', 'expense', e.id, `${ctx.me.name} deleted "${e.title}" (${formatEGP(e.amountCents)})`) };
});

route('POST', /^\/expenses\/(\d+)\/restore$/, (l, { params }, ctx) => {
  const e = l.expenses.find((x) => x.id === idOf(params[0]) && x.deletedAt);
  if (!e) throw notFound('Deleted expense');
  e.deletedAt = null;
  e.deletedBy = null;
  e.version += 1;
  const change = log(l, ctx, 'restore', 'expense', e.id, `${ctx.me.name} restored "${e.title}" (${formatEGP(e.amountCents)})`);
  return { status: 200, json: expenseDetail(l, e), change };
});

/** Registers already-uploaded receipt files (the GitHub adapter stores the bytes). */
route('POST', /^\/expenses\/(\d+)\/attachments$/, (l, { params, body }, ctx) => {
  const e = live(l).find((x) => x.id === idOf(params[0]));
  if (!e) throw notFound('Expense');
  const files = (body as { files?: { name: string; path: string; mimeType: string; size: number }[] })?.files ?? [];
  if (!files.length) throw new ApiProblem(400, 'No files received.');
  for (const f of files)
    l.attachments.push({ id: newId(l), expenseId: e.id, name: f.name.slice(0, 200), path: f.path, mimeType: f.mimeType, size: f.size, uploadedBy: ctx.me.id, createdAt: ctx.now });
  const change = log(l, ctx, 'attach', 'expense', e.id, `${ctx.me.name} attached ${files.length} file${files.length > 1 ? 's' : ''} to "${e.title}"`);
  return { status: 201, json: expenseDetail(l, e), change };
});

route('DELETE', /^\/attachments\/(\d+)$/, (l, { params }, ctx) => {
  const id = idOf(params[0]);
  const idx = l.attachments.findIndex((a) => a.id === id);
  if (idx < 0) throw notFound('Attachment');
  const [a] = l.attachments.splice(idx, 1);
  return { status: 200, json: { ok: true, path: a.path }, change: log(l, ctx, 'detach', 'expense', a.expenseId, `${ctx.me.name} removed attachment "${a.name}"`) };
});

// ------------------------------------------------------------------ routes: settlements

route('GET', /^\/settlements$/, (l) => ({ status: 200, json: { summary: financeOf(l), settlements: listSettlements(l) } }));

route('POST', /^\/settlements$/, (l, { body }, ctx) => {
  const b = parse(settlementSchema, body);
  const from = l.partners.find((p) => p.id === b.fromUserId);
  const to = l.partners.find((p) => p.id === b.toUserId);
  if (!from || !to) throw new ApiProblem(400, 'Settlements must be between the two partners.');
  const s: LedgerSettlement = {
    id: newId(l),
    fromUserId: from.id,
    toUserId: to.id,
    amountCents: b.amount,
    date: b.date,
    method: b.method,
    notes: b.notes,
    createdBy: ctx.me.id,
    createdAt: ctx.now,
    deletedAt: null,
    deletedBy: null,
  };
  l.settlements.push(s);
  const change = log(l, ctx, 'create', 'settlement', s.id, `${ctx.me.name} recorded a reimbursement: ${from.name} paid ${to.name} ${formatEGP(s.amountCents)}`);
  return { status: 201, json: { id: s.id, summary: financeOf(l) }, change };
});

route('DELETE', /^\/settlements\/(\d+)$/, (l, { params }, ctx) => {
  const s = liveSettlements(l).find((x) => x.id === idOf(params[0]));
  if (!s) throw notFound('Settlement');
  s.deletedAt = ctx.now;
  s.deletedBy = ctx.me.id;
  const change = log(
    l,
    ctx,
    'delete',
    'settlement',
    s.id,
    `${ctx.me.name} removed a reimbursement of ${formatEGP(s.amountCents)} (${partnerRef(l, s.fromUserId).name} → ${partnerRef(l, s.toUserId).name})`,
  );
  return { status: 200, json: { ok: true, summary: financeOf(l) }, change };
});

// ------------------------------------------------------------------ routes: categories

route('GET', /^\/categories$/, (l) => ({ status: 200, json: listCategories(l) }));

route('POST', /^\/categories$/, (l, { body }, ctx) => {
  const b = parse(categorySchema, body);
  if (l.categories.some((c) => c.name.toLowerCase() === b.name.toLowerCase()))
    throw new ApiProblem(409, 'A category with that name already exists.', { name: 'Already exists' });
  const c: LedgerCategory = { id: newId(l), name: b.name, color: b.color, group: b.group, isDefault: false, archived: false, sortOrder: 1000, createdAt: ctx.now };
  l.categories.push(c);
  const change = log(l, ctx, 'create', 'category', c.id, `${ctx.me.name} created the category "${c.name}"`);
  return { status: 201, json: listCategories(l).find((x) => x.id === c.id), change };
});

route('PUT', /^\/categories\/(\d+)$/, (l, { params, body }, ctx) => {
  const id = idOf(params[0]);
  const b = parse(categoryUpdateSchema, body);
  const c = l.categories.find((x) => x.id === id);
  if (!c) throw notFound('Category');
  if (l.categories.some((x) => x.id !== id && x.name.toLowerCase() === b.name.toLowerCase()))
    throw new ApiProblem(409, 'A category with that name already exists.', { name: 'Already exists' });
  const wasArchived = c.archived;
  Object.assign(c, { name: b.name, color: b.color, group: b.group, archived: b.archived ?? c.archived });
  const verb = wasArchived !== c.archived ? (c.archived ? 'archived' : 'unarchived') : 'updated';
  const change = log(l, ctx, 'update', 'category', id, `${ctx.me.name} ${verb} the category "${c.name}"`);
  return { status: 200, json: listCategories(l).find((x) => x.id === id), change };
});

route('DELETE', /^\/categories\/(\d+)$/, (l, { params }, ctx) => {
  const id = idOf(params[0]);
  const idx = l.categories.findIndex((x) => x.id === id);
  if (idx < 0) throw notFound('Category');
  if (l.expenses.some((e) => e.categoryId === id))
    throw new ApiProblem(409, 'This category has expenses (including deleted history). Archive it instead so records stay accurate.');
  const [c] = l.categories.splice(idx, 1);
  return { status: 200, json: { ok: true }, change: log(l, ctx, 'delete', 'category', id, `${ctx.me.name} deleted the category "${c.name}"`) };
});
