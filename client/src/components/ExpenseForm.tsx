import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, ImageIcon, Paperclip, Trash2, Upload } from 'lucide-react';
import { api, ApiError, del, post, put } from '../lib/api';
import { useCategories } from '../lib/queries';
import { useSession } from '../lib/session';
import type { Expense } from '../lib/types';
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES, centsToInput, fileSize, formatEGP, todayISO, toCents } from '../lib/format';
import { Avatar, Button, Field, Input, Modal, Select, Textarea, cx } from './ui';
import { AttachmentAnchor } from '../lib/files';
import { useToast } from './Toast';

interface Props {
  open: boolean;
  onClose: () => void;
  expense?: Expense | null; // edit mode when provided (with attachments loaded)
}

const empty = (meId: number) => ({
  title: '',
  amount: '',
  paymentDate: todayISO(),
  categoryId: '',
  paidBy: String(meId),
  description: '',
  notes: '',
});

export function ExpenseForm({ open, onClose, expense }: Props) {
  const { me, partners } = useSession();
  const { data: categories = [] } = useCategories();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState(empty(me.id));
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState(expense?.attachments ?? []);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setFiles([]);
    setExisting(expense?.attachments ?? []);
    setForm(
      expense
        ? {
            title: expense.title,
            amount: centsToInput(expense.amountCents),
            paymentDate: expense.paymentDate,
            categoryId: String(expense.category.id),
            paidBy: String(expense.paidBy.id),
            description: expense.description ?? '',
            notes: expense.notes ?? '',
          }
        : empty(me.id),
    );
  }, [open, expense, me.id]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: '' }));
  };

  let preview: string | null = null;
  try {
    if (form.amount) preview = formatEGP(toCents(form.amount));
  } catch {
    preview = null;
  }

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next: File[] = [];
    for (const f of Array.from(list)) {
      if (!ALLOWED_UPLOAD_TYPES[f.type]) {
        toast.error('Unsupported file', `${f.name} — only PDF or images are allowed.`);
        continue;
      }
      if (f.size > MAX_UPLOAD_BYTES) {
        toast.error('File too large', `${f.name} is over 10 MB.`);
        continue;
      }
      next.push(f);
    }
    setFiles((cur) => [...cur, ...next].slice(0, 5));
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (form.title.trim().length < 2) e.title = 'Give the expense a short title';
    try {
      if (toCents(form.amount) <= 0) e.amount = 'Amount must be greater than zero';
    } catch {
      e.amount = 'Enter a valid amount, e.g. 12500 or 12,500.50';
    }
    if (!form.paymentDate) e.paymentDate = 'Choose the payment date';
    if (!form.categoryId) e.categoryId = 'Choose a category';
    if (!form.paidBy) e.paidBy = 'Who paid for this?';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setFormError(null);
    const body = {
      title: form.title,
      amount: form.amount,
      paymentDate: form.paymentDate,
      categoryId: Number(form.categoryId),
      paidBy: Number(form.paidBy),
      description: form.description,
      notes: form.notes,
    };
    try {
      const saved = expense
        ? await put<Expense>(`/expenses/${expense.id}`, { ...body, version: expense.version })
        : await post<Expense>('/expenses', body);
      if (files.length) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        try {
          await api(`/expenses/${saved.id}/attachments`, { method: 'POST', form: fd });
        } catch (err) {
          toast.error('Expense saved, but the attachment failed', (err as Error).message);
        }
      }
      await qc.invalidateQueries();
      toast.success(expense ? 'Expense updated' : 'Expense added', `${saved.title} · ${formatEGP(saved.amountCents)}`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setFormError(err.message);
        if (err.status === 409) qc.invalidateQueries();
      } else setFormError('Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  const removeExisting = async (id: number) => {
    try {
      await del(`/attachments/${id}`);
      setExisting((xs) => xs.filter((x) => x.id !== id));
      qc.invalidateQueries();
    } catch (err) {
      toast.error('Could not remove attachment', (err as Error).message);
    }
  };

  const activeCategories = categories.filter((c) => !c.archived || String(c.id) === form.categoryId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={expense ? 'Edit expense' : 'Add brand expense'}
      subtitle="Shared 50/50 between both partners. Record who actually paid."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="expense-form" loading={saving}>
            {expense ? 'Save changes' : 'Add expense'}
          </Button>
        </>
      }
    >
      <form id="expense-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {formError && (
          <div className="rounded-lg border border-neg/30 bg-neg-bg px-3 py-2.5 text-sm text-neg sm:col-span-2" role="alert">
            {formError}
          </div>
        )}
        <Field label="Expense title" error={errors.title} className="sm:col-span-2" htmlFor="ex-title">
          <Input id="ex-title" value={form.title} onChange={set('title')} placeholder="e.g. Fabric order — 200m cotton" invalid={!!errors.title} autoFocus />
        </Field>

        <Field label="Amount (EGP)" error={errors.amount} hint={preview ?? 'Up to 2 decimals'} htmlFor="ex-amount">
          <div className="relative">
            <Input
              id="ex-amount"
              inputMode="decimal"
              value={form.amount}
              onChange={set('amount')}
              placeholder="0"
              className="num pr-14 font-medium"
              invalid={!!errors.amount}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-semibold text-ink-3">EGP</span>
          </div>
        </Field>

        <Field label="Payment date" error={errors.paymentDate} htmlFor="ex-date">
          <Input id="ex-date" type="date" value={form.paymentDate} onChange={set('paymentDate')} max="2100-12-31" invalid={!!errors.paymentDate} />
        </Field>

        <Field label="Category" error={errors.categoryId} htmlFor="ex-cat">
          <Select id="ex-cat" value={form.categoryId} onChange={set('categoryId')} invalid={!!errors.categoryId}>
            <option value="">Select a category…</option>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Paid by" error={errors.paidBy}>
          <div className="grid grid-cols-2 gap-2">
            {partners.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setForm((f) => ({ ...f, paidBy: String(p.id) }))}
                aria-pressed={form.paidBy === String(p.id)}
                aria-label={`Paid by ${p.name}`}
                className={cx(
                  'flex h-10 items-center gap-2 rounded-lg border px-2.5 text-left text-sm font-medium transition',
                  form.paidBy === String(p.id) ? 'border-ink bg-surface-2 text-ink ring-1 ring-ink' : 'border-line text-ink-2 hover:bg-surface-2',
                )}
              >
                <Avatar name={p.name} color={p.color} size="sm" />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </Field>

        <Field label="Description" error={errors.description} className="sm:col-span-2" htmlFor="ex-desc">
          <Textarea id="ex-desc" value={form.description} onChange={set('description')} placeholder="What was purchased, supplier, quantities…" />
        </Field>

        <Field label="Notes" error={errors.notes} className="sm:col-span-2" htmlFor="ex-notes" hint="Optional — invoice number, payment method, anything useful.">
          <Textarea id="ex-notes" value={form.notes} onChange={set('notes')} className="min-h-[60px]" />
        </Field>

        <div className="sm:col-span-2">
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">Receipt / invoice</p>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addFiles(e.dataTransfer.files);
            }}
            className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-surface-2/50 px-4 py-5 text-center"
          >
            <Upload className="size-5 text-ink-3" />
            <p className="text-sm text-ink-2">
              Drag files here or{' '}
              <button type="button" onClick={() => fileInput.current?.click()} className="font-semibold text-brand hover:underline">
                browse
              </button>
            </p>
            <p className="text-xs text-ink-3">PDF, JPG, PNG, WEBP, HEIC · up to 10 MB each</p>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept={Object.keys(ALLOWED_UPLOAD_TYPES).join(',')}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          {(existing.length > 0 || files.length > 0) && (
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {existing.map((a) => (
                <FileRow key={`e${a.id}`} name={a.name} size={a.size} mime={a.mimeType} attachmentId={a.id} onRemove={() => removeExisting(a.id)} />
              ))}
              {files.map((f, i) => (
                <FileRow key={`n${i}`} name={f.name} size={f.size} mime={f.type} pending onRemove={() => setFiles((xs) => xs.filter((_, j) => j !== i))} />
              ))}
            </ul>
          )}
        </div>
      </form>
    </Modal>
  );
}

function FileRow({ name, size, mime, attachmentId, pending, onRemove }: { name: string; size: number; mime: string; attachmentId?: number; pending?: boolean; onRemove: () => void }) {
  const Icon = mime.startsWith('image/') ? ImageIcon : mime === 'application/pdf' ? FileText : Paperclip;
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <Icon className="size-4 shrink-0 text-ink-3" />
      {attachmentId ? (
        <AttachmentAnchor id={attachmentId} name={name} className="min-w-0 flex-1 truncate text-left text-sm text-ink hover:underline">
          {name}
        </AttachmentAnchor>
      ) : (
        <span className="min-w-0 flex-1 truncate text-sm text-ink">{name}</span>
      )}
      <span className="text-xs text-ink-3">
        {fileSize(size)}
        {pending && ' · will upload'}
      </span>
      <button type="button" onClick={onRemove} className="rounded-md p-1 text-ink-3 hover:bg-neg-bg hover:text-neg" aria-label={`Remove ${name}`}>
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}
