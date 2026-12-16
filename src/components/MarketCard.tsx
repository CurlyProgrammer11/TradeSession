import { Bitcoin, ChartNoAxesCombined, Coins, Gem } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type MarketCategory = 'Forex' | 'Gold' | 'Indices' | 'Cryptocurrency';

export interface MarketCardProps {
  category: MarketCategory;
  instruments: string[];
  description: string;
}

const categoryConfig: Record<MarketCategory, { icon: LucideIcon; label: string; accent: string }> = {
  Forex: {
    icon: Coins,
    label: 'Forex',
    accent: 'border-emerald-400/20 bg-emerald-500/10 text-emerald-400',
  },
  Gold: {
    icon: Gem,
    label: 'Gold',
    accent: 'border-amber-400/20 bg-amber-500/10 text-amber-300',
  },
  Indices: {
    icon: ChartNoAxesCombined,
    label: 'Indices',
    accent: 'border-sky-400/20 bg-sky-500/10 text-sky-300',
  },
  Cryptocurrency: {
    icon: Bitcoin,
    label: 'Cryptocurrency',
    accent: 'border-violet-400/20 bg-violet-500/10 text-violet-300',
  },
};

function MarketCard({ category, instruments, description }: MarketCardProps) {
  const config = categoryConfig[category];
  const Icon = config.icon;

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] transition-colors duration-200 hover:border-slate-700/90 sm:p-6">
      <div className="flex items-start gap-4">
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${config.accent}`}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>

        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
            Market Category
          </p>
          <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl">
            {config.label}
          </h3>
        </div>
      </div>

      <div className="mt-5">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
          Instruments
        </p>
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${category} instruments`}>
          {instruments.map((instrument) => (
            <li key={instrument}>
              <span className="inline-flex items-center rounded-full border border-slate-700/80 bg-slate-950/50 px-3 py-1 text-xs font-medium text-slate-200">
                {instrument}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-5 text-sm leading-6 text-slate-400">{description}</p>
    </article>
  );
}

export default MarketCard;
