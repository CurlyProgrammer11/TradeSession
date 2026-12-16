import { Clock3 } from 'lucide-react';

export type SessionStatus = 'Active' | 'Upcoming' | 'Closed';

export interface SessionCardProps {
  sessionName: string;
  openingTime: string;
  closingTime: string;
  status: SessionStatus;
  marketDescription: string;
}

const statusStyles: Record<SessionStatus, { badge: string; dot: string; label: string }> = {
  Active: {
    badge: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]',
    label: 'Active',
  },
  Upcoming: {
    badge: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
    dot: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]',
    label: 'Upcoming',
  },
  Closed: {
    badge: 'border-slate-600/70 bg-slate-800/80 text-slate-300',
    dot: 'bg-slate-400',
    label: 'Closed',
  },
};

function SessionCard({
  sessionName,
  openingTime,
  closingTime,
  status,
  marketDescription,
}: SessionCardProps) {
  const statusStyle = statusStyles[status];

  return (
    <article className="flex h-full flex-col rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] transition-colors duration-200 hover:border-slate-700/90 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-500">
            Trading Session
          </p>
          <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl">
            {sessionName}
          </h3>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${statusStyle.badge}`}
          aria-label={`Session status: ${statusStyle.label}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`} aria-hidden="true" />
          {statusStyle.label}
        </span>
      </div>

      <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-slate-400">
          <Clock3 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>Session Hours</span>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
              Opens
            </p>
            <p className="mt-1 text-base font-medium text-slate-100 tabular-nums">
              {openingTime}
            </p>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
              Closes
            </p>
            <p className="mt-1 text-base font-medium text-slate-100 tabular-nums">
              {closingTime}
            </p>
          </div>
        </div>
      </div>

      <p className="mt-5 text-sm leading-6 text-slate-400">{marketDescription}</p>
    </article>
  );
}

export default SessionCard;
