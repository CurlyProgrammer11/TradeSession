import { Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';

const TIME_ZONE = 'Asia/Manila';

const timeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

function WorldClock() {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const timeLabel = timeFormatter.format(now);
  const dateLabel = dateFormatter.format(now);

  return (
    <section
      className="w-full rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] backdrop-blur sm:p-6"
      aria-label="Philippine local time"
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
            <Clock3 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Local Time</span>
          </div>

          <div className="mt-4 flex items-end gap-3">
            <p className="text-4xl font-semibold leading-none tracking-tight text-slate-50 tabular-nums sm:text-5xl lg:text-6xl">
              <span className="sr-only">Current time: </span>
              <time dateTime={now.toISOString()} aria-live="off">
                {timeLabel}
              </time>
            </p>
          </div>

          <p className="mt-3 text-sm text-slate-400 sm:text-base">
            <span className="sr-only">Current date: </span>
            {dateLabel}
          </p>
        </div>

        <div className="flex shrink-0 items-start sm:justify-end">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
              aria-hidden="true"
            />
            <span className="tracking-wide">Philippine Time (PHT / UTC+8)</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export default WorldClock;
