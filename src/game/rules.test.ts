import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateScore,
  canTriggerJump,
  clampDelta,
  compareSemver,
  computeRopeTension,
  findCheckpointUpdate,
  generateRoomCode,
  getZoneForAltitude,
  interpolateRemotePlayer,
  isVictoryAltitude,
} from './rules';
import { LEVEL_PLATFORMS, SUMMIT_ALTITUDE } from './levelData';

test('calculateScore rewards altitude, checkpoints, crystals, and completion speed', () => {
  const midRun = calculateScore({
    altitude: 40,
    crystalsPoints: 300,
    checkpointIndex: 2,
    falls: 1,
    elapsedSec: 95,
    completed: false,
  });
  // 40*15 + 2*250 + 300 - 120 = 1280
  assert.equal(midRun, 1280);

  const summitRun = calculateScore({
    altitude: SUMMIT_ALTITUDE,
    crystalsPoints: 1000,
    checkpointIndex: 5,
    falls: 0,
    elapsedSec: 120,
    completed: true,
  });
  assert.ok(summitRun > midRun + 2000);
});

test('computeRopeTension stays slack below 55% and saturates at max length', () => {
  assert.equal(computeRopeTension(2, 10), 0);
  assert.equal(computeRopeTension(5.5, 10), 0);
  assert.ok(Math.abs(computeRopeTension(7.75, 10) - 0.5) < 0.001);
  assert.equal(computeRopeTension(12, 10), 1);
});

test('interpolateRemotePlayer interpolates inside buffer and caps extrapolation', () => {
  const buffer = [
    { id: 'p2', name: 'Ally', color: '#38bdf8', x: 0, y: 2, z: 0, vx: 4, vy: 0, vz: 0, yaw: 0, grounded: true, anchored: false, timestamp: 1000 },
    { id: 'p2', name: 'Ally', color: '#38bdf8', x: 4, y: 2, z: 0, vx: 4, vy: 0, vz: 0, yaw: Math.PI / 2, grounded: true, anchored: false, timestamp: 2000 },
  ];
  const mid = interpolateRemotePlayer(buffer, 1500);
  assert.ok(mid);
  assert.ok(Math.abs(mid.x - 2) < 0.001);
  assert.ok(Math.abs(mid.yaw - Math.PI / 4) < 0.001);

  const extrap = interpolateRemotePlayer(buffer, 2500); // capped at +120ms => +0.48
  assert.ok(extrap);
  assert.ok(Math.abs(extrap.x - 4.48) < 0.01);
});

test('compareSemver accurately detects newer cloud releases', () => {
  assert.equal(compareSemver('1.3.0', '1.2.9'), 1);
  assert.equal(compareSemver('v1.2.0', '1.2.0'), 0);
  assert.equal(compareSemver('1.1.8', '1.2.0'), -1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
});

test('checkpoint, zone, and victory detection work cleanly', () => {
  assert.equal(findCheckpointUpdate(0, -3.0, 19.2, -9.0), 1);
  assert.equal(findCheckpointUpdate(1, 0, 2.3, 0), 1);
  assert.equal(getZoneForAltitude(5).zone, 1);
  assert.equal(getZoneForAltitude(40).zone, 3);
  assert.equal(getZoneForAltitude(98).zone, 6);
  assert.equal(isVictoryAltitude(SUMMIT_ALTITUDE + 1.5, 0, -18.5), true);
  assert.equal(isVictoryAltitude(SUMMIT_ALTITUDE + 1.5, 20, -18.5), false);
});

test('level course has valid summit platform and jump helpers clamp safely', () => {
  const summit = LEVEL_PLATFORMS.find((p) => p.material === 'summit');
  assert.ok(summit);
  assert.equal(summit.y, SUMMIT_ALTITUDE);
  assert.equal(canTriggerJump(0.08, 0.1), true);
  assert.equal(canTriggerJump(0, 0.1), false);
  assert.equal(clampDelta(5), 0.05);
  assert.equal(clampDelta(NaN), 0);
  const code = generateRoomCode(() => 0.25);
  assert.equal(code.length, 6);
  assert.match(code, /^[A-Z0-9]{6}$/);
});
