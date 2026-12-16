import { CandlestickChart, Globe2 } from 'lucide-react';

function Header() {
  return (
    <header className="w-full border-b border-slate-800/80 bg-slate-950/90 text-slate-100 backdrop-blur">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-400 shadow-[0_0_0_1px_rgba(16,185,129,0.08)]"
            aria-hidden="true"
          >
            <CandlestickChart className="h-6 w-6" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl">
                TradeSession
              </p>
              <span className="hidden rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400 sm:inline-flex">
                Dashboard
              </span>
            </div>
            <p className="mt-0.5 text-sm text-slate-400 sm:text-[0.95rem]">
              Know the session. Watch the market.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-slate-800/80 pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" aria-hidden="true" />
            <span>Live Market View</span>
          </div>

          <div
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-sm text-slate-200"
            aria-label="Timezone: Philippine Time, UTC plus 8"
            title="Philippine Time (UTC+8)"
          >
            <Globe2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span className="font-medium text-slate-100">PHT</span>
            <span className="text-slate-500">(UTC+8)</span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;
