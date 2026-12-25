import React, { useState } from 'react';
import { Home, Play, RotateCcw, Settings, Trophy } from 'lucide-react';
import type { GamePhase, RunSummary } from '../game/types';

interface StatusModalProps {
  phase: GamePhase;
  summary: RunSummary | null;
  signedIn: boolean;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onOpenSettings: () => void;
  onSaveLeaderboard: (summary: RunSummary) => Promise<boolean>;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  phase,
  summary,
  signedIn,
  onResume,
  onRestart,
  onTitle,
  onOpenSettings,
  onSaveLeaderboard,
}) => {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  if (phase !== 'paused' && phase !== 'victory' && phase !== 'gameover') {
    return null;
  }

  const handleSave = async () => {
    if (!summary || saved || saving) return;
    setSaving(true);
    try {
      const ok = await onSaveLeaderboard(summary);
      if (ok) setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/65"
      role="dialog"
      aria-modal="true"
      aria-label={phase === 'paused' ? 'Game Paused' : phase === 'victory' ? 'Summit Reached' : 'Run Ended'}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#101828] border border-amber-300/35 shadow-2xl p-6 text-slate-100 space-y-5">
        <div className="text-center">
          <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">
            {phase === 'paused' ? 'Climb Suspended' : phase === 'victory' ? 'Golden Summit Conquered' : 'Expedition Over'}
          </div>
          <h2 className="text-3xl font-black text-amber-50 mt-1">
            {phase === 'paused' ? 'PAUSED' : phase === 'victory' ? 'VICTORY!' : 'GAME OVER'}
          </h2>
        </div>

        {(phase === 'victory' || phase === 'gameover') && summary && (
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl bg-slate-900 border border-slate-700 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-400">Score</div>
              <div className="text-xl font-black tabular-nums text-amber-300">{summary.score}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-700 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-400">Time</div>
              <div className="text-xl font-black tabular-nums text-sky-200">{fmtTime(summary.clearTimeSec)}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-700 p-3">
              <div className="text-[10px] font-bold uppercase text-slate-400">Falls</div>
              <div className="text-xl font-black tabular-nums text-slate-100">{summary.falls}</div>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {phase === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-sm hover:bg-amber-300 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              Resume Climb
            </button>
          ) : (
            <>
              <button
                type="button"
                data-start="true"
                onClick={() => {
                  setSaved(false);
                  onRestart();
                }}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-sm hover:bg-amber-300 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                {phase === 'victory' ? 'Climb Again' : 'Try Again'}
              </button>
              {signedIn && summary && (
                <button
                  type="button"
                  disabled={saved || saving}
                  onClick={() => void handleSave()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-500/90 text-slate-950 font-bold text-xs hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                >
                  <Trophy className="w-4 h-4" />
                  {saved ? 'Saved to Global Leaderboard!' : saving ? 'Saving…' : 'Save Score to Leaderboard'}
                </button>
              )}
            </>
          )}

          <div className="grid grid-cols-2 gap-2">
            {phase === 'paused' && (
              <button
                type="button"
                onClick={onRestart}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restart
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              Settings
            </button>
            <button
              type="button"
              onClick={onTitle}
              className={`${phase === 'paused' ? 'col-span-2' : ''} inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs font-bold cursor-pointer`}
            >
              <Home className="w-3.5 h-3.5" />
              Title Screen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
