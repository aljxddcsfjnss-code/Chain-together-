export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type ControlLayout = 'auto' | 'pc' | 'android';

export type GraphicsQuality = 'high' | 'balanced' | 'performance';

export type ObstacleKind =
  | 'sweeper'
  | 'pendulum'
  | 'ferry'
  | 'seesaw'
  | 'spinner_pad'
  | 'wind_jet';

export interface PlatformDef {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY?: number;
  rotX?: number;
  rotZ?: number;
  material: 'limestone' | 'basalt' | 'timber' | 'bronze' | 'marble' | 'bounce' | 'summit';
  zone: number;
  isCheckpoint?: number;
  bounceImpulse?: number;
  hasArch?: boolean;
  hasPillars?: boolean;
  hasTorches?: boolean;
}

export interface ObstacleDef {
  id: string;
  kind: ObstacleKind;
  x: number;
  y: number;
  z: number;
  zone: number;
  radius?: number;
  length?: number;
  thickness?: number;
  speed: number;
  phase?: number;
  axis?: 'x' | 'y' | 'z';
  amplitude?: number;
  width?: number;
  depth?: number;
  height?: number;
  windDir?: [number, number, number];
}

export interface CollectibleDef {
  id: string;
  x: number;
  y: number;
  z: number;
  points: number;
  zone: number;
}

export interface CheckpointDef {
  index: number;
  name: string;
  x: number;
  y: number;
  z: number;
  zone: number;
}

export interface RemotePlayerSnapshot {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  anchored: boolean;
  timestamp: number;
  isBot?: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  altitude: number;
  maxAltitude: number;
  summitAltitude: number;
  score: number;
  bestScore: number;
  elapsedSec: number;
  checkpoint: number;
  checkpointName: string;
  falls: number;
  ropeTension: number; // 0..1
  partnerDistance: number;
  partnerAnchored: boolean;
  selfAnchored: boolean;
  syncBonusActive: boolean;
  crystalsCollected: number;
  totalCrystals: number;
  speed: number;
  zone: number;
  zoneName: string;
  rttMs: number;
  connectedPlayers: number;
  roomCode: string | null;
}

export interface GameSettings {
  controlLayout: ControlLayout;
  graphicsQuality: GraphicsQuality;
  muted: boolean;
  sfxVolume: number;
  sensitivity: number;
  invertY: boolean;
  ropeLength: number;
  showTouchControls: boolean;
  autoCheckUpdates: boolean;
}

export interface ReleaseManifest {
  version: string;
  versionCode: number;
  channel: 'stable' | 'beta';
  releaseNotes: string;
  storagePathApk: string;
  storagePathExe: string;
  storagePathBundle: string;
  fileSizeBytes: number;
  mandatory: boolean;
  publishedAt: string;
  source: 'firebase-storage' | 'firestore' | 'server';
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error';
  currentVersion: string;
  latest: ReleaseManifest | null;
  progress: number; // 0..100
  downloadedBytes: number;
  totalBytes: number;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  dismissed: boolean;
}

export interface RoomMemberInfo {
  id: string;
  name: string;
  color: string;
  altitude: number;
  checkpoint: number;
  ready: boolean;
  isHost: boolean;
}

export interface LeaderboardRecord {
  id: string;
  uid: string;
  displayName: string;
  altitude: number;
  score: number;
  clearTimeSec: number;
  mode: 'solo' | 'coop';
  roomCode?: string;
}

export interface RunSummary {
  outcome: 'victory' | 'gameover';
  altitude: number;
  score: number;
  bestScore: number;
  clearTimeSec: number;
  falls: number;
  crystalsCollected: number;
  totalCrystals: number;
  checkpointReached: number;
}
