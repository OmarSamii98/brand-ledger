import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowLeftRight, Download, HandCoins, Info, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { ApiError, del, get, post } from '../lib/api';
import { useSession } from '../lib/session';
import type { FinanceSummary, Settlement } from '../lib/types';
import { centsToInput, formatDate, formatEGP, todayISO, toCents } from '../lib/format';
import {
  Avatar,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  Delta,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Money,
  PageHeader,
  PageLoader,
  Select,
  Textarea,
} from '../components/ui';
import { BalanceStatus, BalanceTable } from '../components/finance';
import { useToast } from '../components/Toast';
import { DownloadButton } from '../lib/files';

interface SettlementData {
  summary: FinanceSummary;
  settlements: Settlement[];
}

export function SettlementPage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['settlements'], queryFn: () => get<SettlementData>('/settlements') });
  const { partnerOf } = useSession();
  const [recording, setRecording] = useState(false);
  const [removing, setRemoving] = useState<Settlement | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;
  const f = data.summary;
  const over = f.partners.find((p) => p.id === f.overpaidId);
  const under = f.partners.find((p) => p.id === f.underpaidId);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await del(`/settlements/${removing.id}`);
      await qc.invalidateQueries();
      toast.success('Reimbursement removed', 'Balances were recalculated.');
      setRemoving(null);
    } catch (err) {
      toast.error('Could not remove', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Partner settlement"
        subtitle="Who has paid more, who has paid less, and what it takes to get back to 50/50."
        actions={
          <>
            <DownloadButton path="/export/settlements.csv" icon={<Download className="size-4" />}>
              Export CSV
            </DownloadButton>
            <Button variant="primary" icon={<HandCoins className="size-4" />} onClick={() => setRecording(true)}>
              Record reimbursement
            </Button>
          </>
        }
      />

      <BalanceStatus
        finance={f}
        action={
          f.settlement && (
            <Button variant="primary" onClick={() => setRecording(true)}>
              Settle {formatEGP(f.settlement.amountCents)}
            </Button>
          )
        }
      />

      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
            <TrendingUp className="size-4 text-pos" /> Paid more
          </div>
          {over ? (
            <>
              <p className="mt-3 flex items-center gap-2 text-lg font-semibold text-ink">
                <Avatar name={over.name} color={partnerOf(over.id)?.color ?? '#888'} size="sm" /> {over.name}
              </p>
              <p className="mt-1 text-[13px] text-ink-2">
                <Delta cents={over.netCents} /> above their fair share
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-3">Nobody — contributions are equal.</p>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
            <TrendingDown className="size-4 text-neg" /> Paid less
          </div>
          {under ? (
            <>
              <p className="mt-3 flex items-center gap-2 text-lg font-semibold text-ink">
                <Avatar name={under.name} color={partnerOf(under.id)?.color ?? '#888'} size="sm" /> {under.name}
              </p>
              <p className="mt-1 text-[13px] text-ink-2">
                <Delta cents={under.netCents} /> below their fair share
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-3">Nobody — contributions are equal.</p>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
            <ArrowLeftRight className="size-4 text-ink-3" /> Amount to balance
          </div>
          <p className="num mt-3 font-display text-[28px] leading-none font-bold tracking-tight text-ink">{formatEGP(f.outstandingCents)}</p>
          <p className="mt-2 text-[13px] text-ink-3">{f.status === 'balanced' ? 'Fully balanced ✓' : `${f.settlement?.fromName} → ${f.settlement?.toName}`}</p>
        </Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader title="Contribution breakdown" subtitle="Brand expenses paid, fair share, and reimbursements between partners" />
          <BalanceTable finance={f} />
        </Card>
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 size-4 shrink-0 text-brand" />
            <div className="space-y-3 text-[13.5px] leading-relaxed text-ink-2">
              <p className="font-semibold text-ink">Three separate kinds of money</p>
              <p>
                <strong className="text-ink">Brand expenses</strong> — money spent on the brand. Total so far: <Money cents={f.totalCents} className="font-semibold text-ink" />.
              </p>
              <p>
                <strong className="text-ink">Partner contributions</strong> — how much of those expenses each partner actually paid
                {f.partners.map((p, i) => (
                  <span key={p.id}>
                    {i === 0 ? ': ' : ' and '}
                    {p.name} <Money cents={p.paidCents} className="font-semibold text-ink" />
                  </span>
                ))}
                .
              </p>
              <p>
                <strong className="text-ink">Partner-to-partner settlements</strong> — reimbursements that move money between you to even out contributions. They{' '}
                <em>never</em> increase brand expenses. Recorded so far: <Money cents={f.totalSettledCents} className="font-semibold text-ink" />.
              </p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Reimbursement history" subtitle="Partner-to-partner payments" />
        {data.settlements.length === 0 ? (
          <EmptyState icon={<HandCoins className="size-5" />} title="No reimbursements yet" message="When one partner pays the other back, record it here to keep balances accurate." />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {data.settlements.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <div className="flex items-center gap-1.5">
                  <Avatar name={s.fromName} color={partnerOf(s.fromId)?.color ?? s.fromColor} size="sm" />
                  <ArrowRight className="size-3.5 text-ink-3" />
                  <Avatar name={s.toName} color={partnerOf(s.toId)?.color ?? s.toColor} size="sm" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">
                    <strong>{s.fromName}</strong> paid <strong>{s.toName}</strong>
                  </p>
                  <p className="truncate text-[12.5px] text-ink-3">
                    {formatDate(s.date)}
                    {s.method && ` · ${s.method}`}
                    {s.notes && ` · ${s.notes}`} · recorded by {s.createdByName}
                  </p>
                </div>
                <Money cents={s.amountCents} className="text-sm font-semibold text-ink" />
                <button onClick={() => setRemoving(s)} className="rounded-md p-1.5 text-ink-3 hover:bg-neg-bg hover:text-neg" aria-label="Remove reimbursement">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SettlementForm open={recording} onClose={() => setRecording(false)} summary={f} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        loading={busy}
        title="Remove this reimbursement?"
        confirmLabel="Remove"
        message={
          removing && (
            <>
              The {formatEGP(removing.amountCents)} payment from {removing.fromName} to {removing.toName} will be removed and balances recalculated. Brand
              expense totals are not affected. The change is kept in the Activity Log.
            </>
          )
        }
      />
    </>
  );
}

function SettlementForm({ open, onClose, summary }: { open: boolean; onClose: () => void; summary: FinanceSummary }) {
  const { partners } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const s = summary.settlement;
    setFrom(String(s?.fromId ?? partners[1]?.id ?? ''));
    setTo(String(s?.toId ?? partners[0]?.id ?? ''));
    setAmount(s ? centsToInput(s.amountCents) : '');
    setDate(todayISO());
    setMethod('');
    setNotes('');
    setErrors({});
    setFormError(null);
  }, [open, summary.settlement, partners]);

  let cents = 0;
  try {
    cents = amount ? toCents(amount) : 0;
  } catch {
    cents = 0;
  }
  const s = summary.settlement;
  const exceeds = s && String(s.fromId) === from && cents > s.amountCents;
  const wrongWay = s && from && String(s.fromId) !== from;
  const balancedAlready = !s;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await post('/settlements', { fromUserId: Number(from), toUserId: Number(to), amount, date, method, notes });
      await qc.invalidateQueries();
      toast.success('Reimbursement recorded', 'Balances updated. Brand expense totals are unchanged.');
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const swap = (v: string, which: 'from' | 'to') => {
    const other = partners.find((p) => String(p.id) !== v);
    if (which === 'from') {
      setFrom(v);
      if (other) setTo(String(other.id));
    } else {
      setTo(v);
      if (other) setFrom(String(other.id));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record partner reimbursement"
      subtitle="Money paid from one partner to the other. Not a brand expense."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="settle-form" loading={saving}>
            Record reimbursement
          </Button>
        </>
      }
    >
      <form id="settle-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {formError && <div className="rounded-lg border border-neg/30 bg-neg-bg px-3 py-2.5 text-sm text-neg sm:col-span-2">{formError}</div>}
        <Field label="Paid by (from)" error={errors.fromUserId}>
          <Select value={from} onChange={(e) => swap(e.target.value, 'from')}>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Received by (to)" error={errors.toUserId}>
          <Select value={to} onChange={(e) => swap(e.target.value, 'to')}>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount (EGP)" error={errors.amount} hint={s ? `Outstanding: ${formatEGP(s.amountCents)}` : 'Partners are currently balanced'}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="num" invalid={!!errors.amount} />
        </Field>
        <Field label="Date" error={errors.date}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Method" className="sm:col-span-2" hint="Optional — cash, bank transfer, InstaPay, Vodafone Cash…">
          <Input value={method} onChange={(e) => setMethod(e.target.value)} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-[60px]" />
        </Field>
        {(exceeds || wrongWay || balancedAlready) && cents > 0 && (
          <div className="rounded-lg border border-warn/30 bg-warn-bg px-3 py-2.5 text-[13px] text-warn sm:col-span-2">
            {balancedAlready
              ? 'Partners are already balanced — this payment will create a new imbalance.'
              : wrongWay
                ? `Heads up: ${s!.fromName} is the one who owes. Recording this direction increases the imbalance.`
                : `This is more than the ${formatEGP(s!.amountCents)} outstanding — the balance will flip the other way.`}
          </div>
        )}
      </form>
    </Modal>
  );
}
