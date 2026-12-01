import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Plus, Receipt, Wallet } from 'lucide-react';
import { useSummary } from '../lib/queries';
import { useSession } from '../lib/session';
import { formatDate, formatEGP, pct } from '../lib/format';
import { Avatar, Button, Card, CardHeader, CategoryBadge, EmptyState, ErrorState, Money, PageHeader, PageLoader, cx } from '../components/ui';
import { BalanceStatus, BalanceTable, ContributionSplit, differenceText } from '../components/finance';
import { CategoryBars, GroupBars, MonthlyChart } from '../components/charts';
import { ExpenseForm } from '../components/ExpenseForm';
import { ExpenseDetail } from '../components/ExpenseDetail';

export function DashboardPage() {
  const { data, isLoading, error, refetch } = useSummary();
  const { me, partners, partnerOf } = useSession();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const nav = useNavigate();

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;
  const f = data.finance;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader
        title={`${greeting}, ${me.name.split(' ')[0]}`}
        subtitle={`Financial overview of ${data.brandName} — updated live for both partners.`}
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
            Add expense
          </Button>
        }
      />

      <BalanceStatus
        finance={f}
        action={
          f.status === 'unbalanced' && (
            <Link to="/settlement" className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:underline">
              Settle up <ArrowRight className="size-4" />
            </Link>
          )
        }
      />

      {/* KPI cards */}
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium text-ink-2">Total brand expenses</p>
            <Wallet className="size-4 text-ink-3" />
          </div>
          <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(f.totalCents)}</p>
          <p className="mt-2 text-[13px] text-ink-3">
            {f.expenseCount} expense{f.expenseCount === 1 ? '' : 's'} recorded
          </p>
        </Card>
        {f.partners.map((p) => {
          const partner = partnerOf(p.id);
          return (
            <Card key={p.id} className="p-5">
              <div className="flex items-center justify-between">
                <p className="truncate text-[13px] font-medium text-ink-2">{p.name}’s contribution</p>
                <Avatar name={p.name} color={partner?.color ?? '#888'} size="sm" />
              </div>
              <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(p.paidCents)}</p>
              <p className={cx('mt-2 text-[13px]', Math.round(p.differenceCents) > 0 ? 'text-pos' : Math.round(p.differenceCents) < 0 ? 'text-neg' : 'text-ink-3')}>
                {Math.round(p.differenceCents) > 0 ? '▲ ' : Math.round(p.differenceCents) < 0 ? '▼ ' : ''}
                {differenceText(p.differenceCents)}
              </p>
              {(p.sentCents > 0 || p.receivedCents > 0) && (
                <p className="mt-0.5 text-[12.5px] text-ink-3">
                  Net after reimbursements: <Money cents={Math.round(p.netCents)} signed className="font-medium text-ink-2" />
                </p>
              )}
            </Card>
          );
        })}
        <Card className="p-5">
          <p className="text-[13px] font-medium text-ink-2">Each partner’s fair share</p>
          <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(f.fairShareCents)}</p>
          <p className="mt-2 text-[13px] text-ink-3">50% of total · equal responsibility</p>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <Card>
          <CardHeader title="Financial balance" subtitle="What each partner actually paid vs. what they should have paid" />
          <BalanceTable finance={f} />
          <div className="border-t border-line px-5 py-4">
            <p className="mb-3 text-[13px] font-medium text-ink-2">Share of total expenses paid</p>
            <ContributionSplit finance={f} />
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Monthly spending"
            subtitle="Last 12 months, split by who paid"
            action={
              <Link to="/reports" className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink">
                Reports <ArrowUpRight className="size-3.5" />
              </Link>
            }
          />
          <div className="px-3 pb-4">
            {data.monthly.length ? <MonthlyChart data={data.monthly} partners={partners} height={240} /> : <p className="py-16 text-center text-sm text-ink-3">No data yet.</p>}
          </div>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Recent expenses"
            action={
              <Link to="/expenses" className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink">
                View all <ArrowUpRight className="size-3.5" />
              </Link>
            }
          />
          {data.recentExpenses.length === 0 ? (
            <EmptyState
              icon={<Receipt className="size-5" />}
              title="No expenses yet"
              message="Record the first brand expense — fabric, samples, printing, anything."
              action={
                <Button variant="primary" size="sm" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
                  Add expense
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-line">
              {data.recentExpenses.map((e) => (
                <li key={e.id}>
                  <button onClick={() => setViewing(e.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2/60">
                    <Avatar name={e.paidBy.name} color={partnerOf(e.paidBy.id)?.color ?? e.paidBy.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">{e.title}</p>
                      <p className="truncate text-[12.5px] text-ink-3">
                        {formatDate(e.paymentDate)} · paid by {e.paidBy.name}
                      </p>
                    </div>
                    <span className="hidden sm:block">
                      <CategoryBadge name={e.category.name} color={e.category.color} />
                    </span>
                    <Money cents={e.amountCents} className="text-sm font-semibold text-ink" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Top categories" subtitle="Where the money goes" />
            <div className="px-5 pb-5">
              <CategoryBars data={data.byCategory} limit={5} onSelect={(id) => nav(`/expenses?category=${id}`)} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Manufacturing vs. marketing" subtitle={`Share of ${formatEGP(f.totalCents)}`} />
            <div className="px-5 pb-5">
              <GroupBars data={data.groups} />
            </div>
          </Card>
        </div>
      </div>

      {data.recentSettlements.length > 0 && (
        <p className="mt-5 text-center text-[13px] text-ink-3">
          {f.totalSettledCents > 0 && (
            <>
              {formatEGP(f.totalSettledCents)} in partner reimbursements recorded ({pct((f.totalSettledCents / Math.max(1, f.totalCents)) * 100)} of spend) — these
              are not counted as brand expenses.{' '}
            </>
          )}
          <Link to="/settlement" className="font-medium text-ink underline-offset-2 hover:underline">
            View settlements
          </Link>
        </p>
      )}

      <ExpenseForm open={adding} onClose={() => setAdding(false)} />
      <ExpenseDetail id={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
