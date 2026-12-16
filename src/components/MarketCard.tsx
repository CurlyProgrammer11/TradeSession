import { useState } from 'react';
import { Bitcoin, ChartNoAxesCombined, ChevronDown, ChevronUp, Coins, Gem } from 'lucide-react';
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
  const [showDetails, setShowDetails] = useState(false);
  const config = categoryConfig[category];
  const Icon = config.icon;
  const detailsId = `market-details-${category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] transition-colors duration-200 hover:border-slate-700/90 sm:p-6">
      <div className="flex items-start gap-3 sm:gap-4">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:h-11 sm:w-11 ${config.accent}`}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500 sm:text-xs sm:tracking-[0.18em]">
            Market Category
          </p>
          <h3 className="mt-1.5 break-words text-base font-semibold leading-snug tracking-tight text-slate-50 sm:mt-2 sm:text-2xl sm:leading-tight">
            {config.label}
          </h3>
        </div>
      </div>

      <div className="mt-4 sm:mt-5">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
          Instruments
        </p>
        <ul className="mt-2.5 flex flex-wrap gap-1.5 sm:mt-3 sm:gap-2" aria-label={`${category} instruments`}>
          {instruments.map((instrument) => (
            <li key={instrument}>
              <span className="inline-flex items-center rounded-full border border-slate-700/80 bg-slate-950/50 px-2.5 py-1 text-[11px] font-medium text-slate-200 sm:px-3 sm:text-xs">
                {instrument}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 sm:mt-5">
        <p
          id={detailsId}
          className={`${showDetails ? 'block' : 'hidden'} text-sm leading-6 text-slate-400 sm:block`}
        >
          {description}
        </p>
        <button
          type="button"
          onClick={() => setShowDetails((value) => !value)}
          className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 transition-colors hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 sm:hidden"
          aria-expanded={showDetails}
          aria-controls={detailsId}
        >
          <span>{showDetails ? 'Hide details' : 'Show details'}</span>
          {showDetails ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </article>
  );
}

export default MarketCard;
