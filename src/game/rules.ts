import { LEVEL_CHECKPOINTS, SUMMIT_ALTITUDE, ZONE_NAMES } from './levelData';
import type { RemotePlayerSnapshot } from './types';

export interface ScoreInput {
  altitude: number;
  crystalsPoints: number;
  checkpointIndex: number;
  falls: number;
  elapsedSec: number;
  completed: boolean;
}

export function calculateScore(input: ScoreInput): number {
  const heightScore = Math.max(0, Math.round(input.altitude * 15));
  const checkpointBonus = Math.max(0, input.checkpointIndex) * 250;
  const fallPenalty = Math.max(0, input.falls) * 120;
  const speedBonus = input.completed
    ? Math.max(0, Math.round((300 - Math.min(300, input.elapsedSec)) * 8))
    : 0;
  return Math.max(0, heightScore + checkpointBonus + input.crystalsPoints + speedBonus - fallPenalty);
}

/**
 * Normalizes rope stretch ratio into 0..1 tension for visual color/audio cues.
 */
export function computeRopeTension(distance: number, maxLength: number): number {
  if (maxLength <= 0.001) return 0;
  const slackStart = maxLength * 0.55;
  if (distance <= slackStart) return 0;
  const raw = (distance - slackStart) / (maxLength - slackStart);
  return Math.max(0, Math.min(1, raw));
}

export function isVictoryAltitude(y: number, x: number, z: number): boolean {
  const summitX = 0;
  const summitZ = -18.5;
  const dx = x - summitX;
  const dz = z - summitZ;
  const horizontalDist = Math.hypot(dx, dz);
  return y >= SUMMIT_ALTITUDE + 0.5 && horizontalDist <= 8.5;
}

export function getZoneForAltitude(altitude: number): { zone: number; name: string } {
  if (altitude < 16) return { zone: 1, name: ZONE_NAMES[1] };
  if (altitude < 34) return { zone: 2, name: ZONE_NAMES[2] };
  if (altitude < 51.5) return { zone: 3, name: ZONE_NAMES[3] };
  if (altitude < 69.5) return { zone: 4, name: ZONE_NAMES[4] };
  if (altitude < 89) return { zone: 5, name: ZONE_NAMES[5] };
  return { zone: 6, name: ZONE_NAMES[6] };
}

export function findCheckpointUpdate(
  currentIndex: number,
  x: number,
  y: number,
  z: number,
): number {
  let next = currentIndex;
  for (const cp of LEVEL_CHECKPOINTS) {
    if (cp.index <= currentIndex) continue;
    const horiz = Math.hypot(x - cp.x, z - cp.z);
    if (horiz <= 5.8 && Math.abs(y - cp.y) <= 3.8) {
      next = Math.max(next, cp.index);
    }
  }
  return next;
}

/**
 * Lag compensation interpolation between timestamped remote snapshots.
 * Uses velocity-assisted linear extrapolation for up to 120ms if packets lag,
 * and smooth linear interpolation inside the jitter buffer window.
 */
export function interpolateRemotePlayer(
  buffer: RemotePlayerSnapshot[],
  renderTimeMs: number,
): RemotePlayerSnapshot | null {
  if (buffer.length === 0) return null;
  if (buffer.length === 1) {
    const s = buffer[0];
    const dt = Math.min(0.12, Math.max(0, (renderTimeMs - s.timestamp) / 1000));
    return {
      ...s,
      x: s.x + s.vx * dt,
      y: s.y + s.vy * dt,
      z: s.z + s.vz * dt,
    };
  }

  // Find bracketing pair
  for (let i = 0; i < buffer.length - 1; i++) {
    const a = buffer[i];
    const b = buffer[i + 1];
    if (renderTimeMs >= a.timestamp && renderTimeMs <= b.timestamp) {
      const span = Math.max(1, b.timestamp - a.timestamp);
      const t = Math.max(0, Math.min(1, (renderTimeMs - a.timestamp) / span));
      return {
        ...b,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        vx: a.vx + (b.vx - a.vx) * t,
        vy: a.vy + (b.vy - a.vy) * t,
        vz: a.vz + (b.vz - a.vz) * t,
        yaw: lerpAngle(a.yaw, b.yaw, t),
      };
    }
  }

  // Past newest snapshot: extrapolate gently (capped at 120ms)
  const latest = buffer[buffer.length - 1];
  if (renderTimeMs > latest.timestamp) {
    const dt = Math.min(0.12, (renderTimeMs - latest.timestamp) / 1000);
    return {
      ...latest,
      x: latest.x + latest.vx * dt,
      y: latest.y + latest.vy * dt,
      z: latest.z + latest.vz * dt,
    };
  }

  return buffer[0];
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Compares dotted semantic versions (e.g. "1.2.0" vs "1.1.9").
 * Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const cleanA = a.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const cleanB = b.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(cleanA.length, cleanB.length, 3);
  for (let i = 0; i < len; i++) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Generates a readable 6-character uppercase room code avoiding ambiguous glyphs.
 */
export function generateRoomCode(seedRandom = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(seedRandom() * chars.length) % chars.length];
  }
  return out;
}

/**
 * Pure jump input buffer + coyote time check.
 */
export function canTriggerJump(coyoteTimer: number, jumpBufferTimer: number): boolean {
  return coyoteTimer > 0 && jumpBufferTimer > 0;
}

export function clampDelta(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt < 0) return 0;
  return Math.min(rawDt, 0.05);
}
