import React from 'react';
import { Download, Play, Settings, Users } from 'lucide-react';
import type { UpdateState } from '../game/types';

interface TitleScreenProps {
  onStart: () => void;
  onOpenMultiplayer: () => void;
  onOpenSettings: (tab?: 'controls' | 'getapp' | 'updates') => void;
  updateState: UpdateState;
  playerName: string | null;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  onOpenMultiplayer,
  onOpenSettings,
  updateState,
  playerName,
}) => {
  return (
    <div className="fixed inset-0 pointer-events-none flex flex-col justify-between p-6 md:p-10 z-20">
      {/* Top row: minimal brand mark + optional update indicator (no navbar) */}
      <div className="flex items-start justify-between">
        <div className="pointer-events-auto">
          {playerName && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#111827]/75 border border-amber-300/25 text-amber-100 text-xs font-medium tracking-wide">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>{playerName}</span>
            </div>
          )}
        </div>
        {updateState.status === 'available' && updateState.latest && (
          <button
            type="button"
            onClick={() => onOpenSettings('updates')}
            className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs tracking-wide shadow-lg hover:bg-amber-400 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Update v{updateState.latest.version} Ready
          </button>
        )}
      </div>

      {/* Left negative-space hero title lockup & <=3 menu actions */}
      <div className="max-w-lg my-auto">
        <svg
          viewBox="0 0 560 112"
          className="w-[330px] sm:w-[480px] max-w-[88vw] h-auto mb-5 drop-shadow-[0_6px_18px_rgba(12,18,28,0.65)]"
          role="img"
          aria-label="TETHERBOUND"
        >
          {/* Interlocking chain emblem */}
          <g transform="translate(8, 12)">
            <circle cx="32" cy="44" r="24" fill="none" stroke="#1e293b" strokeWidth="14" />
            <circle cx="32" cy="44" r="24" fill="none" stroke="#f0c36d" strokeWidth="8" />
            <circle cx="64" cy="44" r="24" fill="none" stroke="#1e293b" strokeWidth="14" />
            <circle cx="64" cy="44" r="24" fill="none" stroke="#38bdf8" strokeWidth="8" />
            <path d="M48 8 L60 28 L36 28 Z" fill="#fef3c7" stroke="#1e293b" strokeWidth="3" />
          </g>
          {/* Display lettering */}
          <text
            x="110"
            y="62"
            fill="#fff8eb"
            stroke="#0f172a"
            strokeWidth="8"
            paintOrder="stroke fill"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            fontWeight="900"
            fontSize="48"
            letterSpacing="2"
          >
            TETHERBOUND
          </text>
          <text
            x="113"
            y="89"
            fill="#f4d28b"
            stroke="#0f172a"
            strokeWidth="5"
            paintOrder="stroke fill"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            fontWeight="700"
            fontSize="14"
            letterSpacing="5"
          >
            CHAINED SKY-CITADEL ASCENT
          </text>
        </svg>

        <div className="pointer-events-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-base tracking-wide shadow-[0_8px_24px_rgba(12,18,28,0.45)] hover:bg-amber-300 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Play className="w-5 h-5 fill-slate-950" />
            START CLIMB
          </button>

          <button
            type="button"
            onClick={onOpenMultiplayer}
            className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-[#111827]/88 text-amber-50 border border-amber-200/35 font-semibold text-sm hover:bg-[#1e293b] transition-colors cursor-pointer"
          >
            <Users className="w-4 h-4 text-sky-300" />
            Play Online
          </button>

          <button
            type="button"
            onClick={() => onOpenSettings('getapp')}
            className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl bg-[#111827]/85 text-slate-100 border border-slate-400/30 font-semibold text-sm hover:bg-[#1e293b] transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 text-amber-300" />
            Settings
          </button>
        </div>
      </div>

      {/* Single flat, borderless control hint line in bottom safe margin */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-amber-50 [text-shadow:0_2px_4px_#0f172a,0_0_12px_rgba(15,23,42,0.92)]">
        <span>WASD Move · Shift Sprint · Space Jump · E Anchor · F Pull · Click Lock Cam · Esc Pause</span>
        <span className="tabular-nums text-amber-200">v{updateState.currentVersion}</span>
      </div>
    </div>
  );
};
