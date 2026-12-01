import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, post } from '../lib/api';
import { useSetupStatus } from '../App';
import { useMeQuery } from '../lib/session';
import { Button, Field, Input, PageLoader } from '../components/ui';
import { AuthShell } from './AuthShell';
import { IS_GITHUB } from '../lib/mode';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const setup = useSetupStatus();
  const me = useMeQuery();

  if (setup.isLoading || me.isLoading) return <PageLoader />;
  if (setup.data?.needsSetup) return <Navigate to="/setup" replace />;
  if (me.data) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await post('/auth/login', { email, password });
      await qc.invalidateQueries({ queryKey: ['me'] });
      const from = (loc.state as { from?: string } | null)?.from;
      nav(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title={`Welcome back`} subtitle={`Sign in to ${setup.data?.brandName ?? 'your brand'}’s shared ledger.`}>
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-lg border border-neg/30 bg-neg-bg px-3 py-2.5 text-sm text-neg">
            {error}
          </div>
        )}
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Button type="submit" variant="primary" className="w-full" loading={loading}>
          Sign in
        </Button>
        <p className="text-center text-xs text-ink-3">
          {IS_GITHUB
            ? 'Forgot your password? Partner 1 can set a new one by re-running the setup command.'
            : 'Forgot your password? Ask whoever hosts the app to run the reset-password command.'}
        </p>
      </form>
    </AuthShell>
  );
}
