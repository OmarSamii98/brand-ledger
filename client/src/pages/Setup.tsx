import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, post } from '../lib/api';
import { useSetupStatus } from '../App';
import { Button, Field, Input, PageLoader } from '../components/ui';
import { AuthShell } from './AuthShell';
import { IS_GITHUB } from '../lib/mode';

const blank = { name: '', email: '', password: '' };

export function SetupPage() {
  const setup = useSetupStatus();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [brandName, setBrandName] = useState('');
  const [token, setToken] = useState('');
  const [partners, setPartners] = useState([{ ...blank }, { ...blank }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (setup.isLoading) return <PageLoader />;
  if (setup.data && !setup.data.needsSetup) return <Navigate to="/login" replace />;
  if (IS_GITHUB)
    return (
      <AuthShell title="Almost ready" subtitle="This workspace hasn’t been set up yet.">
        <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-ink-2 shadow-card">
          <p>
            Partner 1 finishes setup once, from the project folder on their computer, by running{' '}
            <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12.5px]">npm run github:setup</code>.
          </p>
          <p>It asks for the brand name, both partners’ names, emails and passwords, then publishes the site. Reload this page afterwards to sign in.</p>
        </div>
      </AuthShell>
    );

  const update = (i: number, k: keyof typeof blank, v: string) => setPartners((ps) => ps.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrors({});
    setLoading(true);
    try {
      await post('/setup', { brandName, setupToken: token || undefined, partners });
      await qc.invalidateQueries();
      nav('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        setError(err.message);
      } else setError('Setup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell wide title="Set up your brand workspace" subtitle="Create the shared ledger and an account for each of the two partners. This can only be done once.">
      <form onSubmit={submit} className="space-y-6" noValidate>
        {error && (
          <div role="alert" className="rounded-lg border border-neg/30 bg-neg-bg px-3 py-2.5 text-sm text-neg">
            {error}
          </div>
        )}
        <Field label="Brand name" error={errors.brandName} htmlFor="brand">
          <Input id="brand" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="e.g. Nile Threads" autoFocus invalid={!!errors.brandName} />
        </Field>
        {setup.data?.requiresToken && (
          <Field label="Setup token" hint="Provided by whoever deployed the app (SETUP_TOKEN)." htmlFor="token">
            <Input id="token" value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
        )}
        <div className="grid gap-5 sm:grid-cols-2">
          {partners.map((p, i) => (
            <fieldset key={i} className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-card">
              <legend className="px-1 text-[13px] font-semibold text-ink">Partner {i + 1}</legend>
              <Field label="Full name" error={errors[`partners.${i}.name`]}>
                <Input value={p.name} onChange={(e) => update(i, 'name', e.target.value)} invalid={!!errors[`partners.${i}.name`]} />
              </Field>
              <Field label="Email" error={errors[`partners.${i}.email`]}>
                <Input type="email" value={p.email} onChange={(e) => update(i, 'email', e.target.value)} invalid={!!errors[`partners.${i}.email`]} />
              </Field>
              <Field label="Password" error={errors[`partners.${i}.password`]} hint="At least 8 characters">
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={p.password}
                  onChange={(e) => update(i, 'password', e.target.value)}
                  invalid={!!errors[`partners.${i}.password`]}
                />
              </Field>
            </fieldset>
          ))}
        </div>
        <p className="text-xs text-ink-3">You’ll be signed in as Partner 1. Share Partner 2’s initial password privately — they can change it under Settings.</p>
        <Button type="submit" variant="primary" className="w-full" loading={loading}>
          Create workspace
        </Button>
      </form>
    </AuthShell>
  );
}
