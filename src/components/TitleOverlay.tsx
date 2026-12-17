import React from 'react';

interface TitleOverlayProps {
  hasSavedGame: boolean;
  savedSolDay: number | null;
  onStartNew: () => void;
  onContinueSaved: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  hasSavedGame,
  savedSolDay,
  onStartNew,
  onContinueSaved,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-8 md:p-14">
      <div
        className="fixed inset-y-0 left-0 w-full md:w-[520px] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(7, 9, 13, 0.88) 0%, rgba(7, 9, 13, 0.52) 68%, rgba(7, 9, 13, 0) 100%)',
        }}
      />

      <div className="relative z-10 max-w-lg pt-6 md:pt-12 pointer-events-auto">
        <div className="mb-5 flex items-center gap-3.5">
          <svg viewBox="0 0 64 64" className="w-12 h-12 shrink-0" aria-hidden="true">
            <circle cx="32" cy="32" r="29" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.5" />
            <path d="M16 41 Q32 33 48 41" fill="none" stroke="#c25934" strokeWidth="2.5" strokeLinecap="round" />
            <rect x="23" y="25" width="18" height="9" rx="1.5" fill="#e2e8f0" stroke="#0f172a" strokeWidth="1" />
            <line x1="36" y1="25" x2="36" y2="17" stroke="#e2e8f0" strokeWidth="2" />
            <rect x="33" y="15" width="7" height="4" rx="1" fill="#38bdf8" />
            <circle cx="24" cy="37" r="3" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
            <circle cx="32" cy="37" r="3" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
            <circle cx="40" cy="37" r="3" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
          </svg>
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-400">
            Mars Exploration Adventure
          </div>
        </div>

        <h1 className="font-display text-4xl md:text-6xl font-bold tracking-tight text-slate-50 leading-[1.04] mb-4">
          Mars Rover
          <span className="block text-amber-400 mt-1">Search for Life</span>
        </h1>

        <p className="text-base text-slate-200 leading-relaxed max-w-md mb-8">
          Drive across Mars, collect glowing rocks and crystals, boost out of trouble with thrusters, and search for hidden alien life!
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {hasSavedGame ? (
            <>
              <button
                type="button"
                data-start="true"
                onClick={onContinueSaved}
                className="px-7 py-3.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-lg"
              >
                Continue Game (Day {savedSolDay ?? 1})
              </button>
              <button
                type="button"
                onClick={onStartNew}
                className="px-5 py-3.5 bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700 font-semibold text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                New Game
              </button>
            </>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onStartNew}
              className="px-8 py-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-lg"
            >
              Start Exploring
            </button>
          )}
        </div>
      </div>

      <div className="relative z-10 text-xs font-mono-tabular text-slate-200/90 flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        <span>W A S D Drive</span>
        <span aria-hidden="true">·</span>
        <span>Space Brake</span>
        <span aria-hidden="true">·</span>
        <span className="text-sky-300 font-semibold">Hold Shift Thrusters</span>
        <span aria-hidden="true">·</span>
        <span>E Collect / Check</span>
        <span aria-hidden="true">·</span>
        <span>I Bag</span>
        <span aria-hidden="true">·</span>
        <span>M Map</span>
        <span aria-hidden="true">·</span>
        <span>V Camera</span>
        <span aria-hidden="true">·</span>
        <span>F Lights</span>
      </div>
    </div>
  );
};
