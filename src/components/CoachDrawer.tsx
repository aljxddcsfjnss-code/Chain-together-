import React, { useState } from 'react';
import { Compass, Send, X } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface CoachDrawerProps {
  open: boolean;
  hud: HudSnapshot;
  onClose: () => void;
}

export const CoachDrawer: React.FC<CoachDrawerProps> = ({ open, hud, onClose }) => {
  const [question, setQuestion] = useState('How should we chain-jump across the next obstacle?');
  const [loading, setLoading] = useState(false);
  const [advice, setAdvice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const askCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          altitude: hud.altitude,
          zoneName: hud.zoneName,
          ropeTension: hud.ropeTension,
          falls: hud.falls,
          question,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reach route tactician.');
        return;
      }
      setAdvice(data.advice);
    } catch {
      setError('Network error while asking route tactician.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed right-4 top-16 z-40 w-[min(360px,92vw)] rounded-2xl bg-[#101828] border border-amber-300/35 shadow-2xl p-4 text-slate-100 space-y-3"
      role="dialog"
      aria-label="Route Tactician"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-amber-300" />
          <h3 className="text-sm font-black text-amber-50">Route Tactician</h3>
        </div>
        <button
          type="button"
          aria-label="Close Route Tactician"
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="text-[11px] text-slate-400">
        {hud.zoneName} · {hud.altitude}m / {hud.summitAltitude}m · {hud.falls} falls
      </div>

      <form onSubmit={askCoach} className="space-y-2">
        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="w-full rounded-xl bg-slate-900 border border-slate-700 p-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
          placeholder="Ask about timing, anchors, or upcoming hazards…"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          {loading ? 'Analyzing climb…' : 'Get Co-Op Strategy'}
        </button>
      </form>

      {error && (
        <div className="rounded-lg bg-rose-950/70 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}
      {advice && (
        <div className="rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs text-amber-50 whitespace-pre-line leading-relaxed">
          {advice}
        </div>
      )}
    </div>
  );
};
