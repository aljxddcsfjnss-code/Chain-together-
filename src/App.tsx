import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GameCanvas, type TouchInputState } from './components/GameCanvas';
import { TitleScreen } from './components/TitleScreen';
import { HudOverlay } from './components/HudOverlay';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { UpdateModal } from './components/UpdateModal';
import { MultiplayerModal } from './components/MultiplayerModal';
import { CoachDrawer } from './components/CoachDrawer';
import { StatusModal } from './components/StatusModal';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import { MultiplayerClient, submitLeaderboardRun, syncUserProfileOnSignIn } from './lib/network';
import {
  checkForCloudUpdate,
  CURRENT_APP_VERSION,
  downloadUpdateWithProgress,
  triggerFileDownload,
} from './lib/updater';
import { soundEngine } from './game/audio';
import { LEVEL_COLLECTIBLES, ROPE_MAX_DEFAULT, SUMMIT_ALTITUDE } from './game/levelData';
import type {
  GamePhase,
  GameSettings,
  HudSnapshot,
  RoomMemberInfo,
  RunSummary,
  UpdateState,
} from './game/types';

const DEFAULT_SETTINGS: GameSettings = {
  controlLayout: 'auto',
  graphicsQuality: 'balanced',
  muted: false,
  sfxVolume: 0.72,
  sensitivity: 1.0,
  invertY: false,
  ropeLength: ROPE_MAX_DEFAULT,
  showTouchControls: false,
  autoCheckUpdates: true,
};

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  altitude: 0,
  maxAltitude: 0,
  summitAltitude: SUMMIT_ALTITUDE,
  score: 0,
  bestScore: 0,
  elapsedSec: 0,
  checkpoint: 0,
  checkpointName: 'Sunlit Base Camp',
  falls: 0,
  ropeTension: 0,
  partnerDistance: 2.8,
  partnerAnchored: false,
  selfAnchored: false,
  syncBonusActive: true,
  crystalsCollected: 0,
  totalCrystals: LEVEL_COLLECTIBLES.length,
  speed: 0,
  zone: 1,
  zoneName: 'Sunlit Base Camp',
  rttMs: 0,
  connectedPlayers: 1,
  roomCode: null,
};

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem('tetherbound_settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_SETTINGS;
}

function loadBestScore(): number {
  try {
    return Number(localStorage.getItem('tetherbound_best_score') || 0) || 0;
  } catch {
    return 0;
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

function GameShell() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [phase, setPhase] = useState<GamePhase>(autostart ? 'playing' : 'title');
  const [settings, setSettings] = useState<GameSettings>(loadSettings);
  const [bestScore, setBestScore] = useState<number>(loadBestScore);
  const [hud, setHud] = useState<HudSnapshot>({ ...INITIAL_HUD, bestScore: loadBestScore() });
  const [restartNonce, setRestartNonce] = useState(0);
  const [checkpointToast, setCheckpointToast] = useState<string | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);

  // Modals / Drawers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('controls');
  const [mpOpen, setMpOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);

  // Firebase Auth
  const [user, setUser] = useState<User | null>(null);

  // Multiplayer WebSocket state
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [members, setMembers] = useState<RoomMemberInfo[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [rttMs, setRttMs] = useState(0);
  const [mpError, setMpError] = useState<string | null>(null);
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const guestIdRef = useRef<string>(`guest_${Math.random().toString(36).slice(2, 10)}`);

  // Auto-Updater state (Firebase Storage + Firestore)
  const [updateState, setUpdateState] = useState<UpdateState>({
    status: 'idle',
    currentVersion: CURRENT_APP_VERSION,
    latest: null,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    errorMessage: null,
    lastCheckedAt: null,
    dismissed: false,
  });

  // PWA Install Prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  // Shared touch input ref (never causes re-render per frame)
  const touchInputRef = useRef<TouchInputState>({
    moveX: 0,
    moveY: 0,
    jumpHeld: false,
    jumpJustPressed: false,
    sprintHeld: false,
    anchorHeld: false,
    pullJustPressed: false,
    camDeltaYaw: 0,
  });

  // Sync game state to document.body.dataset.state for testability
  useEffect(() => {
    const mapped = phase === 'victory' ? 'gameover' : phase;
    document.body.dataset.state = mapped;
  }, [phase]);

  // Persist settings & audio engine sync
  useEffect(() => {
    soundEngine.setMuted(settings.muted);
    soundEngine.setVolume(settings.sfxVolume);
    try {
      localStorage.setItem('tetherbound_settings', JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  // Register Service Worker & PWA install prompt
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    const onBip = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBip);
    return () => window.removeEventListener('beforeinstallprompt', onBip);
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        void syncUserProfileOnSignIn().catch(() => {});
      }
      if (mpClientRef.current) {
        const id = nextUser?.uid || guestIdRef.current;
        const name = nextUser?.displayName || 'Guest Climber';
        mpClientRef.current.setIdentity(id, name, '#e5a93c');
      }
    });
    return unsub;
  }, []);

  // Initialize WebSocket Multiplayer Client once
  useEffect(() => {
    const client = new MultiplayerClient(guestIdRef.current, {
      onRoomJoined: (code, roster) => {
        setRoomCode(code);
        setMembers(roster);
        setMpError(null);
      },
      onMembersUpdate: (roster) => setMembers(roster),
      onRemoteState: () => {},
      onRtt: (ms) => setRttMs(ms),
      onStatus: (ok) => setWsConnected(ok),
      onError: (msg) => setMpError(msg),
    });
    mpClientRef.current = client;
    return () => {
      client.disconnect();
      mpClientRef.current = null;
    };
  }, []);

  // Automatic startup update check via Firebase Firestore + Storage
  const runUpdateCheck = useCallback(async (channel: 'stable' | 'beta' = 'stable') => {
    setUpdateState((prev) => ({ ...prev, status: 'checking', errorMessage: null }));
    try {
      const result = await checkForCloudUpdate(channel);
      setUpdateState((prev) => ({
        ...prev,
        status: result.updateAvailable ? 'available' : 'up-to-date',
        latest: result.latest,
        lastCheckedAt: Date.now(),
        dismissed: !result.updateAvailable,
      }));
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Update check failed.',
        lastCheckedAt: Date.now(),
      }));
    }
  }, []);

  useEffect(() => {
    if (settings.autoCheckUpdates) {
      void runUpdateCheck('stable');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDownloadUpdate = useCallback(async () => {
    const rel = updateState.latest;
    if (!rel) return;
    setUpdateState((prev) => ({ ...prev, status: 'downloading', progress: 0, errorMessage: null }));
    try {
      const { blob, filename } = await downloadUpdateWithProgress(rel, (pct, loaded, total) => {
        setUpdateState((prev) => ({
          ...prev,
          status: 'downloading',
          progress: pct,
          downloadedBytes: loaded,
          totalBytes: total,
        }));
      });
      setUpdateState((prev) => ({ ...prev, status: 'ready', progress: 100 }));
      triggerFileDownload(blob, filename);
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'Download interrupted.',
      }));
    }
  }, [updateState.latest]);

  // Actions
  const handleStart = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    (document.activeElement as HTMLElement | null)?.blur?.();
    setPhase('playing');
  }, []);

  const handleRestart = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setSummary(null);
    setRestartNonce((n) => n + 1);
    setPhase('playing');
  }, []);

  const handleFinishRun = useCallback((run: RunSummary) => {
    setSummary(run);
    setPhase(run.outcome);
    if (run.bestScore > bestScore) {
      setBestScore(run.bestScore);
      try {
        localStorage.setItem('tetherbound_best_score', String(run.bestScore));
      } catch {
        // ignore
      }
    }
  }, [bestScore]);

  const handleCheckpointToast = useCallback((name: string) => {
    setCheckpointToast(name);
    window.setTimeout(() => setCheckpointToast((cur) => (cur === name ? null : cur)), 2800);
  }, []);

  // Global keyboard shortcuts (Enter/Space to start on title, Esc/P to pause, M mute, R restart)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (phase === 'title' && !settingsOpen && !mpOpen && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStart();
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (mpOpen) {
          setMpOpen(false);
          return;
        }
        if (coachOpen) {
          setCoachOpen(false);
          return;
        }
        if (phase === 'playing') setPhase('paused');
        else if (phase === 'paused') setPhase('playing');
      } else if (e.code === 'KeyM') {
        setSettings((prev) => ({ ...prev, muted: !prev.muted }));
      } else if (e.code === 'KeyR' && phase === 'playing') {
        handleRestart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, settingsOpen, mpOpen, coachOpen, handleStart, handleRestart]);

  const handleJoinRoom = (code: string) => {
    setMpError(null);
    const id = user?.uid || guestIdRef.current;
    const name = user?.displayName || 'Guest Climber';
    mpClientRef.current?.setIdentity(id, name, '#e5a93c');
    mpClientRef.current?.connect(code);
  };

  const handleLeaveRoom = () => {
    mpClientRef.current?.disconnect();
    setRoomCode(null);
    setMembers([]);
    setWsConnected(false);
    setRttMs(0);
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      setMpError(null);
    } catch (err) {
      setMpError(err instanceof Error ? err.message : 'Google Sign-In cancelled.');
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#2b5d99]">
      {/* Isolated Full-Viewport React Three Fiber Canvas */}
      <GameCanvas
        phase={phase}
        settings={settings}
        restartNonce={restartNonce}
        mpClient={mpClientRef.current}
        roomCode={roomCode}
        connectedPlayers={Math.max(1, members.length)}
        rttMs={rttMs}
        bestScore={bestScore}
        touchInputRef={touchInputRef}
        onHudUpdate={setHud}
        onFinishRun={handleFinishRun}
        onCheckpointToast={handleCheckpointToast}
      />

      {/* Title Screen */}
      {phase === 'title' && (
        <TitleScreen
          onStart={handleStart}
          onOpenMultiplayer={() => setMpOpen(true)}
          onOpenSettings={(tab = 'controls') => {
            setSettingsTab(tab);
            setSettingsOpen(true);
          }}
          updateState={updateState}
          playerName={user?.displayName || null}
        />
      )}

      {/* Active Gameplay HUD */}
      {phase === 'playing' && (
        <HudOverlay
          hud={hud}
          settings={settings}
          checkpointToast={checkpointToast}
          touchInputRef={touchInputRef}
          onToggleMute={() => setSettings((prev) => ({ ...prev, muted: !prev.muted }))}
          onPause={() => setPhase('paused')}
          onOpenSettings={() => {
            setSettingsTab('controls');
            setSettingsOpen(true);
          }}
          onOpenMultiplayer={() => setMpOpen(true)}
          onOpenCoach={() => setCoachOpen((o) => !o)}
        />
      )}

      {/* Pause / Victory / Game Over Modal */}
      <StatusModal
        phase={phase}
        summary={summary}
        signedIn={Boolean(user)}
        onResume={() => setPhase('playing')}
        onRestart={handleRestart}
        onTitle={() => {
          setSummary(null);
          setPhase('title');
        }}
        onOpenSettings={() => {
          setSettingsTab('controls');
          setSettingsOpen(true);
        }}
        onSaveLeaderboard={(s) => submitLeaderboardRun(s, roomCode ? 'coop' : 'solo', roomCode)}
      />

      {/* Settings & Get App Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        updateState={updateState}
        canInstallPwa={Boolean(installPrompt)}
        onClose={() => setSettingsOpen(false)}
        onChangeSettings={setSettings}
        onCheckUpdates={(ch) => void runUpdateCheck(ch || 'stable')}
        onStartDownloadUpdate={() => void handleDownloadUpdate()}
        onInstallPwa={() => void handleInstallPwa()}
      />

      {/* Multiplayer Lobby & Leaderboard Modal */}
      <MultiplayerModal
        open={mpOpen}
        user={user}
        roomCode={roomCode}
        members={members}
        wsConnected={wsConnected}
        rttMs={rttMs}
        errorMsg={mpError}
        onClose={() => setMpOpen(false)}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void signOutUser()}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onStartMatch={() => {
          setMpOpen(false);
          setPhase('playing');
        }}
      />

      {/* AI Route Tactician Drawer */}
      <CoachDrawer open={coachOpen} hud={hud} onClose={() => setCoachOpen(false)} />

      {/* Auto-Update Popup */}
      <UpdateModal
        updateState={updateState}
        onDownload={() => void handleDownloadUpdate()}
        onDismiss={() => setUpdateState((prev) => ({ ...prev, dismissed: true }))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GameShell />
    </ErrorBoundary>
  );
}
