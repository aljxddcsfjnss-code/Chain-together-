import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  LEVEL_CHECKPOINTS,
  LEVEL_COLLECTIBLES,
  LEVEL_OBSTACLES,
  LEVEL_PLATFORMS,
  SUMMIT_ALTITUDE,
} from '../game/levelData';
import { buildPlayerRig, updateRigAnimation, type PlayerRigRefs } from '../game/characterRig';
import { createProceduralTextures } from '../game/textures';
import { TetherPhysicsWorld } from '../game/physicsWorld';
import { soundEngine } from '../game/audio';
import { calculateScore, clampDelta, getZoneForAltitude } from '../game/rules';
import type { GamePhase, GameSettings, HudSnapshot, RunSummary } from '../game/types';
import type { MultiplayerClient } from '../lib/network';

export interface TouchInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (positive = forward)
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  sprintHeld: boolean;
  anchorHeld: boolean;
  pullJustPressed: boolean;
  camDeltaYaw: number;
}

interface GameCanvasProps {
  phase: GamePhase;
  settings: GameSettings;
  restartNonce: number;
  mpClient: MultiplayerClient | null;
  roomCode: string | null;
  connectedPlayers: number;
  rttMs: number;
  bestScore: number;
  touchInputRef: React.MutableRefObject<TouchInputState>;
  onHudUpdate: (hud: HudSnapshot) => void;
  onFinishRun: (summary: RunSummary) => void;
  onCheckpointToast: (name: string) => void;
  onPointerLockChange?: (locked: boolean) => void;
}

// Detect software WebGL once via GPU renderer string
const isSoftwareGl: boolean = (() => {
  if (typeof document === 'undefined') return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
})();

interface ParticleSlot {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  scale: number;
}

const PARTICLE_COUNT = 84;
const CHAIN_LINK_COUNT = 22;
const MOTE_COUNT = 64;

// Pre-allocated scratch math (zero GC in loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _quatHalfTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const _mat4 = new THREE.Matrix4();
const _scale = new THREE.Vector3();

// Altitude-reactive colors
const _skyLowTop = new THREE.Color('#1f508c');
const _skyLowHor = new THREE.Color('#f7cea0');
const _skyMidTop = new THREE.Color('#16407a');
const _skyMidHor = new THREE.Color('#bcd7f0');
const _skyHighTop = new THREE.Color('#272b66');
const _skyHighHor = new THREE.Color('#f7be86');
const _fogCol = new THREE.Color();

interface SceneInnerProps extends GameCanvasProps {
  keysRef: React.MutableRefObject<Set<string>>;
  justPressedRef: React.MutableRefObject<Set<string>>;
  cameraYawRef: React.MutableRefObject<number>;
  cameraPitchRef: React.MutableRefObject<number>;
  cameraDistRef: React.MutableRefObject<number>;
  mouseLockedRef: React.MutableRefObject<boolean>;
}

function SkyDome({ altitudeRef }: { altitudeRef: React.MutableRefObject<number> }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color('#1f508c') },
          uHorizon: { value: new THREE.Color('#f7cea0') },
          uBottom: { value: new THREE.Color('#8ea0bc') },
          uSunDir: { value: new THREE.Vector3(0.42, 0.34, -0.84).normalize() },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec3 vWorldDir;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          uniform vec3 uBottom;
          uniform vec3 uSunDir;
          uniform float uTime;
          varying vec3 vWorldDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
          }
          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          void main() {
            vec3 d = normalize(vWorldDir);
            float h = d.y;
            vec3 col = h >= 0.0
              ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.52))
              : mix(uHorizon, uBottom, clamp(-h * 2.1, 0.0, 1.0));

            // Soft procedural wispy cirrus clouds overhead
            if (h > 0.02) {
              vec2 uv = d.xz / (h + 0.28) * 1.4 + vec2(uTime * 0.008, -uTime * 0.004);
              float n = noise(uv) * 0.55 + noise(uv * 2.3 + 4.1) * 0.30 + noise(uv * 5.0 - 2.2) * 0.15;
              float band = smoothstep(0.52, 0.82, n) * smoothstep(0.02, 0.22, h) * smoothstep(0.95, 0.35, h);
              vec3 cloudCol = mix(vec3(1.0, 0.94, 0.86), vec3(1.0, 0.84, 0.62), max(dot(d, uSunDir), 0.0));
              col = mix(col, cloudCol, band * 0.42);
            }

            // Warm sunlit glow halo & crisp solar disk
            float sunDot = max(dot(d, uSunDir), 0.0);
            col += vec3(1.0, 0.86, 0.60) * pow(sunDot, 14.0) * 0.45;
            col += vec3(1.0, 0.93, 0.78) * pow(sunDot, 85.0) * 0.55;
            col += vec3(1.0, 0.98, 0.90) * smoothstep(0.997, 0.9992, sunDot) * 1.35;

            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [],
  );

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame(({ scene }, dt) => {
    mat.uniforms.uTime.value += Math.min(dt, 0.05);
    const t = Math.max(0, Math.min(1, altitudeRef.current / SUMMIT_ALTITUDE));
    if (t < 0.5) {
      const k = t * 2;
      mat.uniforms.uTop.value.copy(_skyLowTop).lerp(_skyMidTop, k);
      mat.uniforms.uHorizon.value.copy(_skyLowHor).lerp(_skyMidHor, k);
    } else {
      const k = (t - 0.5) * 2;
      mat.uniforms.uTop.value.copy(_skyMidTop).lerp(_skyHighTop, k);
      mat.uniforms.uHorizon.value.copy(_skyMidHor).lerp(_skyHighHor, k);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      _fogCol.copy(mat.uniforms.uHorizon.value).lerp(mat.uniforms.uTop.value, 0.14);
      scene.fog.color.copy(_fogCol);
    }
  });

  return (
    <mesh material={mat} frustumCulled={false}>
      <sphereGeometry args={[340, 28, 18]} />
    </mesh>
  );
}

// Pre-built sculpted distant floating sky-islands (replaces plain upside-down grey cones)
const SCULPTED_ISLANDS = Array.from({ length: 14 }, (_, i) => {
  let s = 9001 + i * 7919;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const angle = (i / 14) * Math.PI * 2 + 0.25 + (rand() - 0.5) * 0.2;
  const radius = 38 + rand() * 36;
  return {
    x: Math.cos(angle) * radius,
    y: -2 + rand() * 94,
    z: Math.sin(angle) * radius - 16,
    scale: 1.6 + rand() * 2.2,
    rotY: rand() * Math.PI * 2,
    hasPillar: rand() > 0.35,
  };
});

// Multi-puff cumulus cloud clusters
const CLOUD_CLUSTERS = Array.from({ length: 24 }, (_, i) => {
  let s = 2213 + i * 4421;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const angle = (i / 24) * Math.PI * 2 + (rand() - 0.5) * 0.25;
  const radius = 48 + rand() * 95;
  return {
    x: Math.cos(angle) * radius,
    y: -22 + rand() * 124,
    z: Math.sin(angle) * radius - 18,
    s: 1.0 + rand() * 1.4,
    rotY: rand() * Math.PI * 2,
  };
});

function SkyCitadelWorld({
  phase,
  settings,
  restartNonce,
  mpClient,
  roomCode,
  connectedPlayers,
  rttMs,
  bestScore,
  touchInputRef,
  onHudUpdate,
  onFinishRun,
  onCheckpointToast,
  keysRef,
  justPressedRef,
  cameraYawRef,
  cameraPitchRef,
  cameraDistRef,
  mouseLockedRef,
}: SceneInnerProps) {
  const { scene, camera, gl, invalidate } = useThree();

  // Stable refs for callbacks/props so simulation never restarts on HUD changes
  const phaseRef = useRef(phase);
  const settingsRef = useRef(settings);
  const mpClientRef = useRef(mpClient);
  const roomCodeRef = useRef(roomCode);
  const connPlayersRef = useRef(connectedPlayers);
  const rttRef = useRef(rttMs);
  const bestScoreRef = useRef(bestScore);
  const onHudRef = useRef(onHudUpdate);
  const onFinishRef = useRef(onFinishRun);
  const onCpToastRef = useRef(onCheckpointToast);
  const altitudeRef = useRef(0);

  phaseRef.current = phase;
  settingsRef.current = settings;
  mpClientRef.current = mpClient;
  roomCodeRef.current = roomCode;
  connPlayersRef.current = connectedPlayers;
  rttRef.current = rttMs;
  bestScoreRef.current = bestScore;
  onHudRef.current = onHudUpdate;
  onFinishRef.current = onFinishRun;
  onCpToastRef.current = onCheckpointToast;

  // Procedural PBR texture library
  const textures = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    return createProceduralTextures(maxAniso);
  }, [gl]);

  // Studio environment reflections (RoomEnvironment via PMREMGenerator)
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.fog = new THREE.FogExp2('#e4cbb0', 0.0044);
    pmrem.dispose();
    return () => {
      scene.environment = null;
      envTex.dispose();
      textures.dispose();
    };
  }, [gl, scene, textures]);

  // Physics world singleton
  const physicsRef = useRef<TetherPhysicsWorld | null>(null);
  if (!physicsRef.current) {
    physicsRef.current = new TetherPhysicsWorld(settings.ropeLength);
  }

  // Materials sharing procedural textures
  const mats = useMemo(() => {
    return {
      limestone: new THREE.MeshStandardMaterial({
        color: 0xfbf4ea,
        map: textures.limestoneMap,
        bumpMap: textures.limestoneBump,
        bumpScale: 0.09,
        roughness: 0.84,
        metalness: 0.05,
      }),
      basalt: new THREE.MeshStandardMaterial({
        color: 0xd0d6de,
        map: textures.basaltMap,
        bumpMap: textures.basaltBump,
        bumpScale: 0.12,
        roughness: 0.74,
        metalness: 0.18,
      }),
      timber: new THREE.MeshStandardMaterial({
        color: 0xffeede,
        map: textures.timberMap,
        bumpMap: textures.timberBump,
        bumpScale: 0.07,
        roughness: 0.7,
        metalness: 0.04,
      }),
      bronze: new THREE.MeshStandardMaterial({
        color: 0xffefc9,
        map: textures.bronzeMap,
        bumpMap: textures.bronzeBump,
        bumpScale: 0.06,
        roughness: 0.24,
        metalness: 0.88,
      }),
      marble: new THREE.MeshStandardMaterial({
        color: 0xfefcf7,
        map: textures.marbleMap,
        roughness: 0.28,
        metalness: 0.16,
      }),
      bounce: new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.36,
      }),
      summit: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.marbleMap,
        emissive: 0xe6a930,
        emissiveIntensity: 0.24,
        roughness: 0.22,
        metalness: 0.52,
      }),
      hazard: new THREE.MeshStandardMaterial({
        color: 0xc24136,
        emissive: 0x991b1b,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.68,
      }),
      underside: new THREE.MeshStandardMaterial({
        color: 0x5c5349,
        roughness: 0.94,
        metalness: 0.04,
      }),
      moss: new THREE.MeshStandardMaterial({
        color: 0x5a7f4a,
        roughness: 0.88,
        metalness: 0.02,
      }),
      chain: new THREE.MeshStandardMaterial({
        color: 0xe8bc6b,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.22,
        metalness: 0.92,
      }),
      crystal: new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.05,
        roughness: 0.1,
        metalness: 0.78,
      }),
      cloud: new THREE.MeshStandardMaterial({
        color: 0xfff8ee,
        emissive: 0x3b2d22,
        emissiveIntensity: 0.08,
        roughness: 0.96,
        metalness: 0.0,
      }),
      flameOuter: new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.85,
      }),
      flameCore: new THREE.MeshBasicMaterial({
        color: 0xfef08a,
      }),
      guideGlow: new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.58,
      }),
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  // Articulated 3D Human Climber Rigs
  const playerRigRef = useRef<PlayerRigRefs | null>(null);
  const partnerRigRef = useRef<PlayerRigRefs | null>(null);
  const rigContainerRef = useRef<THREE.Group>(null);

  useEffect(() => {
    const group = rigContainerRef.current;
    if (!group) return;
    const pRig = buildPlayerRig({
      jacketHex: '#e07a16',
      pantsHex: '#253244',
      skinHex: '#e6b48c',
      hairHex: '#241710',
      bandanaHex: '#fbbf24',
      shadowMap: textures.shadowDiscMap,
    });
    const bRig = buildPlayerRig({
      jacketHex: '#0284c7',
      pantsHex: '#22333f',
      skinHex: '#d49a73',
      hairHex: '#4f311c',
      bandanaHex: '#38bdf8',
      shadowMap: textures.shadowDiscMap,
    });
    playerRigRef.current = pRig;
    partnerRigRef.current = bRig;
    group.add(pRig.root, bRig.root);
    return () => {
      group.remove(pRig.root, bRig.root);
    };
  }, [textures.shadowDiscMap]);

  // Dynamic mesh refs
  const obstacleGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const crystalMeshRefs = useRef<Record<string, THREE.Mesh | null>>({});
  const cpRingRefs = useRef<Record<number, THREE.Mesh | null>>({});
  const flameRefs = useRef<Array<THREE.Mesh | null>>([]);
  const gearRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Chain link InstancedMesh
  const chainMeshRef = useRef<THREE.InstancedMesh>(null);
  const chainLinkGeo = useMemo(() => new THREE.TorusGeometry(0.145, 0.052, 8, 16), []);
  useEffect(() => () => chainLinkGeo.dispose(), [chainLinkGeo]);

  // Floating sunlit golden dust motes
  const moteMeshRef = useRef<THREE.InstancedMesh>(null);
  const moteSeeds = useMemo(
    () =>
      Array.from({ length: MOTE_COUNT }, (_, i) => ({
        ox: ((i * 73) % 100) / 100 * 32 - 16,
        oy: ((i * 41) % 100) / 100 * 20 - 4,
        oz: ((i * 97) % 100) / 100 * 32 - 16,
        speed: 0.25 + ((i * 19) % 10) * 0.05,
        phase: i * 1.37,
        size: 0.05 + ((i * 13) % 5) * 0.015,
      })),
    [],
  );

  // Pooled zero-GC particle InstancedMesh
  const particleMeshRef = useRef<THREE.InstancedMesh>(null);
  const particlePool = useRef<ParticleSlot[]>(
    Array.from({ length: PARTICLE_COUNT }, () => ({
      active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5, scale: 0.15,
    })),
  );
  const particleCursor = useRef(0);

  const emitBurst = (x: number, y: number, z: number, count: number, speed: number, scale: number) => {
    for (let i = 0; i < count; i++) {
      const slot = particlePool.current[particleCursor.current];
      particleCursor.current = (particleCursor.current + 1) % PARTICLE_COUNT;
      const a = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 1.2;
      slot.active = true;
      slot.x = x; slot.y = y; slot.z = z;
      slot.vx = Math.cos(a) * speed * (0.4 + Math.random() * 0.7);
      slot.vy = up * speed * 0.9;
      slot.vz = Math.sin(a) * speed * (0.4 + Math.random() * 0.7);
      slot.life = 0;
      slot.maxLife = 0.35 + Math.random() * 0.35;
      slot.scale = scale * (0.7 + Math.random() * 0.6);
    }
  };

  // Run state refs (never trigger React re-render per frame)
  const simStateRef = useRef({
    elapsedSec: 0,
    maxAltitude: 0,
    falls: 0,
    crystalsPoints: 0,
    crystalsCollected: 0,
    checkpoint: 0,
    hitstop: 0,
    trauma: 0,
    hitFlash: 0,
    squashX: 1,
    squashY: 1,
    gaitPhase: 0,
    partnerGait: 0,
    titleTime: 0,
    lastHudPush: 0,
    finished: false,
    camTargetX: 0,
    camTargetY: 3.5,
    camTargetZ: 0,
    currentFov: 56,
  });

  // Reset course on restartNonce change
  const lastRestartRef = useRef(restartNonce);
  useEffect(() => {
    if (restartNonce !== lastRestartRef.current) {
      lastRestartRef.current = restartNonce;
      physicsRef.current?.resetToStart();
      simStateRef.current = {
        elapsedSec: 0,
        maxAltitude: 0,
        falls: 0,
        crystalsPoints: 0,
        crystalsCollected: 0,
        checkpoint: 0,
        hitstop: 0,
        trauma: 0,
        hitFlash: 0,
        squashX: 1,
        squashY: 1,
        gaitPhase: 0,
        partnerGait: 0,
        titleTime: 0,
        lastHudPush: 0,
        finished: false,
        camTargetX: 0,
        camTargetY: 3.5,
        camTargetZ: 0,
        currentFov: 56,
      };
      cameraYawRef.current = 0;
      cameraPitchRef.current = 0.32;
      for (const c of LEVEL_COLLECTIBLES) {
        const mesh = crystalMeshRefs.current[c.id];
        if (mesh) mesh.visible = true;
      }
    }
  }, [restartNonce, cameraYawRef, cameraPitchRef]);

  // Update rope length when changed in settings
  useEffect(() => {
    physicsRef.current?.setRopeLength(settings.ropeLength);
  }, [settings.ropeLength]);

  // Software-WebGL paced invalidation using afterDraw fenceSync
  useEffect(() => {
    if (!isSoftwareGl) return;
    let alive = true;
    let timerId = 0;
    const glCtx = gl.getContext() as WebGL2RenderingContext;
    const scheduleNext = () => {
      if (!alive) return;
      const sync = glCtx.fenceSync ? glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync) glCtx.flush();
      const poll = () => {
        if (!alive) {
          if (sync) glCtx.deleteSync(sync);
          return;
        }
        const st = sync ? glCtx.getSyncParameter(sync, glCtx.SYNC_STATUS) : glCtx.SIGNALED;
        if (st === glCtx.UNSIGNALED) {
          timerId = window.setTimeout(poll, 8);
        } else {
          if (sync) glCtx.deleteSync(sync);
          timerId = window.setTimeout(() => {
            if (!alive) return;
            invalidate();
            scheduleNext();
          }, 80);
        }
      };
      timerId = window.setTimeout(poll, 8);
    };
    scheduleNext();
    return () => {
      alive = false;
      window.clearTimeout(timerId);
    };
  }, [gl, invalidate]);

  useFrame((_state, rawDelta) => {
    const dt = clampDelta(rawDelta);
    const st = simStateRef.current;
    const phys = physicsRef.current;
    if (!phys) return;

    const currentPhase = phaseRef.current;
    const curSettings = settingsRef.current;
    const keys = keysRef.current;
    const just = justPressedRef.current;
    const touch = touchInputRef.current;
    const tNow = performance.now() * 0.001;

    // Gentle cinematic camera orbit on Title Screen
    if (currentPhase === 'title') {
      st.titleTime += dt;
      const orbitAngle = Math.sin(st.titleTime * 0.22) * 0.56;
      const desiredX = Math.sin(orbitAngle) * 18.2;
      const desiredY = 10.2 + Math.sin(st.titleTime * 0.35) * 1.3;
      const desiredZ = Math.cos(orbitAngle) * 18.2;
      camera.position.lerp(_vA.set(desiredX, desiredY, desiredZ), 1 - Math.exp(-3 * dt));
      camera.lookAt(0, 6.2, -9.8);
    }

    // Read continuous + edge-triggered inputs (supports both e.code and layout-independent keys)
    const fwd =
      (keys.has('KeyW') || keys.has('ArrowUp') || keys.has('w') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') || keys.has('s') ? 1 : 0) +
      touch.moveY;
    const right =
      (keys.has('KeyD') || keys.has('ArrowRight') || keys.has('d') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') || keys.has('a') ? 1 : 0) +
      touch.moveX;
    const jumpJust = just.has('Space') || touch.jumpJustPressed;
    const jumpHeld = keys.has('Space') || touch.jumpHeld;
    // Universal PC instinct: Shift (or C) sprints!
    const sprintHeld =
      keys.has('ShiftLeft') ||
      keys.has('ShiftRight') ||
      keys.has('KeyC') ||
      keys.has('c') ||
      touch.sprintHeld;
    // E (or Ctrl) braces anchor!
    const anchorHeld =
      keys.has('KeyE') ||
      keys.has('e') ||
      keys.has('ControlLeft') ||
      keys.has('ControlRight') ||
      touch.anchorHeld;
    const pullJust = just.has('KeyF') || just.has('f') || touch.pullJustPressed;

    // Keyboard camera turn fallback (`Q` left / `Z` right when mouse not locked)
    if (!mouseLockedRef.current) {
      if (keys.has('KeyQ') || keys.has('q')) cameraYawRef.current += 2.0 * dt;
    }
    if (Math.abs(touch.camDeltaYaw) > 0.0001) {
      cameraYawRef.current += touch.camDeltaYaw;
      touch.camDeltaYaw = 0;
    }

    just.delete('Space');
    just.delete('KeyF');
    just.delete('f');
    touch.jumpJustPressed = false;
    touch.pullJustPressed = false;

    // Hitstop & feel timers
    st.hitFlash = Math.max(0, st.hitFlash - dt * 6);
    st.trauma = Math.max(0, st.trauma - dt * 2.4);
    st.squashX += (1 - st.squashX) * (1 - Math.exp(-14 * dt));
    st.squashY += (1 - st.squashY) * (1 - Math.exp(-14 * dt));

    let out = null;
    if (currentPhase === 'playing' && !st.finished) {
      if (st.hitstop > 0) {
        st.hitstop = Math.max(0, st.hitstop - dt);
      } else {
        st.elapsedSec += dt;
        const remote = mpClientRef.current?.getInterpolatedPartner() ?? null;
        phys.setRemotePartner(remote);

        out = phys.step(dt, {
          forward: Math.max(-1, Math.min(1, fwd)),
          right: Math.max(-1, Math.min(1, right)),
          jumpJustPressed: jumpJust,
          jumpHeld,
          sprintHeld,
          anchorHeld,
          pullJustPressed: pullJust,
          cameraYaw: cameraYawRef.current,
        });

        mpClientRef.current?.sendPlayerState({
          x: out.playerPos.x,
          y: out.playerPos.y + 0.72,
          z: out.playerPos.z,
          vx: out.playerVel.x,
          vy: out.playerVel.y,
          vz: out.playerVel.z,
          yaw: out.playerYaw,
          grounded: out.grounded,
          anchored: anchorHeld,
          altitude: Math.max(0, out.playerPos.y),
          checkpoint: out.checkpoint,
        });

        // Audio & multi-channel juice
        if (out.grounded && out.speed > 2.0) soundEngine.playStep();
        if (out.justJumped) {
          soundEngine.playJump();
          st.squashX = 0.84;
          st.squashY = 1.18;
          emitBurst(out.playerPos.x, out.playerPos.y + 0.12, out.playerPos.z, 7, 3.4, 0.15);
        }
        if (out.justLanded > 0.16) {
          soundEngine.playLand(out.justLanded);
          st.squashX = 1.22;
          st.squashY = 0.78;
          st.trauma = Math.min(1, st.trauma + out.justLanded * 0.2);
          emitBurst(out.playerPos.x, out.playerPos.y + 0.1, out.playerPos.z, 10, 4.0, 0.14);
        }
        if (out.justBounced) {
          soundEngine.playBounce();
          st.squashX = 0.76;
          st.squashY = 1.3;
          st.trauma = Math.min(1, st.trauma + 0.28);
          emitBurst(out.playerPos.x, out.playerPos.y + 0.2, out.playerPos.z, 14, 5.8, 0.2);
        }
        if (out.justHit) {
          soundEngine.playHit();
          st.hitstop = 0.055;
          st.hitFlash = 1.0;
          st.trauma = Math.min(1, st.trauma + 0.6);
          emitBurst(out.playerPos.x, out.playerPos.y + 0.9, out.playerPos.z, 20, 7.0, 0.22);
        }
        if (out.justFell) {
          st.falls += 1;
          soundEngine.playHit();
          st.trauma = 0.42;
        }
        if (out.justCheckpoint) {
          st.checkpoint = out.checkpoint;
          soundEngine.playCheckpoint();
          const cpName = LEVEL_CHECKPOINTS[out.checkpoint]?.name ?? `Checkpoint ${out.checkpoint}`;
          onCpToastRef.current(cpName);
          emitBurst(out.playerPos.x, out.playerPos.y + 1.2, out.playerPos.z, 22, 5.5, 0.21);
        }
        if (out.collectedCrystalIds.length > 0) {
          soundEngine.playCrystal();
          for (const cid of out.collectedCrystalIds) {
            const def = LEVEL_COLLECTIBLES.find((c) => c.id === cid);
            st.crystalsPoints += def?.points ?? 100;
            st.crystalsCollected += 1;
            const mesh = crystalMeshRefs.current[cid];
            if (mesh) mesh.visible = false;
            if (def) emitBurst(def.x, def.y, def.z, 12, 4.6, 0.17);
          }
        }
        if (out.ropeTension > 0.72) {
          soundEngine.playChainTension(out.ropeTension);
        }

        const alt = Math.max(0, out.playerPos.y);
        altitudeRef.current = alt;
        st.maxAltitude = Math.max(st.maxAltitude, alt);

        if (out.reachedSummit) {
          st.finished = true;
          soundEngine.playVictory();
          const finalScore = calculateScore({
            altitude: SUMMIT_ALTITUDE,
            crystalsPoints: st.crystalsPoints,
            checkpointIndex: 5,
            falls: st.falls,
            elapsedSec: st.elapsedSec,
            completed: true,
          });
          onFinishRef.current({
            outcome: 'victory',
            altitude: SUMMIT_ALTITUDE,
            score: finalScore,
            bestScore: Math.max(bestScoreRef.current, finalScore),
            clearTimeSec: st.elapsedSec,
            falls: st.falls,
            crystalsCollected: st.crystalsCollected,
            totalCrystals: LEVEL_COLLECTIBLES.length,
            checkpointReached: 5,
          });
        }
      }
    } else {
      out = phys.step(0, {
        forward: 0, right: 0, jumpJustPressed: false, jumpHeld: false, anchorHeld: false, pullJustPressed: false, cameraYaw: 0,
      });
    }

    // Update articulated 3D human climber rigs
    const pRig = playerRigRef.current;
    const bRig = partnerRigRef.current;
    if (out && pRig && bRig) {
      pRig.root.position.set(out.playerPos.x, out.playerPos.y, out.playerPos.z);
      pRig.root.rotation.y = out.playerYaw;
      st.gaitPhase += Math.max(0.01, out.speed) * dt * 1.48;
      updateRigAnimation(
        pRig,
        out.speed,
        out.grounded,
        anchorHeld,
        st.gaitPhase,
        st.squashX,
        st.squashY,
        st.hitFlash,
        out.playerVel.y,
        out.mantling,
      );

      const pSpd = Math.hypot(out.partnerVel.x, out.partnerVel.z);
      bRig.root.position.set(out.partnerPos.x, out.partnerPos.y, out.partnerPos.z);
      bRig.root.rotation.y = out.partnerYaw;
      st.partnerGait += Math.max(0.01, pSpd) * dt * 1.48;
      updateRigAnimation(
        bRig,
        pSpd,
        out.partnerGrounded,
        out.partnerAnchored,
        st.partnerGait,
        1,
        1,
        0,
        out.partnerVel.y,
        false,
      );

      // Physical Verlet golden chain link rendering
      if (chainMeshRef.current) {
        const minChainY = Math.min(out.playerPos.y, out.partnerPos.y) + 0.18;
        const nodes = [
          { x: out.playerPos.x, y: out.playerPos.y + 0.88, z: out.playerPos.z },
          ...out.chainNodes.map((n) => ({
            x: n.x,
            y: Math.max(minChainY, n.y),
            z: n.z,
          })),
          { x: out.partnerPos.x, y: out.partnerPos.y + 0.88, z: out.partnerPos.z },
        ];

        if (out.ropeTension > 0.6) {
          mats.chain.emissive.setRGB(out.ropeTension, (1 - out.ropeTension) * 0.45, 0.08);
          mats.chain.emissiveIntensity = (out.ropeTension - 0.5) * 1.5;
        } else {
          mats.chain.emissive.setHex(0x000000);
          mats.chain.emissiveIntensity = 0;
        }

        const totalSegs = nodes.length - 1;
        for (let i = 0; i < CHAIN_LINK_COUNT; i++) {
          const u = (i / (CHAIN_LINK_COUNT - 1)) * totalSegs;
          const idx = Math.min(totalSegs - 1, Math.floor(u));
          const f = u - idx;
          const nA = nodes[idx];
          const nB = nodes[idx + 1];
          _vMid.set(
            nA.x + (nB.x - nA.x) * f,
            nA.y + (nB.y - nA.y) * f,
            nA.z + (nB.z - nA.z) * f,
          );
          _vDir.set(nB.x - nA.x, nB.y - nA.y, nB.z - nA.z);
          if (_vDir.lengthSq() < 0.0001) _vDir.set(1, 0, 0);
          else _vDir.normalize();
          _quat.setFromUnitVectors(_vUp, _vDir);
          if (i % 2 === 1) _quat.multiply(_quatHalfTurn);
          _scale.set(1, 1, 1);
          _mat4.compose(_vMid, _quat, _scale);
          chainMeshRef.current.setMatrixAt(i, _mat4);
        }
        chainMeshRef.current.instanceMatrix.needsUpdate = true;
      }

      // Sync kinematic obstacle meshes
      for (const tr of out.obstacles) {
        const grp = obstacleGroupRefs.current[tr.id];
        if (!grp) continue;
        if (tr.bobX !== undefined && tr.bobY !== undefined && tr.bobZ !== undefined) {
          grp.position.set(tr.x, tr.y, tr.z);
          grp.rotation.set(0, 0, tr.qz);
        } else {
          grp.position.set(tr.x, tr.y, tr.z);
          grp.quaternion.set(tr.qx, tr.qy, tr.qz, tr.qw);
        }
      }

      // Third-person follow camera with smooth damping, trauma shake & dynamic FOV punch
      if (currentPhase === 'playing') {
        const dist = cameraDistRef.current;
        const yaw = cameraYawRef.current;
        const pitch = cameraPitchRef.current;
        const targetX = out.playerPos.x * 0.86 + out.partnerPos.x * 0.14;
        const targetY = out.playerPos.y + 1.7;
        const targetZ = out.playerPos.z * 0.86 + out.partnerPos.z * 0.14;

        const dampT = 1 - Math.exp(-10.5 * dt);
        st.camTargetX += (targetX - st.camTargetX) * dampT;
        st.camTargetY += (targetY - st.camTargetY) * dampT;
        st.camTargetZ += (targetZ - st.camTargetZ) * dampT;

        const camX = st.camTargetX + Math.sin(yaw) * Math.cos(pitch) * dist;
        const camY = st.camTargetY + Math.sin(pitch) * dist + 0.9;
        const camZ = st.camTargetZ + Math.cos(yaw) * Math.cos(pitch) * dist;

        const shake = st.trauma * st.trauma * 0.44;
        const sx = (Math.random() - 0.5) * shake;
        const sy = (Math.random() - 0.5) * shake;

        camera.position.lerp(_vB.set(camX + sx, camY + sy, camZ), 1 - Math.exp(-12.5 * dt));
        camera.lookAt(st.camTargetX, st.camTargetY + 0.35, st.camTargetZ);

        // Dynamic sprint / speed FOV punch
        const desiredFov = 56 + Math.min(8, Math.max(0, (out.speed - 8.5) * 1.15) + Math.max(0, Math.abs(out.playerVel.y) - 9) * 0.45);
        st.currentFov += (desiredFov - st.currentFov) * (1 - Math.exp(-7 * dt));
        if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - st.currentFov) > 0.05) {
          camera.fov = st.currentFov;
          camera.updateProjectionMatrix();
        }
      }

      // Floating sunlit dust motes orbiting player
      if (moteMeshRef.current) {
        const bx = out.playerPos.x;
        const by = out.playerPos.y + 4;
        const bz = out.playerPos.z;
        for (let i = 0; i < MOTE_COUNT; i++) {
          const m = moteSeeds[i];
          const mx = bx + m.ox + Math.sin(tNow * m.speed + m.phase) * 1.4;
          const my = by + ((m.oy + tNow * 0.35 * m.speed) % 18) - 8;
          const mz = bz + m.oz + Math.cos(tNow * m.speed * 0.8 + m.phase) * 1.4;
          _vA.set(mx, my, mz);
          _scale.setScalar(m.size * (0.7 + 0.3 * Math.sin(tNow * 2.2 + m.phase)));
          _mat4.compose(_vA, _quat.identity(), _scale);
          moteMeshRef.current.setMatrixAt(i, _mat4);
        }
        moteMeshRef.current.instanceMatrix.needsUpdate = true;
      }

      // Rotate collectibles, flicker flames, spin ornamental gears, glow checkpoint rings
      for (const c of LEVEL_COLLECTIBLES) {
        const mesh = crystalMeshRefs.current[c.id];
        if (mesh && mesh.visible) {
          mesh.rotation.y = tNow * 2.1 + c.x;
          mesh.position.y = c.y + Math.sin(tNow * 2.8 + c.z) * 0.18;
        }
      }
      for (let i = 0; i < flameRefs.current.length; i++) {
        const fm = flameRefs.current[i];
        if (!fm) continue;
        const flick = 0.88 + Math.sin(tNow * 11 + i * 2.1) * 0.16 + Math.cos(tNow * 17 + i) * 0.08;
        fm.scale.set(flick * 0.96, flick * 1.15, flick * 0.96);
      }
      for (let i = 0; i < gearRefs.current.length; i++) {
        const g = gearRefs.current[i];
        if (g) g.rotation.y = tNow * (i % 2 === 0 ? 0.4 : -0.35);
      }
      for (const cp of LEVEL_CHECKPOINTS) {
        const ring = cpRingRefs.current[cp.index];
        if (!ring) continue;
        const mat = ring.material as THREE.MeshStandardMaterial;
        const active = cp.index <= out.checkpoint;
        mat.emissive.setHex(active ? 0x22d3ee : 0x334155);
        mat.emissiveIntensity = active ? 1.15 : 0.18;
      }

      // Push throttled HUD snapshot (<= 10Hz)
      const nowMs = performance.now();
      if (nowMs - st.lastHudPush >= 100) {
        st.lastHudPush = nowMs;
        const alt = Math.max(0, Math.round(out.playerPos.y));
        const zoneInfo = getZoneForAltitude(alt);
        const score = calculateScore({
          altitude: st.maxAltitude,
          crystalsPoints: st.crystalsPoints,
          checkpointIndex: out.checkpoint,
          falls: st.falls,
          elapsedSec: st.elapsedSec,
          completed: false,
        });
        onHudRef.current({
          phase: currentPhase,
          altitude: alt,
          maxAltitude: Math.round(st.maxAltitude),
          summitAltitude: SUMMIT_ALTITUDE,
          score,
          bestScore: Math.max(bestScoreRef.current, score),
          elapsedSec: st.elapsedSec,
          checkpoint: out.checkpoint,
          checkpointName: LEVEL_CHECKPOINTS[out.checkpoint]?.name ?? 'Base Camp',
          falls: st.falls,
          ropeTension: out.ropeTension,
          partnerDistance: out.partnerDistance,
          partnerAnchored: out.partnerAnchored,
          selfAnchored: anchorHeld,
          syncBonusActive: out.grounded && out.partnerGrounded && out.ropeTension < 0.6,
          crystalsCollected: st.crystalsCollected,
          totalCrystals: LEVEL_COLLECTIBLES.length,
          speed: Math.round(out.speed * 10) / 10,
          zone: zoneInfo.zone,
          zoneName: zoneInfo.name,
          rttMs: rttRef.current,
          connectedPlayers: Math.max(1, connPlayersRef.current),
          roomCode: roomCodeRef.current,
        });
      }
    }

    // Update pooled particles in-place
    if (particleMeshRef.current) {
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const slot = particlePool.current[i];
        if (!slot.active) {
          _scale.set(0, 0, 0);
          _vA.set(0, -999, 0);
          _mat4.compose(_vA, _quat.identity(), _scale);
          particleMeshRef.current.setMatrixAt(i, _mat4);
          continue;
        }
        slot.life += dt;
        if (slot.life >= slot.maxLife) {
          slot.active = false;
          _scale.set(0, 0, 0);
          _vA.set(0, -999, 0);
          _mat4.compose(_vA, _quat.identity(), _scale);
          particleMeshRef.current.setMatrixAt(i, _mat4);
          continue;
        }
        slot.vy -= 14 * dt;
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        slot.z += slot.vz * dt;
        const shrink = 1 - slot.life / slot.maxLife;
        _vA.set(slot.x, slot.y, slot.z);
        _scale.setScalar(slot.scale * shrink);
        _mat4.compose(_vA, _quat.identity(), _scale);
        particleMeshRef.current.setMatrixAt(i, _mat4);
      }
      particleMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    void curSettings;
  });

  const castShadow = !isSoftwareGl && settings.graphicsQuality !== 'performance';
  let flameCursor = 0;
  let gearCursor = 0;

  return (
    <>
      <SkyDome altitudeRef={altitudeRef} />

      {/* Rich 3-point sunlit warm/cool lighting rig */}
      <hemisphereLight args={['#bcdbff', '#6d503a', 0.72]} />
      <directionalLight
        position={[48, 102, 42]}
        intensity={1.65}
        color="#ffebd0"
        castShadow={castShadow}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-44}
        shadow-camera-right={44}
        shadow-camera-top={88}
        shadow-camera-bottom={-36}
        shadow-camera-near={10}
        shadow-camera-far={240}
      />
      <directionalLight position={[-42, 36, -50]} intensity={0.55} color="#8fc0ff" />

      {/* Sculpted multi-puff cumulus cloud sea */}
      {CLOUD_CLUSTERS.map((cl, i) => (
        <group key={`cloud_${i}`} position={[cl.x, cl.y, cl.z]} rotation={[0, cl.rotY, 0]} scale={[cl.s, cl.s, cl.s]}>
          <mesh position={[0, 0, 0]} scale={[6.8, 1.5, 4.2]} material={mats.cloud}>
            <dodecahedronGeometry args={[1, 1]} />
          </mesh>
          <mesh position={[4.2, 0.45, 0.8]} scale={[4.4, 1.6, 3.2]} material={mats.cloud}>
            <dodecahedronGeometry args={[1, 1]} />
          </mesh>
          <mesh position={[-4.0, 0.25, -0.7]} scale={[4.6, 1.35, 3.1]} material={mats.cloud}>
            <dodecahedronGeometry args={[1, 1]} />
          </mesh>
        </group>
      ))}

      {/* Sculpted Floating Sky-Islands (mossy caps + stepped rock underside + ruin columns) */}
      {SCULPTED_ISLANDS.map((isl, i) => (
        <group
          key={`isl_${i}`}
          position={[isl.x, isl.y, isl.z]}
          rotation={[0, isl.rotY, 0]}
          scale={[isl.scale, isl.scale, isl.scale]}
        >
          {/* Mossy cap */}
          <mesh position={[0, 0.22, 0]} material={mats.moss}>
            <cylinderGeometry args={[2.1, 2.25, 0.44, 7]} />
          </mesh>
          {/* Upper stone ledge */}
          <mesh position={[0, -0.45, 0]} material={mats.underside}>
            <cylinderGeometry args={[2.25, 1.65, 0.95, 7]} />
          </mesh>
          {/* Tapered rocky root */}
          <mesh position={[0, -1.65, 0]} material={mats.basalt}>
            <cylinderGeometry args={[1.55, 0.45, 1.5, 6]} />
          </mesh>
          {isl.hasPillar && (
            <mesh position={[0.45, 1.15, -0.35]} material={mats.limestone}>
              <cylinderGeometry args={[0.24, 0.3, 1.55, 7]} />
            </mesh>
          )}
        </group>
      ))}

      {/* Course Platforms with carved moldings, guardrails, braziers & gears */}
      {LEVEL_PLATFORMS.map((p) => {
        const mat = mats[p.material] ?? mats.limestone;
        const isGearZone = p.zone === 3 && (p.id === 'z3_arena_1' || p.id === 'z3_step_4');
        const thisGearIdx = isGearZone ? gearCursor++ : -1;
        return (
          <group key={p.id} position={[p.x, p.y, p.z]} rotation={[p.rotX ?? 0, p.rotY ?? 0, p.rotZ ?? 0]}>
            <mesh receiveShadow={castShadow} castShadow={castShadow} material={mat}>
              <boxGeometry args={[p.w, p.h, p.d]} />
            </mesh>
            {/* Architectural cornice top rim */}
            {!p.rotX && !p.rotZ && p.material !== 'bounce' && (
              <mesh position={[0, p.h / 2 - 0.14, 0]} material={mats.bronze}>
                <boxGeometry args={[p.w + 0.18, 0.16, p.d + 0.18]} />
              </mesh>
            )}
            {/* Stepped masonry plinth & tapered floating keel */}
            <mesh position={[0, -p.h / 2 - 0.34, 0]} material={mats.underside}>
              <boxGeometry args={[p.w * 0.88, 0.68, p.d * 0.88]} />
            </mesh>
            <mesh position={[0, -p.h / 2 - 1.0, 0]} material={mats.underside}>
              <cylinderGeometry args={[Math.min(p.w, p.d) * 0.44, Math.min(p.w, p.d) * 0.14, 0.96, 6]} />
            </mesh>

            {/* Spinning bronze gear wheel beneath Gearworks arenas */}
            {isGearZone && (
              <mesh
                ref={(el) => {
                  gearRefs.current[thisGearIdx] = el;
                }}
                position={[0, -p.h / 2 - 0.55, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                material={mats.bronze}
              >
                <torusGeometry args={[p.w * 0.58, 0.32, 8, 24]} />
              </mesh>
            )}

            {/* Guardrails + glowing path runner strips along inclined ramps & timber bridges */}
            {(p.rotX || p.rotZ) && p.d > p.w && (
              <>
                <mesh position={[-p.w / 2 + 0.18, p.h / 2 + 0.42, 0]} material={mats.bronze}>
                  <boxGeometry args={[0.16, 0.16, p.d]} />
                </mesh>
                <mesh position={[p.w / 2 - 0.18, p.h / 2 + 0.42, 0]} material={mats.bronze}>
                  <boxGeometry args={[0.16, 0.16, p.d]} />
                </mesh>
                <mesh position={[-p.w / 2 + 0.18, p.h / 2 + 0.04, 0]} material={mats.guideGlow}>
                  <boxGeometry args={[0.1, 0.04, p.d * 0.94]} />
                </mesh>
                <mesh position={[p.w / 2 - 0.18, p.h / 2 + 0.04, 0]} material={mats.guideGlow}>
                  <boxGeometry args={[0.1, 0.04, p.d * 0.94]} />
                </mesh>
              </>
            )}
            {(p.rotX || p.rotZ) && p.w >= p.d && (
              <>
                <mesh position={[0, p.h / 2 + 0.42, -p.d / 2 + 0.18]} material={mats.bronze}>
                  <boxGeometry args={[p.w, 0.16, 0.16]} />
                </mesh>
                <mesh position={[0, p.h / 2 + 0.42, p.d / 2 - 0.18]} material={mats.bronze}>
                  <boxGeometry args={[p.w, 0.16, 0.16]} />
                </mesh>
                <mesh position={[0, p.h / 2 + 0.04, -p.d / 2 + 0.18]} material={mats.guideGlow}>
                  <boxGeometry args={[p.w * 0.94, 0.04, 0.1]} />
                </mesh>
                <mesh position={[0, p.h / 2 + 0.04, p.d / 2 - 0.18]} material={mats.guideGlow}>
                  <boxGeometry args={[p.w * 0.94, 0.04, 0.1]} />
                </mesh>
              </>
            )}

            {/* Bounce pad glowing rings */}
            {p.material === 'bounce' && (
              <>
                <mesh position={[0, p.h / 2 + 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mats.bronze}>
                  <ringGeometry args={[1.0, 1.55, 24]} />
                </mesh>
                <mesh position={[0, p.h / 2 + 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.45, 0.72, 24]} />
                  <meshBasicMaterial color="#bae6fd" />
                </mesh>
              </>
            )}

            {/* Fluted corner pillars */}
            {p.hasPillars && (
              <>
                {([-1, 1] as const).map((sx) => (
                  <group key={`pil_${sx}`} position={[sx * (p.w / 2 - 0.85), p.h / 2, -p.d / 2 + 0.85]}>
                    <mesh position={[0, 0.25, 0]} material={mats.bronze}>
                      <boxGeometry args={[1.1, 0.5, 1.1]} />
                    </mesh>
                    <mesh position={[0, 2.0, 0]} material={mats.limestone}>
                      <cylinderGeometry args={[0.38, 0.45, 3.5, 8]} />
                    </mesh>
                    <mesh position={[0, 3.85, 0]} material={mats.bronze}>
                      <boxGeometry args={[1.0, 0.32, 1.0]} />
                    </mesh>
                  </group>
                ))}
              </>
            )}

            {/* Animated Blazing Fire Braziers on Base Camp, Checkpoints & Summit */}
            {p.hasTorches && (
              <>
                {([-1, 1] as const).map((side) => {
                  const idx = flameCursor++;
                  return (
                    <group
                      key={`torch_${side}`}
                      position={[side * Math.min(4.6, p.w * 0.36), p.h / 2, p.d * 0.28]}
                    >
                      <mesh position={[0, 0.65, 0]} material={mats.bronze}>
                        <cylinderGeometry args={[0.18, 0.34, 1.3, 8]} />
                      </mesh>
                      <mesh position={[0, 1.38, 0]} material={mats.bronze}>
                        <cylinderGeometry args={[0.42, 0.22, 0.26, 8]} />
                      </mesh>
                      <mesh
                        ref={(el) => {
                          flameRefs.current[idx] = el;
                        }}
                        position={[0, 1.72, 0]}
                        material={mats.flameOuter}
                      >
                        <octahedronGeometry args={[0.26, 0]} />
                      </mesh>
                      <mesh position={[0, 1.66, 0]} material={mats.flameCore}>
                        <octahedronGeometry args={[0.14, 0]} />
                      </mesh>
                      <mesh position={[0, 1.78, 0]}>
                        <sphereGeometry args={[0.42, 10, 10]} />
                        <meshBasicMaterial color="#fdba74" transparent opacity={0.22} depthWrite={false} />
                      </mesh>
                    </group>
                  );
                })}
              </>
            )}

            {/* Checkpoint / Summit Archway */}
            {p.hasArch && (
              <group position={[0, p.h / 2, -p.d * 0.24]}>
                <mesh position={[-2.9, 2.6, 0]} material={mats.bronze}>
                  <boxGeometry args={[0.68, 5.2, 0.68]} />
                </mesh>
                <mesh position={[2.9, 2.6, 0]} material={mats.bronze}>
                  <boxGeometry args={[0.68, 5.2, 0.68]} />
                </mesh>
                <mesh position={[0, 5.3, 0]} material={mats.bronze}>
                  <boxGeometry args={[7.1, 0.78, 0.96]} />
                </mesh>
                {p.isCheckpoint !== undefined && (
                  <mesh
                    ref={(el) => {
                      cpRingRefs.current[p.isCheckpoint!] = el;
                    }}
                    position={[0, 2.8, 0]}
                  >
                    <torusGeometry args={[1.7, 0.14, 10, 28]} />
                    <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.45} roughness={0.22} metalness={0.76} />
                  </mesh>
                )}
              </group>
            )}

            {/* Summit Golden Beacon + Towering Light Pillar */}
            {p.material === 'summit' && (
              <group position={[0, p.h / 2, 0]}>
                <mesh position={[0, 1.0, 0]} material={mats.bronze}>
                  <cylinderGeometry args={[1.6, 2.2, 2.0, 8]} />
                </mesh>
                <mesh position={[0, 4.2, 0]}>
                  <octahedronGeometry args={[1.45, 0]} />
                  <meshStandardMaterial color="#fde047" emissive="#f59e0b" emissiveIntensity={1.6} roughness={0.12} metalness={0.85} />
                </mesh>
                <mesh position={[0, 28, 0]}>
                  <cylinderGeometry args={[0.45, 1.1, 56, 12, 1, true]} />
                  <meshBasicMaterial color="#fde68a" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
                </mesh>
              </group>
            )}
          </group>
        );
      })}

      {/* Kinematic Obstacles (Sweepers, Ferry Barge, Pendulums, Wind Jets) */}
      {LEVEL_OBSTACLES.map((obs) => {
        if (obs.kind === 'sweeper') {
          const len = obs.length ?? 6;
          const thick = obs.thickness ?? 0.55;
          return (
            <group
              key={obs.id}
              ref={(el) => {
                obstacleGroupRefs.current[obs.id] = el;
              }}
              position={[obs.x, obs.y, obs.z]}
            >
              <mesh castShadow={castShadow} material={mats.hazard}>
                <boxGeometry args={[len, thick, thick]} />
              </mesh>
              <mesh material={mats.bronze}>
                <cylinderGeometry args={[0.62, 0.72, 1.25, 12]} />
              </mesh>
            </group>
          );
        }
        if (obs.kind === 'ferry') {
          return (
            <group
              key={obs.id}
              ref={(el) => {
                obstacleGroupRefs.current[obs.id] = el;
              }}
              position={[obs.x, obs.y, obs.z]}
            >
              <mesh receiveShadow={castShadow} castShadow={castShadow} material={mats.bronze}>
                <boxGeometry args={[obs.width ?? 5, obs.height ?? 1, obs.depth ?? 5]} />
              </mesh>
              <mesh position={[0, 0.58, 0]} material={mats.timber}>
                <boxGeometry args={[(obs.width ?? 5) - 0.5, 0.14, (obs.depth ?? 5) - 0.5]} />
              </mesh>
              <mesh position={[0, 0.68, 0]} material={mats.guideGlow}>
                <boxGeometry args={[(obs.width ?? 5) - 0.8, 0.04, 0.2]} />
              </mesh>
            </group>
          );
        }
        if (obs.kind === 'pendulum') {
          const len = obs.length ?? 5;
          const r = obs.radius ?? 0.85;
          return (
            <group
              key={obs.id}
              ref={(el) => {
                obstacleGroupRefs.current[obs.id] = el;
              }}
              position={[obs.x, obs.y, obs.z]}
            >
              <mesh material={mats.bronze}>
                <sphereGeometry args={[0.48, 12, 12]} />
              </mesh>
              <mesh position={[0, -len / 2, 0]} material={mats.bronze}>
                <cylinderGeometry args={[0.11, 0.11, len, 8]} />
              </mesh>
              <mesh position={[0, -len, 0]} castShadow={castShadow} material={mats.hazard}>
                <sphereGeometry args={[r, 16, 16]} />
              </mesh>
            </group>
          );
        }
        return (
          <group key={obs.id} position={[obs.x, obs.y, obs.z]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.6, 1.8, 6.2, 12, 1, true]} />
              <meshBasicMaterial color="#bae6fd" transparent opacity={0.22} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
          </group>
        );
      })}

      {/* Collectible Sky Crystals */}
      {LEVEL_COLLECTIBLES.map((c) => (
        <mesh
          key={c.id}
          ref={(el) => {
            crystalMeshRefs.current[c.id] = el;
          }}
          position={[c.x, c.y, c.z]}
          material={mats.crystal}
        >
          <octahedronGeometry args={[0.46, 0]} />
        </mesh>
      ))}

      {/* Articulated Player & Partner Rigs */}
      <group ref={rigContainerRef} />

      {/* Multi-Link Physical Verlet Golden Chain */}
      <instancedMesh
        ref={chainMeshRef}
        args={[chainLinkGeo, mats.chain, CHAIN_LINK_COUNT]}
        frustumCulled={false}
      />

      {/* Ambient floating sunlit golden dust motes */}
      <instancedMesh ref={moteMeshRef} args={[undefined, undefined, MOTE_COUNT]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color="#fef3c7" transparent opacity={0.55} depthWrite={false} />
      </instancedMesh>

      {/* Pooled Particle Bursts */}
      <instancedMesh ref={particleMeshRef} args={[undefined, undefined, PARTICLE_COUNT]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#fde68a" />
      </instancedMesh>
    </>
  );
}

export const GameCanvas: React.FC<GameCanvasProps> = (props) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const justPressedRef = useRef<Set<string>>(new Set());
  const cameraYawRef = useRef(0);
  const cameraPitchRef = useRef(0.32);
  const cameraDistRef = useRef(11.8);
  const mouseLockedRef = useRef(false);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const [isMouseLocked, setIsMouseLocked] = useState(false);

  const phaseRef = useRef(props.phase);
  const settingsRef = useRef(props.settings);
  const onLockCbRef = useRef(props.onPointerLockChange);
  phaseRef.current = props.phase;
  settingsRef.current = props.settings;
  onLockCbRef.current = props.onPointerLockChange;

  // Release pointer lock automatically when paused/title/gameover
  useEffect(() => {
    if (props.phase !== 'playing' && document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // ignore
      }
    }
  }, [props.phase]);

  // Window keyboard, pointer-lock, mouse-move & blur hygiene
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      const lowerKey = e.key.length === 1 ? e.key.toLowerCase() : '';
      if (!keysRef.current.has(e.code)) justPressedRef.current.add(e.code);
      if (lowerKey && !keysRef.current.has(lowerKey)) justPressedRef.current.add(lowerKey);
      keysRef.current.add(e.code);
      if (lowerKey) keysRef.current.add(lowerKey);
      soundEngine.unlock();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (e.key.length === 1) keysRef.current.delete(e.key.toLowerCase());
    };
    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === containerRef.current;
      mouseLockedRef.current = locked;
      setIsMouseLocked(locked);
      onLockCbRef.current?.(locked);
    };
    const onMouseMove = (e: MouseEvent) => {
      if (phaseRef.current !== 'playing') return;
      if (document.pointerLockElement === containerRef.current) {
        const sens = 0.0028 * settingsRef.current.sensitivity;
        cameraYawRef.current -= e.movementX * sens;
        const inv = settingsRef.current.invertY ? -1 : 1;
        cameraPitchRef.current = Math.max(0.06, Math.min(1.08, cameraPitchRef.current + e.movementY * sens * inv));
      }
    };
    const clearHeld = () => {
      keysRef.current.clear();
      justPressedRef.current.clear();
      props.touchInputRef.current.moveX = 0;
      props.touchInputRef.current.moveY = 0;
      props.touchInputRef.current.jumpHeld = false;
      props.touchInputRef.current.sprintHeld = false;
      props.touchInputRef.current.anchorHeld = false;
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('visibilitychange', clearHeld);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [props.touchInputRef]);

  // Click requests real Pointer Lock on PC mouse; drag fallback works smoothly for iframes & touch
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
    dragRef.current = { active: true, x: e.clientX, y: e.clientY };

    if (
      props.phase === 'playing' &&
      e.pointerType === 'mouse' &&
      e.button === 0 &&
      document.pointerLockElement !== containerRef.current
    ) {
      const el = containerRef.current;
      if (el && typeof el.requestPointerLock === 'function') {
        try {
          const maybePromise = el.requestPointerLock() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {
              // Seamless drag-look fallback if pointer lock blocked by iframe sandbox
            });
          }
        } catch {
          // Seamless drag-look fallback
        }
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (document.pointerLockElement === containerRef.current) return;
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    const sens = 0.0055 * props.settings.sensitivity;
    cameraYawRef.current -= dx * sens;
    const inv = props.settings.invertY ? -1 : 1;
    cameraPitchRef.current = Math.max(0.06, Math.min(1.08, cameraPitchRef.current + dy * sens * inv));
  };

  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    cameraDistRef.current = Math.max(7.0, Math.min(20, cameraDistRef.current + e.deltaY * 0.01));
  };

  return (
    <div
      ref={containerRef}
      data-testid="game-canvas-container"
      className="fixed inset-0 w-full h-full select-none touch-none bg-[#1f508c]"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onWheel={onWheel}
    >
      <Canvas
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        dpr={isSoftwareGl ? 1 : [1, props.settings.graphicsQuality === 'high' ? 2 : 1.5]}
        shadows={!isSoftwareGl && props.settings.graphicsQuality !== 'performance'}
        camera={{ fov: 56, near: 0.25, far: 480, position: [0, 10, 18] }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.96,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
      >
        <SkyCitadelWorld
          {...props}
          keysRef={keysRef}
          justPressedRef={justPressedRef}
          cameraYawRef={cameraYawRef}
          cameraPitchRef={cameraPitchRef}
          cameraDistRef={cameraDistRef}
          mouseLockedRef={mouseLockedRef}
        />
      </Canvas>

      {/* Subtle crisp center crosshair dot when mouse is locked */}
      {props.phase === 'playing' && isMouseLocked && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-amber-100/85 ring-2 ring-slate-950/60"
        />
      )}
    </div>
  );
};
