import type { ReactNode } from 'react';
import { ArrowLeftRight, BarChart3, ShieldCheck } from 'lucide-react';

export function AuthShell({ title, subtitle, children, wide }: { title: string; subtitle: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden bg-[#0f0f10] p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-white text-[#0f0f10]">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
              <path d="M7 22.5 13.5 9l4.5 8 3-4.8L25 22.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <span className="font-semibold">Brand Ledger</span>
        </div>
        <div className="my-auto max-w-md">
          <h2 className="font-display text-4xl leading-tight font-bold tracking-tight">Every pound, every partner, always in balance.</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65">
            One shared ledger for launching and running your clothing brand — who paid what, each partner’s 50% share, and exactly what it takes to settle up.
          </p>
          <ul className="mt-10 space-y-4 text-sm text-white/80">
            {[
              [BarChart3, 'Live dashboard of total spend and each partner’s contribution'],
              [ArrowLeftRight, 'Automatic 50/50 balance and settlement tracking'],
              [ShieldCheck, 'Private, shared, real-time workspace for both partners'],
            ].map(([Icon, text]) => {
              const I = Icon as typeof BarChart3;
              return (
                <li key={text as string} className="flex items-center gap-3">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-white/10">
                    <I className="size-4" />
                  </span>
                  {text as string}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-[#2a78d6]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-40 size-72 rounded-full bg-[#eb6834]/20 blur-3xl" />
      </div>
      <div className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className={wide ? 'w-full max-w-xl' : 'w-full max-w-sm'}>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm text-ink-2">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
