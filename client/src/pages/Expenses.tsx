import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, Download, Paperclip, Plus, Receipt, Search, X } from 'lucide-react';
import { get, qs } from '../lib/api';
import { useCategories } from '../lib/queries';
import { useSession } from '../lib/session';
import type { ExpensePage } from '../lib/types';
import { formatDate } from '../lib/format';
import { Avatar, Button, Card, CategoryBadge, EmptyState, ErrorState, Input, Money, PageHeader, PageLoader, PartnerChip, Select, cx } from '../components/ui';
import { ExpenseForm } from '../components/ExpenseForm';
import { ExpenseDetail } from '../components/ExpenseDetail';
import { DownloadButton } from '../lib/files';

const KEYS = ['q', 'partner', 'category', 'from', 'to', 'sort', 'order', 'page'] as const;

export function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const { partners, partnerOf } = useSession();
  const { data: categories = [] } = useCategories();
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  const filters = useMemo(() => Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<(typeof KEYS)[number], string>, [params]);
  const sort = filters.sort || 'date';
  const order = filters.order || 'desc';
  const orderLabel =
    sort === 'amount' ? (order === 'desc' ? 'Highest first' : 'Lowest first') : order === 'desc' ? 'Newest first' : 'Oldest first';

  // Debounced search box
  const [search, setSearch] = useState(filters.q);
  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (search !== filters.q) update({ q: search });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(patch: Partial<Record<(typeof KEYS)[number], string>>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  }

  const query = qs({ ...filters, sort, order, pageSize: 25 });
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['expenses', query],
    queryFn: () => get<ExpensePage>(`/expenses${query}`),
    placeholderData: keepPreviousData,
  });

  const active = KEYS.filter((k) => !['sort', 'order', 'page'].includes(k) && filters[k]).length;
  const exportPath = `/export/expenses.csv${qs({ q: filters.q, partner: filters.partner, category: filters.category, from: filters.from, to: filters.to })}`;

  return (
    <>
      <PageHeader
        title="Expense history"
        subtitle="Every brand expense, who paid it, and when."
        actions={
          <>
            <DownloadButton path={exportPath} icon={<Download className="size-4" />}>
              Export CSV
            </DownloadButton>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
              Add expense
            </Button>
          </>
        }
      />

      {/* Filters */}
      <Card className="mb-4 p-3">
        {/* Each control keeps its natural width so its text is never cut off; the row wraps instead. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:min-w-[300px] sm:flex-[1_1_300px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, description, notes…" className="pl-9" aria-label="Search expenses" />
          </div>
          <Select value={filters.partner} onChange={(e) => update({ partner: e.target.value })} aria-label="Filter by partner" className="sm:w-auto">
            <option value="">All partners</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                Paid by {p.name}
              </option>
            ))}
          </Select>
          <Select value={filters.category} onChange={(e) => update({ category: e.target.value })} aria-label="Filter by category" className="sm:w-auto">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.archived ? ' (archived)' : ''}
              </option>
            ))}
          </Select>
          <label className="flex w-full items-center gap-2 sm:w-auto">
            <span className="w-10 shrink-0 text-[13px] text-ink-3 sm:w-auto">From</span>
            <Input type="date" value={filters.from} onChange={(e) => update({ from: e.target.value })} aria-label="From date" className="sm:w-auto" />
          </label>
          <label className="flex w-full items-center gap-2 sm:w-auto">
            <span className="w-10 shrink-0 text-[13px] text-ink-3 sm:w-auto">To</span>
            <Input type="date" value={filters.to} onChange={(e) => update({ to: e.target.value })} aria-label="To date" className="sm:w-auto" />
          </label>
          <div className="flex w-full gap-2 sm:w-auto">
            <Select value={sort} onChange={(e) => update({ sort: e.target.value })} aria-label="Sort by" className="flex-1 sm:w-auto sm:flex-none">
              <option value="date">Sort by date</option>
              <option value="amount">Sort by amount</option>
              <option value="created">Sort by recently added</option>
            </Select>
            <Button
              className="shrink-0"
              onClick={() => update({ order: order === 'desc' ? 'asc' : 'desc' })}
              aria-label={`${orderLabel} — click to reverse`}
              title="Click to reverse the order"
              icon={order === 'desc' ? <ArrowDownWideNarrow className="size-4" /> : <ArrowUpNarrowWide className="size-4" />}
            >
              {orderLabel}
            </Button>
          </div>
        </div>
        {active > 0 && (
          <div className="mt-2 flex items-center gap-2 px-1">
            <span className="text-[12.5px] text-ink-3">
              {active} filter{active > 1 ? 's' : ''} active
            </span>
            <button onClick={() => setParams(new URLSearchParams(), { replace: true })} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-ink hover:underline">
              <X className="size-3" /> Clear all
            </button>
          </div>
        )}
      </Card>

      {isLoading ? (
        <PageLoader />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <Card className={cx('overflow-hidden transition-opacity', isFetching && 'opacity-70')}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3 text-[13px]">
            <span className="text-ink-2">
              <strong className="text-ink">{data.total}</strong> expense{data.total === 1 ? '' : 's'}
              {active ? ' matching filters' : ''}
            </span>
            <span className="text-ink-2">
              Total: <Money cents={data.totalCents} className="font-semibold text-ink" />
            </span>
          </div>

          {data.items.length === 0 ? (
            <EmptyState
              icon={<Receipt className="size-5" />}
              title={active ? 'No matching expenses' : 'No expenses yet'}
              message={active ? 'Try adjusting or clearing the filters.' : 'Add your first brand expense to get started.'}
            />
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden w-full text-sm md:table">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] tracking-wide text-ink-3 uppercase">
                    <th className="py-2.5 pr-3 pl-5 font-medium">Date</th>
                    <th className="px-3 py-2.5 font-medium">Expense</th>
                    <th className="px-3 py-2.5 font-medium">Category</th>
                    <th className="px-3 py-2.5 font-medium">Paid by</th>
                    <th className="py-2.5 pr-5 pl-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((e) => (
                    <tr key={e.id} onClick={() => setViewing(e.id)} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-2/60">
                      <td className="py-3 pr-3 pl-5 whitespace-nowrap text-ink-2">{formatDate(e.paymentDate)}</td>
                      <td className="max-w-[340px] px-3 py-3">
                        <button className="block max-w-full truncate text-left font-medium text-ink hover:underline" onClick={() => setViewing(e.id)}>
                          {e.title}
                        </button>
                        {e.description && <p className="truncate text-[12.5px] text-ink-3">{e.description}</p>}
                      </td>
                      <td className="max-w-[220px] px-3 py-3">
                        <CategoryBadge name={e.category.name} color={e.category.color} />
                      </td>
                      <td className="px-3 py-3">
                        <PartnerChip name={e.paidBy.name} color={partnerOf(e.paidBy.id)?.color ?? e.paidBy.color} />
                      </td>
                      <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap">
                        {e.attachmentCount > 0 && <Paperclip className="mr-2 inline size-3.5 text-ink-3" aria-label="Has attachment" />}
                        <Money cents={e.amountCents} className="font-semibold text-ink" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Mobile cards */}
              <ul className="divide-y divide-line md:hidden">
                {data.items.map((e) => (
                  <li key={e.id}>
                    <button onClick={() => setViewing(e.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left">
                      <Avatar name={e.paidBy.name} color={partnerOf(e.paidBy.id)?.color ?? e.paidBy.color} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-medium text-ink">{e.title}</p>
                          <Money cents={e.amountCents} className="shrink-0 text-sm font-semibold text-ink" />
                        </div>
                        <p className="mt-0.5 text-[12.5px] text-ink-3">
                          {formatDate(e.paymentDate)} · {e.paidBy.name}
                          {e.attachmentCount > 0 && ' · 📎'}
                        </p>
                        <div className="mt-1.5">
                          <CategoryBadge name={e.category.name} color={e.category.color} />
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>

              {data.pages > 1 && (
                <div className="flex items-center justify-between border-t border-line px-5 py-3 text-[13px] text-ink-2">
                  <span>
                    Page {data.page} of {data.pages}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={data.page <= 1} onClick={() => update({ page: String(data.page - 1) })} icon={<ChevronLeft className="size-4" />}>
                      Prev
                    </Button>
                    <Button size="sm" disabled={data.page >= data.pages} onClick={() => update({ page: String(data.page + 1) })}>
                      Next <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      )}
      {data && data.total > 0 && filters.partner === '' && (
        <p className="mt-3 text-center text-[12.5px] text-ink-3">
          Showing brand expenses only. Partner reimbursements are tracked separately under Partner Settlement and never added to these totals.
        </p>
      )}

      <ExpenseForm open={adding} onClose={() => setAdding(false)} />
      <ExpenseDetail id={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
