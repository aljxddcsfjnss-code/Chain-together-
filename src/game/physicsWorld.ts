import * as CANNON from 'cannon-es';
import {
  LEVEL_CHECKPOINTS,
  LEVEL_COLLECTIBLES,
  LEVEL_OBSTACLES,
  LEVEL_PLATFORMS,
  ROPE_MAX_DEFAULT,
} from './levelData';
import {
  canTriggerJump,
  computeRopeTension,
  findCheckpointUpdate,
  isVictoryAltitude,
} from './rules';
import type { ObstacleDef, PlatformDef, RemotePlayerSnapshot } from './types';

export interface ObstacleTransform {
  id: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  bobX?: number;
  bobY?: number;
  bobZ?: number;
}

export interface PhysicsStepOutput {
  playerPos: { x: number; y: number; z: number };
  playerVel: { x: number; y: number; z: number };
  playerYaw: number;
  grounded: boolean;
  speed: number;
  partnerPos: { x: number; y: number; z: number };
  partnerVel: { x: number; y: number; z: number };
  partnerYaw: number;
  partnerGrounded: boolean;
  partnerAnchored: boolean;
  chainNodes: Array<{ x: number; y: number; z: number }>;
  obstacles: ObstacleTransform[];
  ropeTension: number;
  partnerDistance: number;
  checkpoint: number;
  justCheckpoint: boolean;
  justJumped: boolean;
  justLanded: number;
  justBounced: boolean;
  justHit: boolean;
  justFell: boolean;
  mantling: boolean;
  collectedCrystalIds: string[];
  reachedSummit: boolean;
}

export interface MoveInput {
  forward: number;
  right: number;
  jumpJustPressed: boolean;
  jumpHeld: boolean;
  sprintHeld?: boolean;
  anchorHeld: boolean;
  pullJustPressed: boolean;
  cameraYaw: number;
}

const CHAIN_SEGMENTS = 7;

/**
 * Computes exact surface top Y accounting for ramp pitch (rotX) and roll (rotZ)
 * so walking up inclined ramps and bridges feels butter-smooth.
 */
function getPlatformSurfaceY(p: PlatformDef, x: number, z: number): number | null {
  const dx = x - p.x;
  const dz = z - p.z;
  const rx = p.rotX ?? 0;
  const rz = p.rotZ ?? 0;
  const hw = (p.w / 2) * Math.max(0.7, Math.cos(rz)) + 0.45;
  const hd = (p.d / 2) * Math.max(0.7, Math.cos(rx)) + 0.45;
  if (Math.abs(dx) > hw || Math.abs(dz) > hd) return null;

  // Height offset from platform tilt around center
  const tiltY = -dz * Math.sin(rx) + dx * Math.sin(rz);
  return p.y + (p.h / 2) + tiltY;
}

export class TetherPhysicsWorld {
  public readonly world: CANNON.World;
  public readonly playerBody: CANNON.Body;
  public readonly partnerBody: CANNON.Body;
  public readonly chainBodies: CANNON.Body[] = [];
  private chainPrevPos: Array<{ x: number; y: number; z: number }> = [];
  private readonly obstacleBodies = new Map<string, { def: ObstacleDef; body: CANNON.Body }>();
  private readonly collectedSet = new Set<string>();
  private readonly bounceCooldown = new Map<string, number>();

  private playerYaw = 0;
  private partnerYaw = 0;
  private simTime = 0;
  private checkpoint = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private mantleTimer = 0;
  private wasGrounded = true;
  private lastVy = 0;
  private hitCooldown = 0;
  private pullCooldown = 0;
  private ropeMaxLen = ROPE_MAX_DEFAULT;
  private useRemotePartner = false;
  private remotePartnerTarget: RemotePlayerSnapshot | null = null;
  private playerGroundMat: CANNON.Material;
  private envMat: CANNON.Material;

  private readonly _tmpDir = new CANNON.Vec3();
  private readonly _tmpQuat = new CANNON.Quaternion();
  private readonly _tmpAxis = new CANNON.Vec3(0, 1, 0);

  constructor(ropeLength = ROPE_MAX_DEFAULT) {
    this.ropeMaxLen = ropeLength;
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -25.0, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = false;

    this.envMat = new CANNON.Material('env');
    this.playerGroundMat = new CANNON.Material('player');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.playerGroundMat, this.envMat, {
        friction: 0.0,
        restitution: 0.0,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 3,
      }),
    );

    // Static platform & sloped ramp colliders
    for (const p of LEVEL_PLATFORMS) {
      const body = new CANNON.Body({
        mass: 0,
        material: this.envMat,
        position: new CANNON.Vec3(p.x, p.y, p.z),
        shape: new CANNON.Box(new CANNON.Vec3(p.w / 2, p.h / 2, p.d / 2)),
      });
      if (p.rotX || p.rotY || p.rotZ) {
        body.quaternion.setFromEuler(p.rotX ?? 0, p.rotY ?? 0, p.rotZ ?? 0);
      }
      this.world.addBody(body);
    }

    // Dynamic/kinematic obstacle bodies
    for (const obs of LEVEL_OBSTACLES) {
      if (obs.kind === 'sweeper') {
        const len = obs.length ?? 6;
        const thick = obs.thickness ?? 0.55;
        const body = new CANNON.Body({
          type: CANNON.Body.KINEMATIC,
          material: this.envMat,
          position: new CANNON.Vec3(obs.x, obs.y, obs.z),
          shape: new CANNON.Box(new CANNON.Vec3(len / 2, thick / 2, thick / 2)),
        });
        this.world.addBody(body);
        this.obstacleBodies.set(obs.id, { def: obs, body });
      } else if (obs.kind === 'ferry') {
        const body = new CANNON.Body({
          type: CANNON.Body.KINEMATIC,
          material: this.envMat,
          position: new CANNON.Vec3(obs.x, obs.y, obs.z),
          shape: new CANNON.Box(new CANNON.Vec3((obs.width ?? 5) / 2, (obs.height ?? 1) / 2, (obs.depth ?? 5) / 2)),
        });
        this.world.addBody(body);
        this.obstacleBodies.set(obs.id, { def: obs, body });
      } else if (obs.kind === 'pendulum') {
        const body = new CANNON.Body({
          type: CANNON.Body.KINEMATIC,
          material: this.envMat,
          position: new CANNON.Vec3(obs.x, obs.y - (obs.length ?? 5), obs.z),
          shape: new CANNON.Sphere(obs.radius ?? 0.85),
        });
        this.world.addBody(body);
        this.obstacleBodies.set(obs.id, { def: obs, body });
      }
    }

    // Rounded human capsule-approximated box body (feet bottom at y - 0.86)
    this.playerBody = new CANNON.Body({
      mass: 2.2,
      material: this.playerGroundMat,
      fixedRotation: true,
      linearDamping: 0.12,
      position: new CANNON.Vec3(-1.4, 2.2, 2.2),
      shape: new CANNON.Sphere(0.46),
    });
    this.playerBody.addShape(new CANNON.Sphere(0.4), new CANNON.Vec3(0, -0.46, 0));
    this.world.addBody(this.playerBody);

    this.partnerBody = new CANNON.Body({
      mass: 2.0,
      material: this.playerGroundMat,
      fixedRotation: true,
      linearDamping: 0.16,
      position: new CANNON.Vec3(1.4, 2.2, 2.2),
      shape: new CANNON.Sphere(0.46),
    });
    this.partnerBody.addShape(new CANNON.Sphere(0.4), new CANNON.Vec3(0, -0.46, 0));
    this.world.addBody(this.partnerBody);

    this.rebuildChainConstraints(this.ropeMaxLen);
  }

  public rebuildChainConstraints(ropeLength: number): void {
    this.ropeMaxLen = Math.max(4.5, Math.min(12.0, ropeLength));
    for (const b of this.chainBodies) {
      this.world.removeBody(b);
    }
    this.chainBodies.length = 0;
    this.chainPrevPos = [];

    const pA = this.playerBody.position;
    const pB = this.partnerBody.position;
    const total = CHAIN_SEGMENTS;
    for (let i = 1; i <= total; i++) {
      const t = i / (total + 1);
      const sag = Math.sin(t * Math.PI) * 0.55;
      const x = pA.x + (pB.x - pA.x) * t;
      const y = pA.y + (pB.y - pA.y) * t - sag;
      const z = pA.z + (pB.z - pA.z) * t;
      const node = new CANNON.Body({
        mass: 0,
        collisionFilterGroup: 0,
        collisionFilterMask: 0,
        position: new CANNON.Vec3(x, y, z),
      });
      this.world.addBody(node);
      this.chainBodies.push(node);
      this.chainPrevPos.push({ x, y, z });
    }
  }

  private solveSlackVerletRope(dt: number, tension: number): void {
    if (this.chainBodies.length === 0) return;
    const pA = {
      x: this.playerBody.position.x,
      y: this.playerBody.position.y + 0.04,
      z: this.playerBody.position.z,
    };
    const pB = {
      x: this.partnerBody.position.x,
      y: this.partnerBody.position.y + 0.04,
      z: this.partnerBody.position.z,
    };

    const count = this.chainBodies.length;
    const directDist = Math.hypot(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z);
    // Drapes naturally between both harnesses without billowing backward as a huge loose tail
    const targetRopeLen = Math.min(this.ropeMaxLen * 1.02, Math.max(directDist * 1.08 + 0.35, 2.2));
    const segMaxLen = Math.max(0.28, targetRopeLen / (count + 1));
    const floorY = Math.min(pA.y, pB.y) - 0.52;
    const damping = 0.72;
    const gravStep = -14.0 * dt * dt * (1 - tension * 0.65);

    // 1. Verlet integration with gravity & balanced damping
    for (let i = 0; i < count; i++) {
      const curr = this.chainBodies[i].position;
      const prev = this.chainPrevPos[i];
      const frac = (i + 1) / (count + 1);
      // Gentle pull toward ideal midpoint keeps links tracking climbers during fast sprints
      const idealX = pA.x + (pB.x - pA.x) * frac;
      const idealY = pA.y + (pB.y - pA.y) * frac - Math.sin(frac * Math.PI) * 0.42 * (1 - tension);
      const idealZ = pA.z + (pB.z - pA.z) * frac;
      const vx = (curr.x - prev.x) * damping;
      const vy = (curr.y - prev.y) * damping;
      const vz = (curr.z - prev.z) * damping;
      prev.x = curr.x;
      prev.y = curr.y;
      prev.z = curr.z;
      curr.x += vx + (idealX - curr.x) * 0.16;
      curr.y += vy + gravStep + (idealY - curr.y) * 0.12;
      curr.z += vz + (idealZ - curr.z) * 0.16;
      if (curr.y < floorY) curr.y = floorY;
    }

    // 2. Iterative PBD slack distance constraints (NEVER pushes apart when slack!)
    for (let iter = 0; iter < 8; iter++) {
      for (let i = 0; i <= count; i++) {
        const aFixed = i === 0;
        const bFixed = i === count;
        const a = aFixed ? pA : this.chainBodies[i - 1].position;
        const b = bFixed ? pB : this.chainBodies[i].position;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= segMaxLen || dist < 0.0001) continue;
        const diff = (dist - segMaxLen) / dist;
        if (aFixed) {
          b.x -= dx * diff;
          b.y -= dy * diff;
          b.z -= dz * diff;
        } else if (bFixed) {
          a.x += dx * diff;
          a.y += dy * diff;
          a.z += dz * diff;
        } else {
          a.x += dx * diff * 0.5;
          a.y += dy * diff * 0.5;
          a.z += dz * diff * 0.5;
          b.x -= dx * diff * 0.5;
          b.y -= dy * diff * 0.5;
          b.z -= dz * diff * 0.5;
        }
      }
      // Keep rope nodes resting softly above floor level
      for (let i = 0; i < count; i++) {
        const c = this.chainBodies[i].position;
        if (c.y < floorY) c.y = floorY;
      }
    }
  }

  public setRopeLength(len: number): void {
    if (Math.abs(len - this.ropeMaxLen) > 0.15) {
      this.rebuildChainConstraints(len);
    }
  }

  public setRemotePartner(target: RemotePlayerSnapshot | null): void {
    this.useRemotePartner = Boolean(target);
    this.remotePartnerTarget = target;
  }

  public resetToStart(): void {
    this.checkpoint = 0;
    this.collectedSet.clear();
    this.bounceCooldown.clear();
    this.hitCooldown = 0;
    this.pullCooldown = 0;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.mantleTimer = 0;
    this.simTime = 0;
    this.respawnAtCheckpoint(0);
  }

  public respawnAtCheckpoint(index = this.checkpoint): void {
    const cp = LEVEL_CHECKPOINTS[index] ?? LEVEL_CHECKPOINTS[0];
    this.playerBody.position.set(cp.x - 1.35, cp.y + 1.0, cp.z + 1.8);
    this.playerBody.velocity.set(0, 0, 0);
    this.playerBody.force.set(0, 0, 0);

    this.partnerBody.position.set(cp.x + 1.35, cp.y + 1.0, cp.z + 1.8);
    this.partnerBody.velocity.set(0, 0, 0);
    this.partnerBody.force.set(0, 0, 0);

    this.rebuildChainConstraints(this.ropeMaxLen);
    this.playerYaw = 0;
    this.partnerYaw = 0;
  }

  private checkGrounded(body: CANNON.Body): {
    grounded: boolean;
    surfaceY: number | null;
    bounceId: string | null;
    bounceImpulse: number;
    carryVx: number;
    carryVz: number;
  } {
    const feetY = body.position.y - 0.86;
    const x = body.position.x;
    const z = body.position.z;

    let bestTop: number | null = null;
    let bestBounceId: string | null = null;
    let bestBounceImp = 0;
    let carryVx = 0;
    let carryVz = 0;

    for (const p of LEVEL_PLATFORMS) {
      const topY = getPlatformSurfaceY(p, x, z);
      if (topY === null) continue;
      if (feetY >= topY - 0.5 && feetY <= topY + 0.3 && body.velocity.y <= 3.5) {
        if (bestTop === null || topY > bestTop) {
          bestTop = topY;
          bestBounceId = p.material === 'bounce' ? p.id : null;
          bestBounceImp = p.bounceImpulse ?? 16.5;
        }
      }
    }

    // Moving ferry deck with smooth velocity carry
    const ferry = this.obstacleBodies.get('obs_z2_ferry');
    if (ferry) {
      const fp = ferry.body.position;
      const topY = fp.y + (ferry.def.height ?? 1) / 2;
      if (
        Math.abs(x - fp.x) <= (ferry.def.width ?? 5.6) / 2 + 0.45 &&
        Math.abs(z - fp.z) <= (ferry.def.depth ?? 5.4) / 2 + 0.45 &&
        feetY >= topY - 0.5 &&
        feetY <= topY + 0.32 &&
        body.velocity.y <= 3.0
      ) {
        bestTop = topY;
        bestBounceId = null;
        bestBounceImp = 0;
        carryVx = ferry.body.velocity.x;
        carryVz = ferry.body.velocity.z;
      }
    }

    return {
      grounded: bestTop !== null,
      surfaceY: bestTop,
      bounceId: bestBounceId,
      bounceImpulse: bestBounceImp,
      carryVx,
      carryVz,
    };
  }

  /**
   * Auto ledge-mantle / step-up assist: detects if a moving climber's feet are
   * just below the top lip of an adjacent platform so they smoothly vault up.
   */
  private tryLedgeMantle(body: CANNON.Body, moveX: number, moveZ: number): boolean {
    if (Math.hypot(moveX, moveZ) < 0.2) return false;
    const probeX = body.position.x + moveX * 0.78;
    const probeZ = body.position.z + moveZ * 0.78;
    const feetY = body.position.y - 0.86;

    for (const p of LEVEL_PLATFORMS) {
      const topY = getPlatformSurfaceY(p, probeX, probeZ);
      if (topY === null) continue;
      const rise = topY - feetY;
      if (rise > 0.25 && rise <= 1.25 && body.velocity.y > -6) {
        body.position.y = topY + 0.92;
        body.velocity.y = Math.max(body.velocity.y, 4.2);
        return true;
      }
    }
    return false;
  }

  public step(dt: number, input: MoveInput): PhysicsStepOutput {
    const safeDt = Math.min(dt, 0.05);
    this.simTime += safeDt;
    this.hitCooldown = Math.max(0, this.hitCooldown - safeDt);
    this.pullCooldown = Math.max(0, this.pullCooldown - safeDt);
    this.mantleTimer = Math.max(0, this.mantleTimer - safeDt);
    this.bounceCooldown.forEach((v, k) => {
      const nv = v - safeDt;
      if (nv <= 0) this.bounceCooldown.delete(k);
      else this.bounceCooldown.set(k, nv);
    });

    // Advance kinematic obstacles deterministically
    const obsTransforms: ObstacleTransform[] = [];
    for (const [id, entry] of this.obstacleBodies) {
      const { def, body } = entry;
      const phase = def.phase ?? 0;
      if (def.kind === 'sweeper') {
        const angle = this.simTime * def.speed + phase;
        this._tmpAxis.set(0, 1, 0);
        this._tmpQuat.setFromAxisAngle(this._tmpAxis, angle);
        body.quaternion.copy(this._tmpQuat);
        body.position.set(def.x, def.y, def.z);
        obsTransforms.push({
          id,
          x: def.x, y: def.y, z: def.z,
          qx: this._tmpQuat.x, qy: this._tmpQuat.y, qz: this._tmpQuat.z, qw: this._tmpQuat.w,
        });
      } else if (def.kind === 'ferry') {
        const offset = Math.sin(this.simTime * def.speed + phase) * (def.amplitude ?? 4);
        const fx = def.x + (def.axis === 'x' ? offset : 0);
        const fz = def.z + (def.axis === 'z' ? offset : 0);
        const prevX = body.position.x;
        const prevZ = body.position.z;
        body.position.set(fx, def.y, fz);
        body.velocity.set((fx - prevX) / Math.max(0.001, safeDt), 0, (fz - prevZ) / Math.max(0.001, safeDt));
        obsTransforms.push({ id, x: fx, y: def.y, z: fz, qx: 0, qy: 0, qz: 0, qw: 1 });
      } else if (def.kind === 'pendulum') {
        const len = def.length ?? 5;
        const swing = Math.sin(this.simTime * def.speed + phase) * 0.92;
        const bx = def.x + Math.sin(swing) * len;
        const by = def.y - Math.cos(swing) * len;
        const bz = def.z;
        body.position.set(bx, by, bz);
        obsTransforms.push({
          id,
          x: def.x, y: def.y, z: def.z,
          qx: 0, qy: 0, qz: swing, qw: Math.cos(swing / 2),
          bobX: bx, bobY: by, bobZ: bz,
        });
      }
    }

    // Wind jets
    for (const obs of LEVEL_OBSTACLES) {
      if (obs.kind !== 'wind_jet') continue;
      const dist = Math.hypot(
        this.playerBody.position.x - obs.x,
        this.playerBody.position.y - obs.y,
        this.playerBody.position.z - obs.z,
      );
      if (dist < (obs.radius ?? 4.5)) {
        const [wx, wy, wz] = obs.windDir ?? [0, 0, -1];
        this.playerBody.velocity.x += wx * 7.2 * safeDt;
        this.playerBody.velocity.y += wy * 7.2 * safeDt;
        this.playerBody.velocity.z += wz * 7.2 * safeDt;
      }
    }

    const gInfo = this.checkGrounded(this.playerBody);
    const partnerG = this.checkGrounded(this.partnerBody);

    let justBounced = false;
    if (gInfo.bounceId && !this.bounceCooldown.has(gInfo.bounceId)) {
      this.playerBody.velocity.y = gInfo.bounceImpulse;
      this.bounceCooldown.set(gInfo.bounceId, 0.35);
      justBounced = true;
    }
    if (partnerG.bounceId && !this.bounceCooldown.has(`p_${partnerG.bounceId}`)) {
      this.partnerBody.velocity.y = partnerG.bounceImpulse;
      this.bounceCooldown.set(`p_${partnerG.bounceId}`, 0.35);
    }

    // Coyote time & jump buffering
    if (gInfo.grounded) this.coyoteTimer = 0.13;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - safeDt);

    if (input.jumpJustPressed) this.jumpBufferTimer = 0.15;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - safeDt);

    // Camera-relative movement direction
    const cosY = Math.cos(input.cameraYaw);
    const sinY = Math.sin(input.cameraYaw);
    const moveX = input.right * cosY - input.forward * sinY;
    const moveZ = -input.right * sinY - input.forward * cosY;
    const mag = Math.hypot(moveX, moveZ);
    const normX = mag > 0.01 ? moveX / mag : 0;
    const normZ = mag > 0.01 ? moveZ / mag : 0;

    // Responsive human run / sprint speeds + tight stop deceleration
    const maxSpeed = input.anchorHeld ? 1.8 : input.sprintHeld ? 13.2 : 9.4;
    const accel = gInfo.grounded ? (mag > 0.01 ? 82 : 96) : 48;
    const targetVx = normX * maxSpeed * Math.min(1, mag) + gInfo.carryVx;
    const targetVz = normZ * maxSpeed * Math.min(1, mag) + gInfo.carryVz;

    if (input.anchorHeld && gInfo.grounded) {
      this.playerBody.mass = 15;
      this.playerBody.updateMassProperties();
    } else if (this.playerBody.mass !== 2.2) {
      this.playerBody.mass = 2.2;
      this.playerBody.updateMassProperties();
    }

    const blend = 1 - Math.exp((-accel * safeDt) / 4.2);
    this.playerBody.velocity.x += (targetVx - this.playerBody.velocity.x) * blend;
    this.playerBody.velocity.z += (targetVz - this.playerBody.velocity.z) * blend;

    // Smooth human character facing turn
    if (mag > 0.06) {
      const targetYaw = Math.atan2(-normX, -normZ);
      let dYaw = ((targetYaw - this.playerYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.playerYaw += dYaw * (1 - Math.exp(-18 * safeDt));
    }

    // Automatic ledge mantle when brushing the upper lip of a platform
    if (!input.anchorHeld && this.mantleTimer <= 0 && this.tryLedgeMantle(this.playerBody, normX, normZ)) {
      this.mantleTimer = 0.22;
    }

    // Jump (responsive coyote + buffer + variable height)
    let justJumped = false;
    if (canTriggerJump(this.coyoteTimer, this.jumpBufferTimer)) {
      this.playerBody.velocity.y = 12.2;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      justJumped = true;
    } else if (!input.jumpHeld && this.playerBody.velocity.y > 4.8 && !justBounced) {
      this.playerBody.velocity.y *= Math.pow(0.42, safeDt * 13);
    }

    // Co-op Pull Yank (`F`)
    if (input.pullJustPressed && this.pullCooldown <= 0) {
      this.pullCooldown = 0.55;
      const dx = this.playerBody.position.x - this.partnerBody.position.x;
      const dy = this.playerBody.position.y - this.partnerBody.position.y + 1.5;
      const dz = this.playerBody.position.z - this.partnerBody.position.z;
      const d = Math.max(0.5, Math.hypot(dx, dy, dz));
      this.partnerBody.velocity.x += (dx / d) * 12.5;
      this.partnerBody.velocity.y += (dy / d) * 10.5 + 3.4;
      this.partnerBody.velocity.z += (dz / d) * 12.5;
    }

    // Update companion / remote partner
    let partnerAnchored = false;
    if (this.useRemotePartner && this.remotePartnerTarget) {
      const rt = this.remotePartnerTarget;
      const s = 1 - Math.exp(-18 * safeDt);
      this.partnerBody.position.x += (rt.x - this.partnerBody.position.x) * s;
      this.partnerBody.position.y += (rt.y - this.partnerBody.position.y) * s;
      this.partnerBody.position.z += (rt.z - this.partnerBody.position.z) * s;
      this.partnerBody.velocity.set(rt.vx, rt.vy, rt.vz);
      this.partnerYaw = rt.yaw;
      partnerAnchored = rt.anchored;
    } else {
      const dx = this.playerBody.position.x - this.partnerBody.position.x;
      const dy = this.playerBody.position.y - this.partnerBody.position.y;
      const dz = this.playerBody.position.z - this.partnerBody.position.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 2.3) {
        const followSpd = Math.min(9.5, (horiz - 1.5) * 2.8);
        this.partnerBody.velocity.x += ((dx / horiz) * followSpd + partnerG.carryVx - this.partnerBody.velocity.x) * (1 - Math.exp(-9 * safeDt));
        this.partnerBody.velocity.z += ((dz / horiz) * followSpd + partnerG.carryVz - this.partnerBody.velocity.z) * (1 - Math.exp(-9 * safeDt));
        this.partnerYaw = Math.atan2(-dx, -dz);
        if (partnerG.grounded && (dy > 0.7 || horiz > this.ropeMaxLen * 0.74)) {
          this.partnerBody.velocity.y = 11.4;
        }
        this.tryLedgeMantle(this.partnerBody, dx / horiz, dz / horiz);
      } else {
        this.partnerBody.velocity.x += (partnerG.carryVx - this.partnerBody.velocity.x) * (1 - Math.exp(-12 * safeDt));
        this.partnerBody.velocity.z += (partnerG.carryVz - this.partnerBody.velocity.z) * (1 - Math.exp(-12 * safeDt));
      }
      if (dy < -2.4 && partnerG.grounded) {
        partnerAnchored = true;
      }
    }

    // Physical slack-rope constraint between players (only pulls when taut!)
    this._tmpDir.set(
      this.partnerBody.position.x - this.playerBody.position.x,
      this.partnerBody.position.y - this.playerBody.position.y,
      this.partnerBody.position.z - this.playerBody.position.z,
    );
    const partnerDist = this._tmpDir.length();
    if (partnerDist > this.ropeMaxLen) {
      const stretch = partnerDist - this.ropeMaxLen;
      const nx = this._tmpDir.x / partnerDist;
      const ny = this._tmpDir.y / partnerDist;
      const nz = this._tmpDir.z / partnerDist;
      const pWeight = input.anchorHeld ? 0.1 : 0.45;
      const pull = stretch * 26.0;
      this.playerBody.velocity.x += nx * pull * pWeight * safeDt;
      this.playerBody.velocity.y += ny * pull * pWeight * safeDt;
      this.playerBody.velocity.z += nz * pull * pWeight * safeDt;
      // Soft position clamp prevents over-stretching during steep falls
      const hardCorr = Math.min(stretch, 0.35);
      this.playerBody.position.x += nx * hardCorr * pWeight;
      this.playerBody.position.y += ny * hardCorr * pWeight;
      this.playerBody.position.z += nz * hardCorr * pWeight;
      if (!this.useRemotePartner && !partnerAnchored) {
        const bWeight = 1 - pWeight;
        this.partnerBody.velocity.x -= nx * pull * bWeight * safeDt;
        this.partnerBody.velocity.y -= ny * pull * bWeight * safeDt;
        this.partnerBody.velocity.z -= nz * pull * bWeight * safeDt;
        this.partnerBody.position.x -= nx * hardCorr * bWeight;
        this.partnerBody.position.y -= ny * hardCorr * bWeight;
        this.partnerBody.position.z -= nz * hardCorr * bWeight;
      }
    }

    this.world.step(1 / 60, safeDt, 3);
    this.solveSlackVerletRope(safeDt, computeRopeTension(partnerDist, this.ropeMaxLen));

    // Gentle obstacle hit knockback
    let justHit = false;
    if (this.hitCooldown <= 0) {
      for (const [, entry] of this.obstacleBodies) {
        if (entry.def.kind === 'ferry') continue;
        const bp = entry.body.position;
        const d = Math.hypot(
          this.playerBody.position.x - bp.x,
          this.playerBody.position.y - bp.y,
          this.playerBody.position.z - bp.z,
        );
        if (entry.def.kind === 'pendulum' && d < (entry.def.radius ?? 0.85) + 0.62) {
          this.hitCooldown = 0.65;
          justHit = true;
          const kx = this.playerBody.position.x - bp.x;
          const kz = this.playerBody.position.z - bp.z;
          const kd = Math.max(0.1, Math.hypot(kx, kz));
          this.playerBody.velocity.x = (kx / kd) * 11.0;
          this.playerBody.velocity.y = 7.0;
          this.playerBody.velocity.z = (kz / kd) * 11.0;
          break;
        } else if (
          entry.def.kind === 'sweeper' &&
          Math.abs(this.playerBody.position.y - bp.y) < 0.9 &&
          d < (entry.def.length ?? 6) * 0.45
        ) {
          const q = entry.body.quaternion;
          const sinY2 = 2 * (q.w * q.y + q.x * q.z);
          const cosY2 = 1 - 2 * (q.y * q.y + q.z * q.z);
          const yaw = Math.atan2(sinY2, cosY2);
          const dx = this.playerBody.position.x - bp.x;
          const dz = this.playerBody.position.z - bp.z;
          const localAlong = dx * Math.cos(yaw) - dz * Math.sin(yaw);
          const localPerp = dx * Math.sin(yaw) + dz * Math.cos(yaw);
          if (Math.abs(localAlong) < (entry.def.length ?? 6) / 2 + 0.2 && Math.abs(localPerp) < 0.72) {
            this.hitCooldown = 0.6;
            justHit = true;
            const sign = localPerp >= 0 ? 1 : -1;
            this.playerBody.velocity.x += Math.sin(yaw) * sign * 10.0;
            this.playerBody.velocity.y = 6.0;
            this.playerBody.velocity.z += Math.cos(yaw) * sign * 10.0;
            break;
          }
        }
      }
    }

    const justLanded = !this.wasGrounded && gInfo.grounded ? Math.min(1, Math.abs(this.lastVy) / 14) : 0;
    this.wasGrounded = gInfo.grounded;
    this.lastVy = this.playerBody.velocity.y;

    // Collectibles
    const collectedCrystalIds: string[] = [];
    for (const c of LEVEL_COLLECTIBLES) {
      if (this.collectedSet.has(c.id)) continue;
      const dist = Math.hypot(
        this.playerBody.position.x - c.x,
        this.playerBody.position.y - c.y,
        this.playerBody.position.z - c.z,
      );
      if (dist < 1.65) {
        this.collectedSet.add(c.id);
        collectedCrystalIds.push(c.id);
      }
    }

    const nextCp = findCheckpointUpdate(
      this.checkpoint,
      this.playerBody.position.x,
      this.playerBody.position.y,
      this.playerBody.position.z,
    );
    const justCheckpoint = nextCp > this.checkpoint;
    this.checkpoint = nextCp;

    const cpRef = LEVEL_CHECKPOINTS[this.checkpoint] ?? LEVEL_CHECKPOINTS[0];
    let justFell = false;
    if (this.playerBody.position.y < cpRef.y - 16) {
      this.respawnAtCheckpoint(this.checkpoint);
      justFell = true;
    }

    const reachedSummit = isVictoryAltitude(
      this.playerBody.position.y,
      this.playerBody.position.x,
      this.playerBody.position.z,
    );

    const speed = Math.hypot(this.playerBody.velocity.x, this.playerBody.velocity.z);
    const tension = computeRopeTension(partnerDist, this.ropeMaxLen);

    return {
      playerPos: {
        x: this.playerBody.position.x,
        y: this.playerBody.position.y - 0.86,
        z: this.playerBody.position.z,
      },
      playerVel: {
        x: this.playerBody.velocity.x,
        y: this.playerBody.velocity.y,
        z: this.playerBody.velocity.z,
      },
      playerYaw: this.playerYaw,
      grounded: gInfo.grounded,
      speed,
      partnerPos: {
        x: this.partnerBody.position.x,
        y: this.partnerBody.position.y - 0.86,
        z: this.partnerBody.position.z,
      },
      partnerVel: {
        x: this.partnerBody.velocity.x,
        y: this.partnerBody.velocity.y,
        z: this.partnerBody.velocity.z,
      },
      partnerYaw: this.partnerYaw,
      partnerGrounded: partnerG.grounded,
      partnerAnchored,
      chainNodes: this.chainBodies.map((b) => ({
        x: b.position.x,
        y: b.position.y,
        z: b.position.z,
      })),
      obstacles: obsTransforms,
      ropeTension: tension,
      partnerDistance: partnerDist,
      checkpoint: this.checkpoint,
      justCheckpoint,
      justJumped,
      justLanded,
      justBounced,
      justHit,
      justFell,
      mantling: this.mantleTimer > 0,
      collectedCrystalIds,
      reachedSummit,
    };
  }

  public getCollectedSet(): ReadonlySet<string> {
    return this.collectedSet;
  }
}
