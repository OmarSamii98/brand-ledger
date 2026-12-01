import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, Download, KeyRound, LogOut, Store, UserRound } from 'lucide-react';
import { ApiError, get, post, put } from '../lib/api';
import { useSession } from '../lib/session';
import { COLOR_SWATCHES, fileSize, relativeTime } from '../lib/format';
import { Avatar, Button, Card, CardHeader, Field, Input, PageHeader, cx } from '../components/ui';
import { useToast } from '../components/Toast';

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, security, and workspace data." />
      <div className="grid gap-5 xl:grid-cols-2">
        <ProfileCard />
        <div className="space-y-5">
          <PasswordCard />
          <BrandCard />
        </div>
        <BackupCard />
      </div>
    </>
  );
}

function ProfileCard() {
  const { me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ name: me.name, email: me.email, phone: me.phone ?? '', title: me.title ?? '', color: me.color });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await put('/auth/profile', form);
      await qc.invalidateQueries();
      toast.success('Profile saved');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        toast.error('Could not save', err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><UserRound className="size-4 text-ink-3" />Your profile</span>} subtitle={`Partner ${me.slot}`} />
      <form onSubmit={submit} className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <div className="flex items-center gap-3 sm:col-span-2">
          <Avatar name={form.name || '?'} color={form.color} size="lg" />
          <div className="flex flex-wrap gap-1.5">
            {COLOR_SWATCHES.slice(0, 8).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setForm((f) => ({ ...f, color: c }))}
                className={cx('size-6 rounded-full', form.color === c && 'ring-2 ring-ink ring-offset-2 ring-offset-surface')}
                style={{ background: c }}
                aria-label={`Use colour ${c}`}
                aria-pressed={form.color === c}
              />
            ))}
          </div>
        </div>
        <Field label="Full name" error={errors.name}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} invalid={!!errors.name} />
        </Field>
        <Field label="Email (used to sign in)" error={errors.email}>
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} invalid={!!errors.email} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+20 …" />
        </Field>
        <Field label="Role / title" error={errors.title}>
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Creative Director" />
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" loading={saving}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setErrors({ confirm: 'Passwords do not match' });
    setSaving(true);
    setErrors({});
    try {
      await put('/auth/password', { currentPassword: cur, newPassword: next });
      toast.success('Password changed', 'Your other devices were signed out.');
      setCur('');
      setNext('');
      setConfirm('');
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...err.fields, _: err.message });
    } finally {
      setSaving(false);
    }
  };

  const logoutOthers = async () => {
    const r = await post<{ removed: number }>('/auth/logout-others');
    toast.success('Signed out other devices', `${r.removed} session(s) ended.`);
  };

  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><KeyRound className="size-4 text-ink-3" />Password & sessions</span>} />
      <form onSubmit={submit} className="space-y-3 px-5 pb-5">
        {errors._ && <p className="rounded-lg bg-neg-bg px-3 py-2 text-sm text-neg">{errors._}</p>}
        <Field label="Current password" error={errors.currentPassword}>
          <Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="New password" error={errors.newPassword} hint="At least 8 characters">
            <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Confirm new password" error={errors.confirm}>
            <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="submit" variant="primary" loading={saving} disabled={!cur || !next}>
            Change password
          </Button>
          <Button type="button" variant="ghost" icon={<LogOut className="size-4" />} onClick={logoutOthers}>
            Sign out other devices
          </Button>
        </div>
      </form>
    </Card>
  );
}

function BrandCard() {
  const { brandName } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(brandName);
  const [error, setError] = useState<string>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await put('/settings/brand', { brandName: name });
      await qc.invalidateQueries();
      toast.success('Brand name updated');
      setError(undefined);
    } catch (err) {
      setError((err as ApiError).fields?.brandName ?? (err as Error).message);
    }
  };
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><Store className="size-4 text-ink-3" />Brand</span>} subtitle="Shown to both partners" />
      <form onSubmit={submit} className="flex items-start gap-2 px-5 pb-5">
        <Field label="Brand name" error={error} className="flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" className="mt-[26px]" disabled={name === brandName}>
          Save
        </Button>
      </form>
    </Card>
  );
}

function BackupCard() {
  const { data } = useQuery({ queryKey: ['backups'], queryFn: () => get<{ name: string; size: number; createdAt: string }[]>('/backups') });
  return (
    <Card className="xl:col-span-2">
      <CardHeader
        title={<span className="flex items-center gap-2"><DatabaseBackup className="size-4 text-ink-3" />Backups</span>}
        subtitle="The server snapshots the database automatically every 24 hours and keeps the latest 14. Download a copy anytime and keep it somewhere safe."
        action={
          <a href="/api/backups/download" download>
            <Button variant="primary" icon={<Download className="size-4" />}>
              Download backup now
            </Button>
          </a>
        }
      />
      <div className="border-t border-line">
        {data?.length ? (
          <ul className="divide-y divide-line">
            {data.slice(0, 8).map((b) => (
              <li key={b.name} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                <span className="truncate font-mono text-ink-2">{b.name}</span>
                <span className="shrink-0 text-ink-3">
                  {fileSize(b.size)} · {relativeTime(b.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-[13px] text-ink-3">No snapshots yet — the first one is written a few seconds after the server starts.</p>
        )}
        <p className="border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
          Receipts are stored as files in <code className="font-mono">data/uploads</code> on the server — include that folder in your off-site backups too.
        </p>
      </div>
    </Card>
  );
}
