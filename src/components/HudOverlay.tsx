import React, { useRef, useState } from 'react';
import {
  Anchor,
  ArrowUp,
  Compass,
  Pause,
  Settings,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { GameSettings, HudSnapshot } from '../game/types';
import type { TouchInputState } from './GameCanvas';

interface HudOverlayProps {
  hud: HudSnapshot;
  settings: GameSettings;
  checkpointToast: string | null;
  touchInputRef: React.MutableRefObject<TouchInputState>;
  onToggleMute: () => void;
  onPause: () => void;
  onOpenSettings: () => void;
  onOpenMultiplayer: () => void;
  onOpenCoach: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  settings,
  checkpointToast,
  touchInputRef,
  onToggleMute,
  onPause,
  onOpenSettings,
  onOpenMultiplayer,
  onOpenCoach,
}) => {
  const progressPct = Math.max(0, Math.min(100, (hud.altitude / Math.max(1, hud.summitAltitude)) * 100));
  const isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || /android|iphone|ipad/i.test(navigator.userAgent));
  const showAndroidControls =
    settings.controlLayout === 'android' ||
    (settings.controlLayout === 'auto' && (isTouchDevice || settings.showTouchControls));

  // Virtual joystick state (updates ref directly for zero-lag simulation)
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });

  const handleStickMove = (clientX: number, clientY: number) => {
    const el = stickBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(dy, dx);
    const ox = Math.cos(ang) * clamped;
    const oy = Math.sin(ang) * clamped;
    setKnobOffset({ x: ox, y: oy });
    touchInputRef.current.moveX = ox / maxR;
    touchInputRef.current.moveY = -oy / maxR;
  };

  const resetStick = () => {
    setKnobOffset({ x: 0, y: 0 });
    touchInputRef.current.moveX = 0;
    touchInputRef.current.moveY = 0;
  };

  const tensionColor =
    hud.ropeTension > 0.78
      ? 'bg-rose-500'
      : hud.ropeTension > 0.45
        ? 'bg-amber-400'
        : 'bg-sky-400';

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Left Altitude/Zone Cluster & Right Utility Buttons */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Compact World-Matched Readout */}
        <div className="flex flex-col gap-2">
          <div className="inline-flex items-baseline gap-3 px-3.5 py-2 rounded-xl bg-[#0f172a]/82 border border-amber-300/25 shadow-lg">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/80">
                Altitude
              </div>
              <div
                data-testid="hud-altitude"
                className="text-2xl sm:text-3xl font-black tabular-nums leading-none text-amber-50"
              >
                {hud.altitude}
                <span className="text-sm font-bold text-amber-300/90 ml-0.5">/{hud.summitAltitude}m</span>
              </div>
            </div>
            <div className="h-7 w-px bg-amber-200/20" />
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-200/80">
                Score
              </div>
              <div data-testid="hud-score" className="text-xl sm:text-2xl font-extrabold tabular-nums leading-none text-sky-100">
                {hud.score}
              </div>
            </div>
            <div className="hidden sm:block h-7 w-px bg-amber-200/20" />
            <div className="hidden sm:block">
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-300">
                Time
              </div>
              <div className="text-lg font-bold tabular-nums leading-none text-slate-100">
                {formatClock(hud.elapsedSec)}
              </div>
            </div>
          </div>

          {/* Slim Zone + Progress Track */}
          <div className="w-56 sm:w-64 px-3 py-1.5 rounded-lg bg-[#0f172a]/76 border border-slate-300/15">
            <div className="flex items-center justify-between text-[11px] font-semibold text-amber-100 mb-1">
              <span className="truncate">{hud.zoneName}</span>
              <span className="tabular-nums text-sky-300">CP {hud.checkpoint}/5</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-700/90 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Top-Right Compact Square Utility Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {hud.roomCode && (
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 h-10 rounded-lg bg-[#0f172a]/82 border border-sky-300/30 text-xs font-bold text-sky-200 tabular-nums">
              <span>{hud.roomCode}</span>
              <span className="text-slate-400">·</span>
              <span>{hud.connectedPlayers}P</span>
              {hud.rttMs > 0 && <span className="text-emerald-300">{hud.rttMs}ms</span>}
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Multiplayer Lobby"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMultiplayer();
            }}
            className="w-10 h-10 rounded-lg bg-[#0f172a]/82 border border-amber-200/25 text-sky-200 hover:bg-[#1e293b] flex items-center justify-center cursor-pointer"
          >
            <Users className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Route Tactician"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCoach();
            }}
            className="w-10 h-10 rounded-lg bg-[#0f172a]/82 border border-amber-200/25 text-amber-200 hover:bg-[#1e293b] flex items-center justify-center cursor-pointer"
          >
            <Compass className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Settings and Get App"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            className="w-10 h-10 rounded-lg bg-[#0f172a]/82 border border-amber-200/25 text-slate-100 hover:bg-[#1e293b] flex items-center justify-center cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-10 h-10 rounded-lg bg-[#0f172a]/82 border border-amber-200/25 text-slate-100 hover:bg-[#1e293b] flex items-center justify-center cursor-pointer"
          >
            {settings.muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Game"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-10 h-10 rounded-lg bg-[#0f172a]/82 border border-amber-200/25 text-amber-100 hover:bg-[#1e293b] flex items-center justify-center cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Transient Checkpoint Toast */}
      {checkpointToast && (
        <div className="self-center px-5 py-2 rounded-xl bg-[#0f172a]/90 border border-cyan-300/45 text-cyan-100 font-bold text-sm tracking-wide shadow-xl">
          Checkpoint Reached — {checkpointToast}
        </div>
      )}

      {/* Bottom Row: Rope Tension Meter + Adaptive Android Touch Controls */}
      <div className="flex items-end justify-between gap-4">
        {/* Left: Virtual Joystick on Android/Touch, or Rope Tension Cluster on PC */}
        {showAndroidControls ? (
          <div
            ref={stickBaseRef}
            className="pointer-events-auto relative w-28 h-28 rounded-full bg-[#0f172a]/65 border-2 border-amber-200/35 touch-none flex items-center justify-center"
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              handleStickMove(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 0 && e.pointerType === 'mouse') return;
              e.stopPropagation();
              handleStickMove(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              resetStick();
            }}
            onPointerCancel={resetStick}
          >
            <div
              className="w-12 h-12 rounded-full bg-amber-400/90 border-2 border-slate-950 shadow-md"
              style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
            />
          </div>
        ) : (
          <div className="px-3.5 py-2 rounded-xl bg-[#0f172a]/78 border border-amber-200/20 min-w-[180px]">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-amber-100/80 mb-1">
              <span>Chain Tension</span>
              <span className="tabular-nums">{Math.round(hud.ropeTension * 100)}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden mb-1">
              <div
                className={`h-full transition-all duration-100 ${tensionColor}`}
                style={{ width: `${Math.round(hud.ropeTension * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300 tabular-nums">
              <span>{hud.partnerDistance.toFixed(1)}m link</span>
              <span>{hud.crystalsCollected}/{hud.totalCrystals} gems</span>
            </div>
          </div>
        )}

        {/* Right: Action Buttons on Android/Touch OR flat key hint on PC */}
        {showAndroidControls ? (
          <div className="pointer-events-auto flex items-end gap-2.5">
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-label="Pull Partner"
                className="w-13 h-13 rounded-full bg-sky-500/88 border-2 border-slate-950 text-slate-950 font-bold flex items-center justify-center shadow-lg active:scale-95"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  touchInputRef.current.pullJustPressed = true;
                }}
              >
                <Zap className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Anchor Brace"
                className={`w-13 h-13 rounded-full border-2 border-slate-950 font-bold flex items-center justify-center shadow-lg active:scale-95 ${
                  hud.selfAnchored ? 'bg-cyan-400 text-slate-950' : 'bg-[#0f172a]/85 text-amber-200 border-amber-300/45'
                }`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  touchInputRef.current.anchorHeld = true;
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  touchInputRef.current.anchorHeld = false;
                }}
                onPointerCancel={() => {
                  touchInputRef.current.anchorHeld = false;
                }}
              >
                <Anchor className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              aria-label="Jump"
              className="w-18 h-18 rounded-full bg-amber-400/92 border-2 border-slate-950 text-slate-950 font-black flex items-center justify-center shadow-xl active:scale-95"
              onPointerDown={(e) => {
                e.stopPropagation();
                touchInputRef.current.jumpJustPressed = true;
                touchInputRef.current.jumpHeld = true;
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                touchInputRef.current.jumpHeld = false;
              }}
              onPointerCancel={() => {
                touchInputRef.current.jumpHeld = false;
              }}
            >
              <ArrowUp className="w-8 h-8" />
            </button>
          </div>
        ) : (
          <div className="hidden md:flex items-center gap-2.5 text-xs font-bold text-amber-50 [text-shadow:0_2px_4px_#0f172a,0_0_10px_rgba(15,23,42,0.92)]">
            <span>WASD Move</span>
            <span>·</span>
            <span>Shift Sprint</span>
            <span>·</span>
            <span>Space Jump</span>
            <span>·</span>
            <span>E Anchor</span>
            <span>·</span>
            <span>F Pull</span>
            <span>·</span>
            <span>Click Lock Cam</span>
          </div>
        )}
      </div>
    </div>
  );
};
