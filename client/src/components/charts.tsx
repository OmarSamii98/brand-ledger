import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CategoryTotal, GroupTotal, MonthTotal, Partner } from '../lib/types';
import { COST_GROUPS, compactEGP, formatEGP, monthLabel, pct } from '../lib/format';

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-[180px] rounded-xl border border-line bg-surface px-3 py-2.5 text-[13px] shadow-pop">
      <p className="mb-1.5 font-semibold text-ink">{title}</p>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-ink-2">
            {r.color && <span className="size-2 rounded-full" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="num font-medium text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Stacked monthly spend by partner (one y-axis, 2px gap between segments). */
export function MonthlyChart({ data, partners, height = 260 }: { data: MonthTotal[]; partners: Partner[]; height?: number }) {
  const rows = data.map((m) => {
    const r: Record<string, number | string> = { month: m.month, total: m.totalCents };
    for (const p of partners) r[`p${p.id}`] = m.byPartner[p.id] ?? 0;
    return r;
  });
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 px-1 text-[12.5px] text-ink-2">
        {partners.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} />
            Paid by {p.name}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="month" tickFormatter={(m) => monthLabel(m)} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tickFormatter={compactEGP} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            cursor={{ radius: 6 }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={monthLabel(String(label), true)}
                  rows={[
                    ...partners.map((p) => ({ label: p.name, value: formatEGP(Number(payload[0].payload[`p${p.id}`])), color: p.color })),
                    { label: 'Total', value: formatEGP(Number(payload[0].payload.total)) },
                  ]}
                />
              ) : null
            }
          />
          {partners.map((p, i) => (
            <Bar
              key={p.id}
              dataKey={`p${p.id}`}
              stackId="a"
              fill={p.color}
              stroke="var(--surface)"
              strokeWidth={1}
              radius={i === partners.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
              maxBarSize={44}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars — magnitude in a single hue, values direct-labelled. */
export function CategoryBars({ data, limit, onSelect }: { data: CategoryTotal[]; limit?: number; onSelect?: (id: number) => void }) {
  const rows = limit ? data.slice(0, limit) : data;
  const max = Math.max(1, ...rows.map((r) => r.totalCents));
  if (!rows.length) return <p className="px-1 py-8 text-center text-sm text-ink-3">No expenses in this period.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.categoryId}>
          <button
            type="button"
            onClick={() => onSelect?.(r.categoryId)}
            className="group block w-full text-left"
            title={`${r.name}: ${formatEGP(r.totalCents)} · ${r.count} expense${r.count === 1 ? '' : 's'} · ${pct(r.pct)}`}
          >
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2 text-ink">
                <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="truncate group-hover:underline">{r.name}</span>
              </span>
              <span className="num shrink-0 text-ink">
                <span className="font-semibold">{formatEGP(r.totalCents)}</span>
                <span className="ml-1.5 text-ink-3">{pct(r.pct)}</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface-2">
              <div className="h-full rounded-full transition-all" style={{ width: `${(r.totalCents / max) * 100}%`, background: 'var(--chart-bar)' }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Manufacturing vs marketing vs operations — share of total spend. */
export function GroupBars({ data }: { data: GroupTotal[] }) {
  const total = data.reduce((a, g) => a + g.totalCents, 0);
  return (
    <ul className="space-y-3.5">
      {data.map((g) => {
        const label = COST_GROUPS.find((x) => x.key === g.group)?.label ?? g.group;
        return (
          <li key={g.group}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="text-ink">{label}</span>
              <span className="num text-ink">
                <span className="font-semibold">{formatEGP(g.totalCents)}</span>
                <span className="ml-1.5 text-ink-3">{total ? pct(g.pct) : '—'}</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface-2">
              <div className="h-full rounded-full" style={{ width: `${g.pct}%`, background: 'var(--chart-bar)' }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Paid vs fair share per partner — grouped bars on one axis. */
export function PartnerCompareChart({
  partners,
  height = 220,
}: {
  partners: { id: number; name: string; color: string; paidCents: number; fairShareCents: number }[];
  height?: number;
}) {
  const rows = partners.map((p) => ({ name: p.name, paid: p.paidCents, share: p.fairShareCents, color: p.color }));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4 px-1 text-[12.5px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-ink-2" /> Actually paid (partner colour)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] border border-dashed border-ink-3" /> Fair share (50%)
        </span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barGap={4} barCategoryGap="30%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" tickLine={false} axisLine={false} />
          <YAxis tickFormatter={compactEGP} tickLine={false} axisLine={false} width={48} />
          <Tooltip
            cursor={{ radius: 6 }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={String(label)}
                  rows={[
                    { label: 'Actually paid', value: formatEGP(Number(payload[0].payload.paid)), color: String(payload[0].payload.color) },
                    { label: 'Fair share', value: formatEGP(Number(payload[0].payload.share)) },
                    { label: 'Difference', value: formatEGP(Number(payload[0].payload.paid) - Number(payload[0].payload.share), { signed: true }) },
                  ]}
                />
              ) : null
            }
          />
          <Bar dataKey="paid" radius={[4, 4, 0, 0]} maxBarSize={56} shape={(props: any) => <rect {...rectProps(props)} fill={props.payload.color} />} />
          <Bar dataKey="share" radius={[4, 4, 0, 0]} maxBarSize={56} fill="transparent" stroke="var(--ink-3)" strokeDasharray="4 3" strokeWidth={1.5} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// Rounded-top rect for custom bar shape.
function rectProps(p: { x: number; y: number; width: number; height: number }) {
  return { x: p.x, y: p.y, width: p.width, height: Math.max(0, p.height), rx: 4, ry: 4 };
}
