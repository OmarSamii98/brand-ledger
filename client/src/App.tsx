import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get } from './lib/api';
import { SessionProvider, useMeQuery } from './lib/session';
import { Layout } from './components/Layout';
import { PageLoader } from './components/ui';
import { SetupPage } from './pages/Setup';
import { LoginPage } from './pages/Login';
import { DashboardPage } from './pages/Dashboard';
import { ExpensesPage } from './pages/Expenses';
import { SettlementPage } from './pages/Settlement';
import { ReportsPage } from './pages/Reports';
import { CategoriesPage } from './pages/Categories';
import { ActivityPage } from './pages/Activity';
import { SettingsPage } from './pages/Settings';

export interface SetupStatus {
  needsSetup: boolean;
  requiresToken: boolean;
  brandName: string;
}

export const useSetupStatus = () => useQuery({ queryKey: ['setup-status'], queryFn: () => get<SetupStatus>('/setup/status'), staleTime: 60_000 });

function Protected() {
  const me = useMeQuery();
  const setup = useSetupStatus();
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    const onExpired = () => {
      qc.removeQueries({ queryKey: ['me'] });
      nav('/login', { replace: true, state: { from: loc.pathname } });
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [nav, qc, loc.pathname]);

  if (me.isLoading || setup.isLoading) return <FullscreenLoader />;
  if (setup.data?.needsSetup) return <Navigate to="/setup" replace />;
  if (!me.data) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return (
    <SessionProvider me={me.data}>
      <Layout />
    </SessionProvider>
  );
}

function FullscreenLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <PageLoader />
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route index element={<DashboardPage />} />
        <Route path="expenses" element={<ExpensesPage />} />
        <Route path="settlement" element={<SettlementPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
