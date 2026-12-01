import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { get, qs } from '../lib/api';
import { useSession } from '../lib/session';
import type { Report } from '../lib/types';
import { formatDate, formatEGP, isoOf, monthLabel, pct } from '../lib/format';
import { Button, Card, CardHeader, ErrorState, Input, Money, PageHeader, PageLoader, Segmented, cx } from '../components/ui';
import { CategoryBars, GroupBars, MonthlyChart, PartnerCompareChart } from '../components/charts';

type Preset = 'all' | 'month' | '3m' | 'year' | 'custom';

function rangeFor(p: Preset): { from?: string; to?: string } {
  const now = new Date();
  if (p === 'month') return { from: isoOf(new Date(now.getFullYear(), now.getMonth(), 1)) };
  if (p === '3m') return { from: isoOf(new Date(now.getFullYear(), now.getMonth() - 2, 1)) };
  if (p === 'year') return { from: `${now.getFullYear()}-01-01` };
  return {};
}

export function ReportsPage() {
  const [preset, setPreset] = useState<Preset>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const { partners } = useSession();
  const nav = useNavigate();
  const range = useMemo(() => (preset === 'custom' ? { from: custom.from || undefined, to: custom.to || undefined } : rangeFor(preset)), [preset, custom]);
  const query = qs(range);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['reports', query],
    queryFn: () => get<Report>(`/reports${query}`),
    placeholderData: keepPreviousData,
  });
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'expense' | 'settlement'>('all');

  const periodLabel =
    preset === 'all'
      ? 'All time'
      : preset === 'custom'
        ? `${custom.from ? formatDate(custom.from) : 'Beginning'} – ${custom.to ? formatDate(custom.to) : 'today'}`
        : `${formatDate(range.from!)} – today`;

  return (
    <>
      <PageHeader
        title="Reports & analytics"
        subtitle="Where the brand’s money is going, and who is funding it."
        actions={
          <>
            <a href={`/api/export/report.xlsx${query}`} download>
              <Button variant="primary" icon={<FileSpreadsheet className="size-4" />}>
                Export Excel
              </Button>
            </a>
            <a href={`/api/export/expenses.csv${query}`} download>
              <Button icon={<FileText className="size-4" />}>Expenses CSV</Button>
            </a>
          </>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Segmented<Preset>
          value={preset}
          onChange={setPreset}
          className="w-full overflow-x-auto sm:w-auto"
          options={[
            { value: 'all', label: 'All time' },
            { value: 'year', label: 'This year' },
            { value: '3m', label: 'Last 3 months' },
            { value: 'month', label: 'This month' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="From" className="w-auto" />
            <span className="text-ink-3">–</span>
            <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="To" className="w-auto" />
          </div>
        )}
      </div>

      {isLoading ? (
        <PageLoader />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <div className={cx('space-y-5 transition-opacity', isFetching && 'opacity-70')}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-5">
              <p className="text-[13px] font-medium text-ink-2">Spent · {periodLabel}</p>
              <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(data.totalCents)}</p>
              <p className="mt-2 text-[13px] text-ink-3">{data.count} expenses</p>
            </Card>
            {data.partners.map((p) => (
              <Card key={p.id} className="p-5">
                <p className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
                  <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name}
                </p>
                <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(p.paidCents)}</p>
                <p className="mt-2 text-[13px] text-ink-3">
                  {pct(p.pct)} of period spend · {p.count} expenses
                </p>
              </Card>
            ))}
            <Card className="p-5">
              <p className="text-[13px] font-medium text-ink-2">Average per month</p>
              <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">
                {formatEGP(data.monthly.length ? data.totalCents / data.monthly.length : 0)}
              </p>
              <p className="mt-2 text-[13px] text-ink-3">over {data.monthly.length || 0} month(s)</p>
            </Card>
          </div>

          <Card>
            <CardHeader title="Monthly expense trend" subtitle="Stacked by the partner who paid" />
            <div className="px-3 pb-4">
              {data.monthly.length ? <MonthlyChart data={data.monthly} partners={partners} height={300} /> : <Empty />}
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Expenses by category" subtitle="Click a category to see its expenses" />
              <div className="px-5 pb-5">
                <CategoryBars data={data.byCategory} onSelect={(id) => nav(`/expenses${qs({ category: id, ...range })}`)} />
              </div>
            </Card>
            <div className="space-y-5">
              <Card>
                <CardHeader title="Partner contribution comparison" subtitle="Actually paid vs. 50% fair share for this period" />
                <div className="px-3 pb-4">{data.totalCents ? <PartnerCompareChart partners={data.partners} /> : <Empty />}</div>
                <div className="grid grid-cols-2 border-t border-line">
                  {data.partners.map((p) => (
                    <div key={p.id} className="border-line px-5 py-3 not-last:border-r">
                      <p className="text-[12.5px] text-ink-3">{p.name} paid</p>
                      <p className="num text-lg font-semibold text-ink">{pct(p.pct)}</p>
                      <p className="text-[12px] text-ink-3">of total expenses</p>
                    </div>
                  ))}
                </div>
              </Card>
              <Card>
                <CardHeader title="Manufacturing vs. marketing costs" subtitle="Cost groups — configure each category’s group under Categories" />
                <div className="px-5 pb-5">
                  <GroupBars data={data.groups} />
                </div>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader
              title="Complete financial history"
              subtitle="Brand expenses and partner reimbursements in chronological order"
              action={
                <Segmented
                  value={ledgerFilter}
                  onChange={setLedgerFilter}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'expense', label: 'Expenses' },
                    { value: 'settlement', label: 'Settlements' },
                  ]}
                />
              }
            />
            <div className="max-h-[560px] overflow-auto border-t border-line">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-line text-left text-[12px] tracking-wide text-ink-3 uppercase">
                    <th className="py-2.5 pr-3 pl-5 font-medium">Date</th>
                    <th className="px-3 py-2.5 font-medium">Type</th>
                    <th className="px-3 py-2.5 font-medium">Description</th>
                    <th className="px-3 py-2.5 font-medium">Party</th>
                    <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                    <th className="py-2.5 pr-5 pl-3 text-right font-medium">Brand total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.ledger
                    .filter((l) => ledgerFilter === 'all' || l.kind === ledgerFilter)
                    .slice()
                    .reverse()
                    .map((l) => (
                      <tr key={`${l.kind}-${l.id}`} className="border-b border-line last:border-0">
                        <td className="py-2.5 pr-3 pl-5 whitespace-nowrap text-ink-2">{formatDate(l.date)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cx(
                              'rounded-md px-2 py-0.5 text-[12px] font-medium',
                              l.kind === 'expense' ? 'bg-surface-2 text-ink-2' : 'bg-warn-bg text-warn',
                            )}
                          >
                            {l.kind === 'expense' ? 'Expense' : 'Settlement'}
                          </span>
                        </td>
                        <td className="max-w-[280px] truncate px-3 py-2.5 text-ink">
                          {l.title}
                          {l.category && <span className="text-ink-3"> · {l.category}</span>}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-ink-2">{l.kind === 'expense' ? `Paid by ${l.partyA}` : `${l.partyA} → ${l.partyB}`}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <Money cents={l.amountCents} className="font-medium text-ink" />
                        </td>
                        <td className="py-2.5 pr-5 pl-3 text-right whitespace-nowrap text-ink-3">
                          <Money cents={l.runningTotalCents} />
                        </td>
                      </tr>
                    ))}
                  {data.ledger.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-ink-3">
                        Nothing recorded in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
              “Brand total” is the running sum of brand expenses within the selected period; reimbursements never change it.
            </p>
          </Card>

          {data.monthly.length > 0 && (
            <Card>
              <CardHeader title="Monthly table" subtitle="Accessible table view of the trend chart" />
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] tracking-wide text-ink-3 uppercase">
                      <th className="py-2.5 pr-3 pl-5 font-medium">Month</th>
                      {partners.map((p) => (
                        <th key={p.id} className="px-3 py-2.5 text-right font-medium">
                          {p.name}
                        </th>
                      ))}
                      <th className="py-2.5 pr-5 pl-3 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.monthly
                      .slice()
                      .reverse()
                      .map((m) => (
                        <tr key={m.month} className="border-b border-line last:border-0">
                          <td className="py-2.5 pr-3 pl-5 text-ink">{monthLabel(m.month, true)}</td>
                          {partners.map((p) => (
                            <td key={p.id} className="px-3 py-2.5 text-right text-ink-2">
                              <Money cents={m.byPartner[p.id] ?? 0} />
                            </td>
                          ))}
                          <td className="py-2.5 pr-5 pl-3 text-right font-semibold text-ink">
                            <Money cents={m.totalCents} />
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function Empty() {
  return <p className="py-16 text-center text-sm text-ink-3">No expenses in this period.</p>;
}
