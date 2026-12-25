import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { generateRoomCode, interpolateRemotePlayer } from '../game/rules';
import type { LeaderboardRecord, RemotePlayerSnapshot, RoomMemberInfo, RunSummary } from '../game/types';

export interface WsPlayerPacket {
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
  altitude: number;
  checkpoint: number;
  timestamp: number;
}

type WsCallbacks = {
  onRoomJoined: (code: string, members: RoomMemberInfo[]) => void;
  onMembersUpdate: (members: RoomMemberInfo[]) => void;
  onRemoteState: (packet: WsPlayerPacket) => void;
  onRtt: (rttMs: number) => void;
  onStatus: (connected: boolean) => void;
  onError: (msg: string) => void;
};

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: WsCallbacks;
  private roomCode: string | null = null;
  private playerId: string;
  private playerName = 'Climber';
  private playerColor = '#38bdf8';
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private remoteBuffers = new Map<string, RemotePlayerSnapshot[]>();
  private lastSendAt = 0;

  constructor(playerId: string, callbacks: WsCallbacks) {
    this.playerId = playerId;
    this.callbacks = callbacks;
  }

  public setIdentity(id: string, name: string, color: string): void {
    this.playerId = id;
    this.playerName = name.slice(0, 32);
    this.playerColor = color;
  }

  public connect(roomCode: string): void {
    this.closedManually = false;
    this.roomCode = roomCode.toUpperCase();
    this.openSocket();
  }

  private openSocket(): void {
    if (!this.roomCode) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onStatus(true);
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomCode: this.roomCode,
          playerId: this.playerId,
          name: this.playerName,
          color: this.playerColor,
        }),
      );
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
        }
      }, 2500);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'pong' && typeof msg.t === 'number') {
          this.callbacks.onRtt(Math.max(1, Math.round(performance.now() - msg.t)));
        } else if (msg.type === 'room:joined') {
          this.callbacks.onRoomJoined(msg.roomCode, msg.members || []);
        } else if (msg.type === 'room:members') {
          this.callbacks.onMembersUpdate(msg.members || []);
        } else if (msg.type === 'player:state' && msg.state && msg.state.id !== this.playerId) {
          const pkt = msg.state as WsPlayerPacket;
          this.pushSnapshot(pkt);
          this.callbacks.onRemoteState(pkt);
        } else if (msg.type === 'error') {
          this.callbacks.onError(msg.message || 'Multiplayer error');
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.callbacks.onStatus(false);
      if (this.pingTimer) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (!this.closedManually && this.roomCode) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2500);
      }
    };

    ws.onerror = () => {
      this.callbacks.onStatus(false);
    };
  }

  private pushSnapshot(pkt: WsPlayerPacket): void {
    const now = performance.now();
    const list = this.remoteBuffers.get(pkt.id) ?? [];
    list.push({
      id: pkt.id,
      name: pkt.name,
      color: pkt.color,
      x: pkt.x,
      y: pkt.y,
      z: pkt.z,
      vx: pkt.vx,
      vy: pkt.vy,
      vz: pkt.vz,
      yaw: pkt.yaw,
      grounded: pkt.grounded,
      anchored: pkt.anchored,
      timestamp: now,
    });
    // Keep last 12 snapshots for 100ms jitter-buffer interpolation
    if (list.length > 12) list.splice(0, list.length - 12);
    this.remoteBuffers.set(pkt.id, list);
  }

  public getInterpolatedPartner(): RemotePlayerSnapshot | null {
    const firstKey = this.remoteBuffers.keys().next().value;
    if (!firstKey) return null;
    const buffer = this.remoteBuffers.get(firstKey);
    if (!buffer || buffer.length === 0) return null;
    const renderTime = performance.now() - 95; // 95ms lag-compensation buffer
    return interpolateRemotePlayer(buffer, renderTime);
  }

  public sendPlayerState(state: Omit<WsPlayerPacket, 'id' | 'name' | 'color' | 'timestamp'>): void {
    const now = performance.now();
    if (now - this.lastSendAt < 50) return; // 20 Hz network tick
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.roomCode) return;
    this.lastSendAt = now;
    this.ws.send(
      JSON.stringify({
        type: 'player:state',
        roomCode: this.roomCode,
        state: {
          ...state,
          id: this.playerId,
          name: this.playerName,
          color: this.playerColor,
          timestamp: Date.now(),
        },
      }),
    );
  }

  public disconnect(): void {
    this.closedManually = true;
    this.roomCode = null;
    this.remoteBuffers.clear();
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

// ---- Firestore Persistence Helpers (strict schema parity) ----

export async function syncUserProfileOnSignIn(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const userPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/profile`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (!snap.exists()) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        displayName: (user.displayName || 'Climber').slice(0, 48),
        photoURL: (user.photoURL || '').slice(0, 512),
        bestAltitude: 0,
        bestScore: 0,
        bestTimeSec: 0,
        runsCompleted: 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: (user.displayName || 'Climber').slice(0, 48),
        photoURL: (user.photoURL || '').slice(0, 512),
        updatedAt: serverTimestamp(),
      });
    }
    await setDoc(doc(db, 'users', user.uid, 'private', 'profile'), {
      uid: user.uid,
      email: (user.email || '').slice(0, 160),
      preferredPlatform: /android/i.test(navigator.userAgent) ? 'android' : 'pc',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath || privatePath);
  }
}

export async function createFirestoreRoom(isPublic = true): Promise<string> {
  const code = generateRoomCode();
  const user = auth.currentUser;
  if (!user) return code;
  const roomId = `room_${code}`;
  try {
    await setDoc(doc(db, 'rooms', roomId), {
      roomId,
      code,
      hostUid: user.uid,
      hostName: (user.displayName || 'Host').slice(0, 48),
      status: 'waiting',
      isPublic,
      maxPlayers: 4,
      playerCount: 1,
      mapSeed: Math.floor(Math.random() * 99999),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'rooms', roomId, 'members', user.uid), {
      uid: user.uid,
      displayName: (user.displayName || 'Host').slice(0, 48),
      color: '#e5b963',
      ready: true,
      altitude: 0,
      checkpoint: 0,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }
}

export async function listPublicRooms(): Promise<Array<{ roomId: string; code: string; hostName: string; playerCount: number; maxPlayers: number }>> {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'rooms'),
      where('isPublic', '==', true),
      limit(12),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        roomId: String(data.roomId || d.id),
        code: String(data.code || ''),
        hostName: String(data.hostName || 'Host'),
        playerCount: Number(data.playerCount || 1),
        maxPlayers: Number(data.maxPlayers || 4),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }
}

export async function submitLeaderboardRun(
  summary: RunSummary,
  mode: 'solo' | 'coop',
  roomCode: string | null,
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    await addDoc(collection(db, 'leaderboard'), {
      uid: user.uid,
      displayName: (user.displayName || 'Climber').slice(0, 48),
      altitude: Math.min(5000, Math.max(0, Math.round(summary.altitude))),
      score: Math.min(1000000, Math.max(0, Math.round(summary.score))),
      clearTimeSec: Math.min(86400, Math.max(1, Math.round(summary.clearTimeSec))),
      mode,
      roomCode: (roomCode || '').slice(0, 8),
      createdAt: serverTimestamp(),
    });

    const userRef = doc(db, 'users', user.uid);
    const existing = await getDoc(userRef);
    const prev = existing.exists() ? existing.data() : {};
    const nextAlt = Math.max(Number(prev.bestAltitude || 0), Math.round(summary.altitude));
    const nextScore = Math.max(Number(prev.bestScore || 0), Math.round(summary.score));
    const prevBestTime = Number(prev.bestTimeSec || 0);
    const nextTime =
      summary.outcome === 'victory'
        ? prevBestTime === 0
          ? Math.round(summary.clearTimeSec)
          : Math.min(prevBestTime, Math.round(summary.clearTimeSec))
        : prevBestTime;
    await setDoc(userRef, {
      uid: user.uid,
      displayName: (user.displayName || 'Climber').slice(0, 48),
      photoURL: (user.photoURL || '').slice(0, 512),
      bestAltitude: nextAlt,
      bestScore: nextScore,
      bestTimeSec: nextTime,
      runsCompleted: Number(prev.runsCompleted || 0) + (summary.outcome === 'victory' ? 1 : 0),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'leaderboard');
  }
}

export async function fetchLeaderboard(): Promise<LeaderboardRecord[]> {
  try {
    const q = query(
      collection(db, 'leaderboard'),
      where('score', '>=', 0),
      orderBy('score', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid || ''),
        displayName: String(data.displayName || 'Climber'),
        altitude: Number(data.altitude || 0),
        score: Number(data.score || 0),
        clearTimeSec: Number(data.clearTimeSec || 0),
        mode: data.mode === 'coop' ? 'coop' : 'solo',
        roomCode: data.roomCode ? String(data.roomCode) : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leaderboard');
  }
}
