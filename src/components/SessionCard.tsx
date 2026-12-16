import { Clock3, Timer } from 'lucide-react';

export type SessionStatus = 'Active' | 'Upcoming' | 'Closed';

export interface SessionCardProps {
  sessionName: string;
  openingTime: string;
  closingTime: string;
  status: SessionStatus;
  countdownLabel: string;
  countdownValue: string;
}

const statusStyles: Record<
  SessionStatus,
  { badge: string; dot: string; label: string; card: string; countdown: string }
> = {
  Active: {
    badge: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]',
    label: 'Active',
    card: 'border-emerald-500/35 bg-slate-900/70 shadow-[0_0_0_1px_rgba(16,185,129,0.10)]',
    countdown: 'text-emerald-300',
  },
  Upcoming: {
    badge: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]',
    label: 'Upcoming',
    card: 'border-slate-800/80 bg-slate-900/60 shadow-[0_0_0_1px_rgba(15,23,42,0.4)]',
    countdown: 'text-amber-200',
  },
  Closed: {
    badge: 'border-slate-600/70 bg-slate-800/80 text-slate-300',
    dot: 'bg-slate-400',
    label: 'Closed',
    card: 'border-slate-800/80 bg-slate-900/60 shadow-[0_0_0_1px_rgba(15,23,42,0.4)]',
    countdown: 'text-slate-200',
  },
};

function SessionCard({
  sessionName,
  openingTime,
  closingTime,
  status,
  countdownLabel,
  countdownValue,
}: SessionCardProps) {
  const statusStyle = statusStyles[status];

  return (
    <article
      className={`flex h-full flex-col rounded-2xl border p-3 transition-colors duration-200 hover:border-slate-700/90 sm:p-6 ${statusStyle.card}`}
    >
      <div className="flex items-start justify-between gap-2 sm:gap-4">
        <div className="min-w-0">
          <p className="hidden text-xs font-medium uppercase tracking-[0.18em] text-slate-500 sm:block">
            Trading Session
          </p>
          <h3 className="text-base font-semibold tracking-tight text-slate-50 sm:mt-2 sm:text-2xl">
            {sessionName}
          </h3>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-medium sm:gap-2 sm:px-3 sm:text-xs ${statusStyle.badge}`}
          aria-label={`Session status: ${statusStyle.label}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
          {statusStyle.label}
        </span>
      </div>

      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/40 p-2 sm:mt-5 sm:p-4">
        <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400 sm:text-xs sm:tracking-[0.16em]">
          <Clock3 className="h-3.5 w-3.5 text-emerald-400 sm:h-4 sm:w-4" aria-hidden="true" />
          <span>Session Hours (PHT)</span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:mt-3 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500 sm:text-[11px] sm:tracking-[0.14em]">
              Opens
            </p>
            <p className="mt-1 whitespace-nowrap text-[11px] font-medium leading-5 text-slate-100 tabular-nums sm:text-base">
              {openingTime}
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500 sm:text-[11px] sm:tracking-[0.14em]">
              Closes
            </p>
            <p className="mt-1 whitespace-nowrap text-[11px] font-medium leading-5 text-slate-100 tabular-nums sm:text-base">
              {closingTime}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/20 px-2.5 py-2.5 sm:mt-4 sm:px-4 sm:py-3">
        <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500 sm:gap-2 sm:text-[11px] sm:tracking-[0.14em]">
            <Timer className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="whitespace-nowrap">{countdownLabel}</span>
          </div>
          <p className={`text-sm font-semibold tabular-nums sm:text-base ${statusStyle.countdown}`}>
            {countdownValue}
          </p>
        </div>
      </div>
    </article>
  );
}

export default SessionCard;
