import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { ApiError, del, post, put } from '../lib/api';
import { useCategories } from '../lib/queries';
import type { Category, CostGroupKey } from '../lib/types';
import { COLOR_SWATCHES, COST_GROUPS, formatEGP } from '../lib/format';
import { Button, Card, ConfirmDialog, ErrorState, Field, Input, Modal, PageHeader, PageLoader, Select, cx } from '../components/ui';
import { useToast } from '../components/Toast';

export function CategoriesPage() {
  const { data, isLoading, error, refetch } = useCategories();
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;

  const toggleArchive = async (c: Category) => {
    try {
      await put(`/categories/${c.id}`, { name: c.name, color: c.color, group: c.group, archived: !c.archived });
      await qc.invalidateQueries();
      toast.success(c.archived ? 'Category restored' : 'Category archived', c.archived ? undefined : 'Existing expenses keep this category.');
    } catch (err) {
      toast.error('Could not update', (err as Error).message);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await del(`/categories/${deleting.id}`);
      await qc.invalidateQueries();
      toast.success('Category deleted');
      setDeleting(null);
    } catch (err) {
      toast.error('Could not delete', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const groups = COST_GROUPS.map((g) => ({ ...g, items: data.filter((c) => c.group === g.key) })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader
        title="Categories"
        subtitle="Predefined clothing-brand categories plus your own. Each belongs to a cost group used in reports."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
            New category
          </Button>
        }
      />
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.key}>
            <h2 className="mb-2.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{g.label}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.items.map((c) => (
                <Card key={c.id} className={cx('flex items-center gap-3 p-4', c.archived && 'opacity-60')}>
                  <span className="size-9 shrink-0 rounded-lg" style={{ background: c.color }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {c.name}
                      {c.archived && <span className="ml-1.5 text-[11px] font-medium text-ink-3">ARCHIVED</span>}
                    </p>
                    <Link to={`/expenses?category=${c.id}`} className="text-[12.5px] text-ink-3 hover:text-ink hover:underline">
                      {c.expenseCount} expense{c.expenseCount === 1 ? '' : 's'} · {formatEGP(c.totalCents)}
                    </Link>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    <IconBtn label="Edit" onClick={() => setEditing(c)}>
                      <Pencil className="size-3.5" />
                    </IconBtn>
                    <IconBtn label={c.archived ? 'Unarchive' : 'Archive'} onClick={() => toggleArchive(c)}>
                      {c.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
                    </IconBtn>
                    {!c.isDefault && c.expenseCount === 0 && (
                      <IconBtn label="Delete" danger onClick={() => setDeleting(c)}>
                        <Trash2 className="size-3.5" />
                      </IconBtn>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>
      <CategoryForm open={editing !== null} category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        title="Delete category?"
        message={`“${deleting?.name}” has no expenses and will be permanently removed.`}
      />
    </>
  );
}

function IconBtn({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cx('rounded-md p-1.5 text-ink-3 transition', danger ? 'hover:bg-neg-bg hover:text-neg' : 'hover:bg-surface-2 hover:text-ink')}
    >
      {children}
    </button>
  );
}

function CategoryForm({ open, onClose, category }: { open: boolean; onClose: () => void; category: Category | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [group, setGroup] = useState<CostGroupKey>('other');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? '');
    setColor(category?.color ?? COLOR_SWATCHES[Math.floor(Math.random() * COLOR_SWATCHES.length)]);
    setGroup(category?.group ?? 'other');
    setErrors({});
  }, [open, category]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (category) await put(`/categories/${category.id}`, { name, color, group });
      else await post('/categories', { name, color, group });
      await qc.invalidateQueries();
      toast.success(category ? 'Category updated' : 'Category created', name);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...err.fields, _: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? 'Edit category' : 'New category'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="cat-form" loading={saving}>
            {category ? 'Save' : 'Create'}
          </Button>
        </>
      }
    >
      <form id="cat-form" onSubmit={submit} className="space-y-4">
        {errors._ && <p className="rounded-lg bg-neg-bg px-3 py-2 text-sm text-neg">{errors._}</p>}
        <Field label="Name" error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pop-up Events" autoFocus invalid={!!errors.name} />
        </Field>
        <Field label="Cost group" hint="Used for the manufacturing vs. marketing report.">
          <Select value={group} onChange={(e) => setGroup(e.target.value as CostGroupKey)}>
            {COST_GROUPS.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Colour">
          <div className="flex flex-wrap gap-2">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={cx('size-8 rounded-lg transition', color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : 'hover:scale-105')}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                aria-pressed={color === c}
              />
            ))}
          </div>
        </Field>
      </form>
    </Modal>
  );
}
