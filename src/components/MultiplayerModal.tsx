import React, { useEffect, useState } from 'react';
import { LogIn, LogOut, Trophy, Users, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { generateRoomCode } from '../game/rules';
import type { LeaderboardRecord, RoomMemberInfo } from '../game/types';
import { createFirestoreRoom, fetchLeaderboard } from '../lib/network';

interface MultiplayerModalProps {
  open: boolean;
  user: User | null;
  roomCode: string | null;
  members: RoomMemberInfo[];
  wsConnected: boolean;
  rttMs: number;
  errorMsg: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onStartMatch: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  user,
  roomCode,
  members,
  wsConnected,
  rttMs,
  errorMsg,
  onClose,
  onSignIn,
  onSignOut,
  onJoinRoom,
  onLeaveRoom,
  onStartMatch,
}) => {
  const [tab, setTab] = useState<'lobby' | 'leaderboard'>('lobby');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRecord[]>([]);
  const [lbLoading, setLbLoading] = useState(false);

  useEffect(() => {
    if (!open || tab !== 'leaderboard') return;
    setLbLoading(true);
    fetchLeaderboard()
      .then((rows) => setLeaderboard(rows))
      .catch(() => setLeaderboard([]))
      .finally(() => setLbLoading(false));
  }, [open, tab]);

  if (!open) return null;

  const handleCreate = async () => {
    setCreating(true);
    try {
      const code = user ? await createFirestoreRoom(true) : generateRoomCode();
      onJoinRoom(code);
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCodeInput.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (cleaned.length < 4) return;
    onJoinRoom(cleaned);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Multiplayer Lobby and Leaderboard"
    >
      <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-[#101828] border border-sky-300/30 shadow-2xl text-slate-100 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700/80">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-sky-300" />
            <h2 className="text-lg font-black text-amber-50">Co-Op Lobby</h2>
          </div>
          <button
            type="button"
            aria-label="Close Lobby"
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-2 px-5 pt-3 border-b border-slate-800">
          <button
            type="button"
            onClick={() => setTab('lobby')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 cursor-pointer ${
              tab === 'lobby' ? 'border-sky-400 text-sky-200' : 'border-transparent text-slate-400'
            }`}
          >
            Room Matchmaking
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 cursor-pointer ${
              tab === 'leaderboard' ? 'border-amber-400 text-amber-200' : 'border-transparent text-slate-400'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Leaderboard
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'lobby' ? (
            <>
              {/* Firebase Google Auth Card */}
              <div className="rounded-xl bg-slate-900 border border-slate-700/80 p-3.5 flex items-center justify-between gap-3">
                {user ? (
                  <>
                    <div>
                      <div className="text-sm font-bold text-amber-50">{user.displayName || 'Climber'}</div>
                      <div className="text-[11px] text-emerald-300">Signed in with Google · Cloud Sync Active</div>
                    </div>
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-sm font-bold text-amber-50">Sign in to save records</div>
                      <div className="text-[11px] text-slate-400">Or play quick co-op rooms as a guest</div>
                    </div>
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 cursor-pointer shrink-0"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Google Sign-In
                    </button>
                  </>
                )}
              </div>

              {errorMsg && (
                <div className="rounded-lg bg-rose-950/70 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              {!roomCode ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => void handleCreate()}
                    className="w-full py-3 rounded-xl bg-sky-400 text-slate-950 font-extrabold text-sm hover:bg-sky-300 disabled:opacity-50 cursor-pointer"
                  >
                    {creating ? 'Creating Room…' : 'Create Chained Room (2–4 Players)'}
                  </button>

                  <form onSubmit={handleJoinSubmit} className="flex gap-2">
                    <input
                      type="text"
                      aria-label="Room Code"
                      placeholder="Enter Room Code (e.g. A7K9M2)"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      maxLength={8}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm font-bold tracking-widest uppercase placeholder:normal-case placeholder:tracking-normal placeholder:font-normal focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-xl bg-slate-800 border border-slate-600 font-bold text-sm hover:bg-slate-700 cursor-pointer"
                    >
                      Join
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-900 border border-sky-400/40 p-4 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-sky-300">
                        Active Room Code
                      </div>
                      <div className="text-3xl font-black tracking-[0.2em] text-amber-50 tabular-nums">
                        {roomCode}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className={wsConnected ? 'text-emerald-300 font-bold' : 'text-amber-300'}>
                        {wsConnected ? 'Live Synced' : 'Reconnecting…'}
                      </div>
                      {rttMs > 0 && <div className="text-slate-400 tabular-nums">{rttMs} ms ping</div>}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {members.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: m.color }} />
                          <span className="font-bold text-slate-100">{m.name}</span>
                          {m.isHost && <span className="text-[10px] font-bold text-amber-300 uppercase">Host</span>}
                        </div>
                        <span className="tabular-nums text-slate-400">{m.altitude}m</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onStartMatch}
                      className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-sm hover:bg-amber-300 cursor-pointer"
                    >
                      Climb Together
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-200 font-semibold text-sm hover:bg-slate-700 cursor-pointer"
                    >
                      Leave
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-2">
              {lbLoading ? (
                <div className="text-xs text-slate-400 py-8 text-center">Loading global leaderboard…</div>
              ) : leaderboard.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">
                  No runs recorded yet. Reach the summit and submit your climb!
                </div>
              ) : (
                leaderboard.map((row, idx) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-5 font-black tabular-nums text-amber-300">#{idx + 1}</span>
                      <div>
                        <div className="font-bold text-slate-100">{row.displayName}</div>
                        <div className="text-[10px] text-slate-400 uppercase">{row.mode}</div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-extrabold text-amber-100">{row.score} pts</div>
                      <div className="text-[10px] text-sky-300">{row.altitude}m · {row.clearTimeSec}s</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
