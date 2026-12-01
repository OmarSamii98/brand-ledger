/**
 * Core financial engine — pure functions, no I/O.
 *
 * All money is handled in integer piasters ("cents", 1 EGP = 100) to avoid
 * floating-point drift. The fair share (total / 2) can be a half-piaster when
 * the total is odd; that is kept exact internally and rounded only for display.
 *
 * Definitions (per partner):
 *   paid        = sum of brand expenses this partner actually paid
 *   fairShare   = totalBrandExpenses / 2           (equal 50/50 responsibility)
 *   difference  = paid - fairShare                 (+ paid more, - paid less)
 *   sent        = partner-to-partner reimbursements this partner paid out
 *   received    = reimbursements this partner received
 *   net         = difference + sent - received     (+ is owed money, - owes money)
 *
 * Settlements never change the total brand expenses — they only move the net.
 */

export interface FinancePartner {
  id: number;
  slot: number;
  name: string;
}

export interface FinanceExpense {
  paidBy: number;
  amountCents: number;
}

export interface FinanceSettlement {
  fromUserId: number;
  toUserId: number;
  amountCents: number;
}

export interface PartnerBalance extends FinancePartner {
  paidCents: number;
  expenseCount: number;
  fairShareCents: number;
  differenceCents: number;
  sentCents: number;
  receivedCents: number;
  netCents: number;
  contributionPct: number;
}

export interface SettlementSuggestion {
  fromId: number;
  fromName: string;
  toId: number;
  toName: string;
  amountCents: number;
}

export interface FinanceSummary {
  totalCents: number;
  expenseCount: number;
  fairShareCents: number;
  totalSettledCents: number;
  partners: PartnerBalance[];
  /** Balanced once the outstanding amount is below one piaster. */
  status: 'balanced' | 'unbalanced';
  /** Partner who has contributed more than their share (after settlements). */
  overpaidId: number | null;
  /** Partner who has contributed less than their share (after settlements). */
  underpaidId: number | null;
  /** Amount needed to balance, rounded to a whole piaster. */
  outstandingCents: number;
  /** The reimbursement that would balance both partners, or null if balanced. */
  settlement: SettlementSuggestion | null;
}

/** Tolerance: a half piaster cannot be paid, so |net| <= 0.5 counts as balanced. */
const EPSILON = 0.5;

export function computeFinance(input: FinanceInput): FinanceSummary {
  const partners = [...input.partners].sort((a, b) => a.slot - b.slot);
  const ids = new Set(partners.map((p) => p.id));

  let totalCents = 0;
  let expenseCount = 0;
  const paid = new Map<number, { cents: number; count: number }>();
  for (const p of partners) paid.set(p.id, { cents: 0, count: 0 });

  for (const e of input.expenses) {
    assertCents(e.amountCents, 'expense');
    if (!ids.has(e.paidBy)) throw new Error(`Expense paid by unknown partner ${e.paidBy}`);
    totalCents += e.amountCents;
    expenseCount += 1;
    const entry = paid.get(e.paidBy)!;
    entry.cents += e.amountCents;
    entry.count += 1;
  }

  const sent = new Map<number, number>();
  const received = new Map<number, number>();
  let totalSettledCents = 0;
  for (const s of input.settlements) {
    assertCents(s.amountCents, 'settlement');
    if (!ids.has(s.fromUserId) || !ids.has(s.toUserId)) throw new Error('Settlement references unknown partner');
    if (s.fromUserId === s.toUserId) throw new Error('Settlement must be between two different partners');
    sent.set(s.fromUserId, (sent.get(s.fromUserId) ?? 0) + s.amountCents);
    received.set(s.toUserId, (received.get(s.toUserId) ?? 0) + s.amountCents);
    totalSettledCents += s.amountCents;
  }

  const share = partners.length > 0 ? totalCents / partners.length : 0;

  const balances: PartnerBalance[] = partners.map((p) => {
    const paidCents = paid.get(p.id)!.cents;
    const sentCents = sent.get(p.id) ?? 0;
    const receivedCents = received.get(p.id) ?? 0;
    const differenceCents = paidCents - share;
    return {
      ...p,
      paidCents,
      expenseCount: paid.get(p.id)!.count,
      fairShareCents: share,
      differenceCents,
      sentCents,
      receivedCents,
      netCents: differenceCents + sentCents - receivedCents,
      contributionPct: totalCents > 0 ? (paidCents / totalCents) * 100 : partners.length ? 100 / partners.length : 0,
    };
  });

  const creditor = balances.reduce<PartnerBalance | null>((best, b) => (b.netCents > (best?.netCents ?? -Infinity) ? b : best), null);
  const debtor = balances.reduce<PartnerBalance | null>((worst, b) => (b.netCents < (worst?.netCents ?? Infinity) ? b : worst), null);

  const outstandingExact = creditor ? Math.max(0, creditor.netCents) : 0;
  const balanced = outstandingExact <= EPSILON;
  const outstandingCents = balanced ? 0 : Math.round(outstandingExact);

  return {
    totalCents,
    expenseCount,
    fairShareCents: share,
    totalSettledCents,
    partners: balances,
    status: balanced ? 'balanced' : 'unbalanced',
    overpaidId: balanced || !creditor ? null : creditor.id,
    underpaidId: balanced || !debtor ? null : debtor.id,
    outstandingCents,
    settlement:
      balanced || !creditor || !debtor
        ? null
        : { fromId: debtor.id, fromName: debtor.name, toId: creditor.id, toName: creditor.name, amountCents: outstandingCents },
  };
}

export interface FinanceInput {
  partners: FinancePartner[];
  expenses: FinanceExpense[];
  settlements: FinanceSettlement[];
}

function assertCents(v: number, what: string) {
  if (!Number.isInteger(v) || v <= 0) throw new Error(`Invalid ${what} amount: ${v}`);
}

/** Parse a user-entered EGP amount ("12,500.75", 12500.75) into integer piasters. */
export function toCents(input: string | number): number {
  const raw = typeof input === 'number' ? String(input) : input.replace(/[,\s]/g, '').replace(/EGP$/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new Error('Amount must be a positive number with at most 2 decimals');
  const [whole, frac = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) throw new Error('Amount is too large');
  return cents;
}

/** Format piasters as "12,500 EGP" / "12,500.75 EGP". */
export function formatEGP(cents: number, opts: { signed?: boolean } = {}): string {
  const rounded = Math.round(cents);
  const abs = Math.abs(rounded) / 100;
  const body = abs.toLocaleString('en-US', {
    minimumFractionDigits: rounded % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const sign = rounded < 0 ? '-' : opts.signed && rounded > 0 ? '+' : '';
  return `${sign}${body} EGP`;
}
