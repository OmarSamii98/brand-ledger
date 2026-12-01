import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, ImageIcon, Pencil, Trash2 } from 'lucide-react';
import { del, get } from '../lib/api';
import type { Expense } from '../lib/types';
import { COST_GROUPS, fileSize, formatDate, formatEGP, relativeTime } from '../lib/format';
import { Avatar, Button, CategoryBadge, ConfirmDialog, Modal, PageLoader } from './ui';
import { ExpenseForm } from './ExpenseForm';
import { useToast } from './Toast';

export function useExpenseDetail(id: number | null) {
  return useQuery({ queryKey: ['expense', id], queryFn: () => get<Expense>(`/expenses/${id}`), enabled: id != null });
}

/** View an expense; edit/delete from here. */
export function ExpenseDetail({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data: e, isLoading, error } = useExpenseDetail(id);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();

  const remove = async () => {
    if (!e) return;
    setDeleting(true);
    try {
      await del(`/expenses/${e.id}`);
      await qc.invalidateQueries();
      toast.success('Expense deleted', 'Balances were recalculated. You can restore it from the Activity Log.');
      setConfirm(false);
      onClose();
    } catch (err) {
      toast.error('Could not delete', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={id != null && !editing}
        onClose={onClose}
        title="Expense details"
        footer={
          e && (
            <>
              <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setConfirm(true)} className="mr-auto text-neg hover:bg-neg-bg hover:text-neg">
                Delete
              </Button>
              <Button variant="primary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
                Edit
              </Button>
            </>
          )
        }
      >
        {isLoading && <PageLoader />}
        {error && <p className="text-sm text-neg">{(error as Error).message}</p>}
        {e && (
          <div className="space-y-5">
            <div>
              <CategoryBadge name={e.category.name} color={e.category.color} />
              <h3 className="mt-2 text-lg font-semibold text-ink">{e.title}</h3>
              <p className="num mt-1 font-display text-3xl font-bold tracking-tight text-ink">{formatEGP(e.amountCents)}</p>
              <p className="mt-1 text-sm text-ink-3">Each partner’s share: {formatEGP(e.amountCents / 2)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-line bg-surface-2/50 p-4 text-sm">
              <div>
                <dt className="text-ink-3">Paid by</dt>
                <dd className="mt-1 flex items-center gap-2 font-medium text-ink">
                  <Avatar name={e.paidBy.name} color={e.paidBy.color} size="sm" />
                  {e.paidBy.name}
                </dd>
              </div>
              <div>
                <dt className="text-ink-3">Payment date</dt>
                <dd className="mt-1 font-medium text-ink">{formatDate(e.paymentDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Cost group</dt>
                <dd className="mt-1 font-medium text-ink">{COST_GROUPS.find((g) => g.key === e.category.group)?.label}</dd>
              </div>
              <div>
                <dt className="text-ink-3">Recorded by</dt>
                <dd className="mt-1 font-medium text-ink">
                  {e.createdBy.name} <span className="font-normal text-ink-3">· {relativeTime(e.createdAt)}</span>
                </dd>
              </div>
              {e.version > 1 && (
                <div className="col-span-2">
                  <dt className="text-ink-3">Last edited</dt>
                  <dd className="mt-1 font-medium text-ink">
                    {e.updatedBy.name} <span className="font-normal text-ink-3">· {relativeTime(e.updatedAt)}</span>
                  </dd>
                </div>
              )}
            </dl>
            {e.description && (
              <section>
                <h4 className="text-[13px] font-medium text-ink-3">Description</h4>
                <p className="mt-1 text-sm whitespace-pre-wrap text-ink">{e.description}</p>
              </section>
            )}
            {e.notes && (
              <section>
                <h4 className="text-[13px] font-medium text-ink-3">Notes</h4>
                <p className="mt-1 text-sm whitespace-pre-wrap text-ink">{e.notes}</p>
              </section>
            )}
            <section>
              <h4 className="text-[13px] font-medium text-ink-3">Attachments</h4>
              {e.attachments?.length ? (
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {e.attachments.map((a) => (
                    <li key={a.id} className="overflow-hidden rounded-xl border border-line">
                      {a.mimeType.startsWith('image/') && a.mimeType !== 'image/heic' ? (
                        <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">
                          <img src={`/api/attachments/${a.id}`} alt={a.name} className="h-32 w-full bg-surface-2 object-cover" loading="lazy" />
                        </a>
                      ) : (
                        <a
                          href={`/api/attachments/${a.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex h-32 items-center justify-center bg-surface-2 text-ink-3 hover:text-ink"
                        >
                          {a.mimeType === 'application/pdf' ? <FileText className="size-8" /> : <ImageIcon className="size-8" />}
                        </a>
                      )}
                      <div className="flex items-center gap-2 px-3 py-2">
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{a.name}</span>
                        <span className="text-xs text-ink-3">{fileSize(a.size)}</span>
                        <a href={`/api/attachments/${a.id}?download=1`} className="rounded p-1 text-ink-3 hover:text-ink" aria-label={`Download ${a.name}`}>
                          <Download className="size-3.5" />
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-ink-3">No receipt attached.</p>
              )}
            </section>
          </div>
        )}
      </Modal>
      <ExpenseForm open={editing} expense={e} onClose={() => setEditing(false)} />
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={remove}
        loading={deleting}
        title="Delete this expense?"
        message={
          <>
            <strong className="text-ink">{e?.title}</strong> ({e && formatEGP(e.amountCents)}) will be removed from the totals and both partners’ balances will be
            recalculated. The record stays in the Activity Log and can be restored.
          </>
        }
      />
    </>
  );
}
