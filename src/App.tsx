import { useEffect, useState } from 'react';
import { ArrowRightLeft, Globe2 } from 'lucide-react';
import Header from './components/Header';
import WorldClock from './components/WorldClock';
import SessionCard from './components/SessionCard';
import MarketCard from './components/MarketCard';
import { marketRecommendations } from './data/markets';
import {
  areLondonAndNewYorkActive,
  getAllSessionStatuses,
  type SessionStatusSnapshot,
} from './utils/sessionTime';

interface DashboardData {
  sessions: SessionStatusSnapshot[];
  isLondonNewYorkOverlapActive: boolean;
}

function getDashboardData(referenceDate: Date): DashboardData {
  return {
    sessions: getAllSessionStatuses(referenceDate),
    isLondonNewYorkOverlapActive: areLondonAndNewYorkActive(referenceDate),
  };
}

function formatCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

function getSessionSectionId(sessionName: string): string {
  return `market-${sessionName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

function getDefaultRecommendationSession(sessions: SessionStatusSnapshot[]): string {
  const activeSession = sessions.find((session) => session.status === 'Active');
  if (activeSession) return activeSession.session;

  const upcomingOrClosed = sessions.filter((session) => session.status !== 'Active');
  if (upcomingOrClosed.length > 0) {
    const nextSession = upcomingOrClosed.reduce((soonest, current) =>
      current.countdownSeconds < soonest.countdownSeconds ? current : soonest,
    );
    return nextSession.session;
  }

  return marketRecommendations[0]?.session ?? sessions[0]?.session ?? 'Sydney';
}

function App() {
  const [dashboardData, setDashboardData] = useState<DashboardData>(() => getDashboardData(new Date()));
  const [selectedRecommendationSession, setSelectedRecommendationSession] = useState<string>(() =>
    getDefaultRecommendationSession(getDashboardData(new Date()).sessions),
  );

  useEffect(() => {
    // Single shared timer + single shared reference Date per refresh tick.
    const intervalId = window.setInterval(() => {
      const now = new Date();
      setDashboardData(getDashboardData(now));
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const { sessions, isLondonNewYorkOverlapActive } = dashboardData;
  const activeCount = sessions.filter((session) => session.status === 'Active').length;
  const upcomingCount = sessions.filter((session) => session.status === 'Upcoming').length;
  const closedCount = sessions.filter((session) => session.status === 'Closed').length;

  const handleSessionNavClick = (sessionName: string) => {
    const target = document.getElementById(getSessionSectionId(sessionName));
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const selectedRecommendation =
    marketRecommendations.find((sessionData) => sessionData.session === selectedRecommendationSession) ??
    marketRecommendations[0];

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100">
      <Header />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:gap-6 sm:px-6 sm:py-8 lg:px-8">
        <WorldClock />

        <section
          className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] sm:p-6"
          aria-labelledby="trading-sessions-title"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-emerald-400 sm:text-xs">
                Market Overview
              </p>
              <h2
                id="trading-sessions-title"
                className="mt-1.5 text-lg font-semibold tracking-tight text-slate-50 sm:mt-2 sm:text-2xl"
              >
                Trading Sessions
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-slate-400 sm:mt-2 sm:text-base">
                Track the four major Forex sessions in Philippine time. Statuses and countdowns update
                every second using the same reference time.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 sm:p-4 lg:max-w-md">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-200">
                  <ArrowRightLeft className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span className="truncate sm:whitespace-normal">London–New York Overlap</span>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:px-3 sm:text-xs ${
                    isLondonNewYorkOverlapActive
                      ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-600/70 bg-slate-800/80 text-slate-300'
                  }`}
                  aria-label={`London and New York overlap is ${isLondonNewYorkOverlapActive ? 'active' : 'inactive'}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isLondonNewYorkOverlapActive
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                        : 'bg-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  {isLondonNewYorkOverlapActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-400 sm:mt-3 sm:text-sm sm:leading-6">
                <span className="sm:hidden">Approximate Forex overlap window.</span>
                <span className="hidden sm:inline">
                  This indicates when London and New York session windows are both active at the same
                  time (an approximate Forex session overlap).
                </span>
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 sm:mt-6 sm:gap-3">
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/30 p-2.5 sm:p-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-slate-500 sm:text-[11px] sm:tracking-[0.14em]">
                <span className="sm:hidden">Active</span>
                <span className="hidden sm:inline">Active Sessions</span>
              </p>
              <div className="mt-1.5 flex items-end justify-between gap-2 sm:mt-2 sm:gap-3">
                <p className="text-xl font-semibold tabular-nums text-slate-50 sm:text-2xl">{activeCount}</p>
                <span className="hidden items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  Live
                </span>
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/30 p-2.5 sm:p-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-slate-500 sm:text-[11px] sm:tracking-[0.14em]">
                <span className="sm:hidden">Upcoming</span>
                <span className="hidden sm:inline">Upcoming Sessions</span>
              </p>
              <div className="mt-1.5 flex items-end justify-between gap-2 sm:mt-2 sm:gap-3">
                <p className="text-xl font-semibold tabular-nums text-slate-50 sm:text-2xl">{upcomingCount}</p>
                <span className="hidden items-center gap-2 rounded-full border border-amber-400/20 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                  Next
                </span>
              </div>
            </div>

            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/30 p-2.5 sm:p-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-slate-500 sm:text-[11px] sm:tracking-[0.14em]">
                <span className="sm:hidden">Closed</span>
                <span className="hidden sm:inline">Closed Sessions</span>
              </p>
              <div className="mt-1.5 flex items-end justify-between gap-2 sm:mt-2 sm:gap-3">
                <p className="text-xl font-semibold tabular-nums text-slate-50 sm:text-2xl">{closedCount}</p>
                <span className="hidden items-center gap-2 rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                  Off
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-6 sm:gap-4 xl:grid-cols-4">
            {sessions.map((session) => {
              const countdownLabel = session.status === 'Active' ? 'Closes in' : 'Opens in';

              return (
                <SessionCard
                  key={session.session}
                  sessionName={session.session}
                  openingTime={session.manilaTimes.open}
                  closingTime={session.manilaTimes.close}
                  status={session.status}
                  countdownLabel={countdownLabel}
                  countdownValue={formatCountdown(session.countdownSeconds)}
                />
              );
            })}
          </div>
        </section>

        <section
          className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 shadow-[0_0_0_1px_rgba(15,23,42,0.4)] sm:p-6"
          aria-labelledby="market-recommendations-title"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-emerald-400 sm:text-xs">
                Watchlist Guide
              </p>
              <h2
                id="market-recommendations-title"
                className="mt-1.5 text-lg font-semibold tracking-tight text-slate-50 sm:mt-2 sm:text-2xl"
              >
                Market Recommendations by Session
              </h2>
              <p className="mt-1.5 text-sm leading-6 text-slate-400 sm:mt-2 sm:text-base">
                Educational watchlist ideas for each regional session. These are context-based
                suggestions, not live prices or trading signals.
              </p>
            </div>

            <nav aria-label="Jump to session recommendations" className="hidden w-full lg:block lg:w-auto">
              <div className="flex flex-wrap gap-2">
                {marketRecommendations.map((sessionData) => (
                  <button
                    key={sessionData.session}
                    type="button"
                    onClick={() => handleSessionNavClick(sessionData.session)}
                    className="inline-flex items-center rounded-lg border border-slate-700/80 bg-slate-950/40 px-3 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-emerald-400/30 hover:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
                    aria-controls={getSessionSectionId(sessionData.session)}
                  >
                    {sessionData.session}
                  </button>
                ))}
              </div>
            </nav>
          </div>

          <div className="mt-4 lg:hidden">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
              Select session
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="tablist" aria-label="Select market recommendation session">
              {marketRecommendations.map((sessionData) => {
                const isSelected = sessionData.session === selectedRecommendationSession;
                return (
                  <button
                    key={sessionData.session}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls="mobile-market-recommendations"
                    onClick={() => setSelectedRecommendationSession(sessionData.session)}
                    className={`inline-flex min-h-10 items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 ${
                      isSelected
                        ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700/80 bg-slate-950/40 text-slate-300 hover:border-slate-600 hover:text-slate-100'
                    }`}
                  >
                    {sessionData.session}
                  </button>
                );
              })}
            </div>
          </div>

          <div id="mobile-market-recommendations" className="mt-4 lg:hidden">
            {selectedRecommendation ? (
              <article className="rounded-2xl border border-slate-800 bg-slate-950/30 p-3 sm:p-5">
                <div className="border-b border-slate-800/80 pb-3 sm:pb-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Globe2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        <h3 className="text-base font-semibold tracking-tight text-slate-50 sm:text-xl">
                          {selectedRecommendation.session}
                        </h3>
                      </div>
                      <p className="mt-2 text-sm leading-6 text-slate-400">
                        {selectedRecommendation.description}
                      </p>
                    </div>
                    <p className="shrink-0 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500 sm:text-xs sm:tracking-[0.14em]">
                      {selectedRecommendation.recommendations.length} categories
                    </p>
                  </div>
                </div>

                {selectedRecommendation.recommendations.length > 0 ? (
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:gap-4">
                    {selectedRecommendation.recommendations.map((recommendation) => (
                      <MarketCard
                        key={`${selectedRecommendation.session}-${recommendation.category}`}
                        category={recommendation.category}
                        instruments={recommendation.instruments}
                        description={recommendation.reason}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-400">
                    No market recommendations available for this session.
                  </p>
                )}
              </article>
            ) : (
              <p className="text-sm text-slate-400">No session market recommendation data available.</p>
            )}
          </div>

          <div className="mt-6 hidden space-y-6 lg:block">
            {marketRecommendations.map((sessionData) => (
              <article
                key={sessionData.session}
                id={getSessionSectionId(sessionData.session)}
                className="scroll-mt-24 rounded-2xl border border-slate-800 bg-slate-950/30 p-4 sm:p-5"
              >
                <div className="flex flex-col gap-2 border-b border-slate-800/80 pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Globe2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      <h3 className="text-lg font-semibold tracking-tight text-slate-50 sm:text-xl">
                        {sessionData.session}
                      </h3>
                    </div>
                    <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                      {sessionData.description}
                    </p>
                  </div>
                  <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate-500">
                    {sessionData.recommendations.length} categories
                  </p>
                </div>

                {sessionData.recommendations.length > 0 ? (
                  <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {sessionData.recommendations.map((recommendation) => (
                      <MarketCard
                        key={`${sessionData.session}-${recommendation.category}`}
                        category={recommendation.category}
                        instruments={recommendation.instruments}
                        description={recommendation.reason}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-400">
                    No market recommendations available for this session.
                  </p>
                )}
              </article>
            ))}

            {marketRecommendations.length === 0 && (
              <p className="text-sm text-slate-400">No session market recommendation data available.</p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
