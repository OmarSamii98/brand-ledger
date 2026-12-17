import { ArrowRight, CheckCircle2, Scale } from 'lucide-react';
import type { FinanceSummary } from '../lib/types';
import { formatEGP, pct } from '../lib/format';
import { useSession } from '../lib/session';
import { Avatar, Delta, Money, cx } from './ui';

/** Headline: who owes whom, or balanced. Colour is always paired with icon + words. */
export function BalanceStatus({ finance, compact, action }: { finance: FinanceSummary; compact?: boolean; action?: React.ReactNode }) {
  const { partnerOf } = useSession();
  if (finance.totalCents === 0) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-5 shadow-card">
        <Scale className="size-5 text-ink-3" />
        <p className="text-sm text-ink-2">No expenses yet. Add the first brand expense to start tracking contributions.</p>
      </div>
    );
  }
  if (finance.status === 'balanced' || !finance.settlement) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-pos/25 bg-pos-bg p-5 sm:flex-row sm:items-center">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-pos text-white">
          <CheckCircle2 className="size-6" />
        </div>
        <div className="flex-1">
          <p className="text-[13px] font-semibold tracking-wide text-pos uppercase">Financially balanced</p>
          <p className={cx('mt-0.5 text-ink', compact ? 'text-sm' : 'text-[15px]')}>
            Both partners have contributed exactly their 50% share of <Money cents={finance.totalCents} className="font-semibold" />. Nobody owes anything.
          </p>
        </div>
        {action}
      </div>
    );
  }
  const s = finance.settlement;
  const from = partnerOf(s.fromId);
  const to = partnerOf(s.toId);
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-warn/25 bg-warn-bg p-5 sm:flex-row sm:items-center">
      <div className="flex items-center gap-2">
        <Avatar name={s.fromName} color={from?.color ?? '#888'} size="lg" />
        <ArrowRight className="size-5 text-warn" />
        <Avatar name={s.toName} color={to?.color ?? '#888'} size="lg" />
      </div>
      <div className="flex-1">
        <p className="text-[13px] font-semibold tracking-wide text-warn uppercase">Settlement needed</p>
        <p className={cx('mt-0.5 text-ink', compact ? 'text-sm' : 'text-[15px]')}>
          <strong>{s.fromName}</strong> owes <strong>{s.toName}</strong>{' '}
          <Money cents={s.amountCents} className="font-display text-lg font-bold" /> to balance contributions 50/50.
        </p>
      </div>
      {action}
    </div>
  );
}

/** The spec's comparison table: actual paid vs. fair share vs. difference (+ settlements). */
export function BalanceTable({ finance }: { finance: FinanceSummary }) {
  const { partnerOf } = useSession();
  const colorOf = (id: number) => partnerOf(id)?.color ?? '#888';
  const ps = finance.partners;
  const showSettlements = finance.totalSettledCents > 0;
  const rows: { label: string; hint?: string; render: (i: number) => React.ReactNode; strong?: boolean }[] = [
    { label: 'Actual amount paid', hint: 'Brand expenses each partner paid', render: (i) => <Money cents={ps[i].paidCents} /> },
    { label: 'Fair share (50%)', hint: 'Total ÷ 2', render: (i) => <Money cents={ps[i].fairShareCents} /> },
    { label: 'Difference', hint: 'Paid − fair share', render: (i) => <Delta cents={ps[i].differenceCents} />, strong: !showSettlements },
  ];
  if (showSettlements) {
    rows.push(
      { label: 'Reimbursements paid', hint: 'Sent to partner', render: (i) => <Money cents={ps[i].sentCents} /> },
      { label: 'Reimbursements received', hint: 'Received from partner', render: (i) => <Money cents={ps[i].receivedCents} /> },
      { label: 'Net position', hint: '+ is owed · − owes', render: (i) => <Delta cents={ps[i].netCents} />, strong: true },
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm">
        <thead>
          <tr className="border-b border-line">
            <th className="py-3 pr-4 pl-5 text-left text-[12px] font-medium tracking-wide text-ink-3 uppercase">Financial information</th>
            {ps.map((p) => (
              <th key={p.id} className="px-5 py-3 text-right whitespace-nowrap">
                <span className="inline-flex items-center gap-2 text-[13px] font-semibold whitespace-nowrap text-ink">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(p.id) }} />
                  {p.name}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={cx('border-b border-line last:border-0', r.strong && 'bg-surface-2/60')}>
              <td className="py-3 pr-4 pl-5">
                <p className={cx('text-ink', r.strong && 'font-semibold')}>{r.label}</p>
                {r.hint && <p className="text-[12px] text-ink-3">{r.hint}</p>}
              </td>
              {ps.map((p, i) => (
                <td key={p.id} className={cx('px-5 py-3 text-right text-ink', r.strong && 'text-[15px]')}>
                  {r.render(i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal 100% split of contributions with direct labels. */
export function ContributionSplit({ finance }: { finance: FinanceSummary }) {
  const { partnerOf } = useSession();
  const [a, b] = finance.partners;
  if (!a || !b) return null;
  const total = finance.totalCents;
  const aPct = total ? a.contributionPct : 50;
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`${a.name} ${pct(aPct)}, ${b.name} ${pct(100 - aPct)}`}>
        {total === 0 ? (
          <div className="h-full w-full rounded-full bg-surface-3" />
        ) : (
          <>
            {a.paidCents > 0 && <div className="h-full rounded-l-full" style={{ width: `${aPct}%`, background: partnerOf(a.id)?.color }} />}
            {b.paidCents > 0 && <div className="h-full flex-1 rounded-r-full" style={{ background: partnerOf(b.id)?.color }} />}
          </>
        )}
      </div>
      <div className="mt-2 flex justify-between text-[13px]">
        <span className="text-ink-2">
          <span className="font-semibold text-ink">{a.name}</span> · {pct(total ? a.contributionPct : 0)}
        </span>
        <span className="text-ink-2">
          {pct(total ? b.contributionPct : 0)} · <span className="font-semibold text-ink">{b.name}</span>
        </span>
      </div>
      <div className="relative mt-1 h-0">
        <span className="absolute -top-[30px] left-1/2 h-5 w-px -translate-x-1/2 bg-ink/40" title="50% fair share line" />
      </div>
    </div>
  );
}

export function differenceText(cents: number) {
  const r = Math.round(cents);
  if (r === 0) return 'Exactly their fair share';
  return r > 0 ? `${formatEGP(r)} more than their fair share` : `${formatEGP(-r)} less than their fair share`;
}
