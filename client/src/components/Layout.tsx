import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { IS_GITHUB } from '../lib/mode';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowLeftRight, BarChart3, LayoutDashboard, LogOut, Menu, Receipt, Settings, Tags, X } from 'lucide-react';
import { useSession } from '../lib/session';
import { post } from '../lib/api';
import { Avatar, cx } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/settlement', label: 'Partner Settlement', icon: ArrowLeftRight },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/categories', label: 'Categories', icon: Tags },
  { to: '/activity', label: 'Activity Log', icon: Activity },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function BrandMark({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-ink">
        <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
          <path d="M7 22.5 13.5 9l4.5 8 3-4.8L25 22.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold text-ink">{name}</p>
        <p className="text-[11px] font-medium tracking-wide text-ink-3 uppercase">Partner Ledger</p>
      </div>
    </div>
  );
}

function Presence() {
  const { partners, online, connected, me } = useSession();
  return (
    <div className="rounded-xl border border-line bg-surface-2/60 p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Partners</p>
        <span className={cx('inline-flex items-center gap-1.5 text-[11px] font-medium', connected ? 'text-pos' : 'text-warn')}>
          <span className={cx('size-1.5 rounded-full', connected ? 'bg-pos' : 'bg-warn')} />
          {connected ? (IS_GITHUB ? 'Synced' : 'Live') : 'Reconnecting'}
        </span>
      </div>
      <ul className="space-y-2">
        {partners.map((p) => {
          const isOnline = online.includes(p.id);
          return (
            <li key={p.id} className="flex items-center gap-2.5">
              <span className="relative">
                <Avatar name={p.name} color={p.color} size="sm" />
                {!IS_GITHUB && (
                  <span
                    className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-surface', isOnline ? 'bg-pos' : 'bg-ink-3/50')}
                    title={isOnline ? 'Online' : 'Offline'}
                  />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-ink">
                {p.name}
                {p.id === me.id && <span className="text-ink-3"> (you)</span>}
              </span>
              {!IS_GITHUB && <span className="text-[11px] text-ink-3">{isOnline ? 'online' : 'offline'}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { brandName, me } = useSession();
  const qc = useQueryClient();
  const nav = useNavigate();
  const logout = async () => {
    await post('/auth/logout').catch(() => undefined);
    qc.clear();
    nav('/login', { replace: true });
  };
  return (
    <div className="flex h-full flex-col gap-5 p-4">
      <div className="px-1 pt-1">
        <BrandMark name={brandName} />
      </div>
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cx(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition',
                isActive ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
              )
            }
          >
            <Icon className="size-[17px]" strokeWidth={1.9} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto space-y-3">
        <Presence />
        <div className="flex items-center gap-2.5 rounded-xl px-1">
          <Avatar name={me.name} color={me.color} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-ink">{me.name}</p>
            <p className="truncate text-[12px] text-ink-3">{me.email}</p>
          </div>
          <button onClick={logout} className="rounded-lg p-2 text-ink-3 hover:bg-surface-2 hover:text-ink" title="Sign out" aria-label="Sign out">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const { brandName } = useSession();
  const loc = useLocation();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-bg lg:block">
        <Sidebar />
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/85 px-4 py-3 backdrop-blur lg:hidden">
        <BrandMark name={brandName} />
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink-2 hover:bg-surface-2" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="animate-slide absolute inset-y-0 right-0 w-[85%] max-w-[300px] border-l border-line bg-bg">
            <button onClick={() => setOpen(false)} className="absolute top-4 right-4 rounded-lg p-1.5 text-ink-3 hover:bg-surface-2" aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <main key={loc.pathname} className="animate-fade mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <Outlet />
      </main>
    </div>
  );
}
