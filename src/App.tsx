import Header from './components/Header';
import WorldClock from './components/WorldClock';

function App() {
  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100">
      <Header />

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <WorldClock />

        <section
          className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-[0_0_0_1px_rgba(15,23,42,0.4)]"
          aria-labelledby="trading-sessions-title"
        >
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">
              Market Overview
            </p>
            <h2
              id="trading-sessions-title"
              className="text-xl font-semibold tracking-tight text-slate-50 sm:text-2xl"
            >
              Trading Sessions
            </h2>
            <p className="max-w-2xl text-sm text-slate-400 sm:text-base">
              Session dashboard coming soon.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
