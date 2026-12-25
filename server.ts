import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client (free-tier gemini-helium with high thinking)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---- WebSocket Multiplayer Room Hub ----
interface RoomClient {
  ws: WebSocket;
  id: string;
  name: string;
  color: string;
  altitude: number;
  checkpoint: number;
  ready: boolean;
  isHost: boolean;
}

const rooms = new Map<string, Map<string, RoomClient>>();

function getMembersPayload(roomCode: string) {
  const room = rooms.get(roomCode);
  if (!room) return [];
  return Array.from(room.values()).map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    altitude: Math.round(c.altitude),
    checkpoint: c.checkpoint,
    ready: c.ready,
    isHost: c.isHost,
  }));
}

function broadcastToRoom(roomCode: string, payload: unknown, excludeId?: string) {
  const room = rooms.get(roomCode);
  if (!room) return;
  const raw = JSON.stringify(payload);
  for (const client of room.values()) {
    if (excludeId && client.id === excludeId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let activeRoom = '';
    let activePlayerId = '';

    ws.on('message', (data) => {
      let msg: Record<string, any>;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', t: msg.t }));
        return;
      }

      if (msg.type === 'room:join') {
        const roomCode = String(msg.roomCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        const playerId = String(msg.playerId || '').slice(0, 64);
        if (!roomCode || !playerId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid room code or player ID.' }));
          return;
        }
        // Leave previous room cleanly
        if (activeRoom && activePlayerId) {
          const prev = rooms.get(activeRoom);
          if (prev) {
            prev.delete(activePlayerId);
            if (prev.size === 0) rooms.delete(activeRoom);
            else broadcastToRoom(activeRoom, { type: 'room:members', members: getMembersPayload(activeRoom) });
          }
        }

        let room = rooms.get(roomCode);
        if (!room) {
          room = new Map();
          rooms.set(roomCode, room);
        }
        if (room.size >= 4 && !room.has(playerId)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Room is full (4/4 players).' }));
          return;
        }

        activeRoom = roomCode;
        activePlayerId = playerId;

        const isHost = room.size === 0;
        room.set(playerId, {
          ws,
          id: playerId,
          name: String(msg.name || 'Climber').slice(0, 32),
          color: String(msg.color || '#38bdf8').slice(0, 16),
          altitude: 0,
          checkpoint: 0,
          ready: true,
          isHost,
        });

        const members = getMembersPayload(roomCode);
        ws.send(JSON.stringify({ type: 'room:joined', roomCode, members }));
        broadcastToRoom(roomCode, { type: 'room:members', members }, playerId);
        return;
      }

      if (msg.type === 'player:state' && activeRoom && activePlayerId && msg.state) {
        const room = rooms.get(activeRoom);
        const client = room?.get(activePlayerId);
        if (client && typeof msg.state.altitude === 'number') {
          client.altitude = msg.state.altitude;
          client.checkpoint = Number(msg.state.checkpoint || 0);
        }
        broadcastToRoom(
          activeRoom,
          {
            type: 'player:state',
            state: {
              ...msg.state,
              id: activePlayerId,
              serverTime: Date.now(),
            },
          },
          activePlayerId,
        );
      }
    });

    ws.on('close', () => {
      if (!activeRoom || !activePlayerId) return;
      const room = rooms.get(activeRoom);
      if (!room) return;
      room.delete(activePlayerId);
      if (room.size === 0) {
        rooms.delete(activeRoom);
      } else {
        // Reassign host if needed
        const first = room.values().next().value;
        if (first && !Array.from(room.values()).some((c) => c.isHost)) {
          first.isHost = true;
        }
        broadcastToRoom(activeRoom, { type: 'room:members', members: getMembersPayload(activeRoom) });
      }
    });
  });

  // ---- Active rooms count for UI ----
  app.get('/api/rooms/stats', (_req, res) => {
    const list = Array.from(rooms.entries()).map(([code, map]) => ({
      code,
      playerCount: map.size,
      maxPlayers: 4,
    }));
    res.json({ activeRooms: list.length, rooms: list.slice(0, 12) });
  });

  // ---- Release Manifest & Firebase Storage Updater Metadata ----
  app.get('/api/releases/latest', (req, res) => {
    const channel = req.query.channel === 'beta' ? 'beta' : 'stable';
    const isBeta = channel === 'beta';
    res.json({
      version: isBeta ? '1.1.0-beta.1' : '1.0.0',
      versionCode: isBeta ? 110 : 100,
      channel,
      releaseNotes: isBeta
        ? 'Beta preview: Enhanced Zephyr wind-jet particles, refined chain damping, and smoother Android touch stick latency.'
        : 'Initial release: Full 6-zone Sky-Citadel ascent, Cannon-es chain physics, WebSocket lag compensation, and Firebase sync.',
      storagePathApk: `releases/${isBeta ? '1.1.0-beta.1' : '1.0.0'}/tetherbound.apk`,
      storagePathExe: `releases/${isBeta ? '1.1.0-beta.1' : '1.0.0'}/tetherbound-setup.exe`,
      storagePathBundle: `releases/${isBeta ? '1.1.0-beta.1' : '1.0.0'}/web-bundle.json`,
      fileSizeBytes: isBeta ? 18432 : 12288,
      mandatory: false,
      publishedAt: new Date().toISOString(),
    });
  });

  // Real streaming bundle metadata download for progress-bar verification
  app.get('/api/releases/bundle', (req, res) => {
    const version = String(req.query.version || '1.0.0').replace(/[^a-zA-Z0-9.\-]/g, '');
    const payload = JSON.stringify(
      {
        app: 'TETHERBOUND',
        version,
        generatedAt: new Date().toISOString(),
        firebaseStoragePaths: {
          androidApk: `releases/${version}/tetherbound.apk`,
          windowsExe: `releases/${version}/tetherbound-setup.exe`,
        },
        updaterConfig: {
          checkOnStartup: true,
          channel: version.includes('beta') ? 'beta' : 'stable',
          firestoreCollection: 'releases',
        },
        checksumNote: 'Upload signed APK/EXE binaries to Firebase Storage at the paths above and create a matching /releases/{id} Firestore document to distribute native updates.',
      },
      null,
      2,
    );
    const padded = payload + '\n' + ' '.repeat(12000);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="tetherbound-update-${version}.json"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(padded, 'utf8')));
    res.send(padded);
  });

  // Downloadable real packaging configs (Capacitor Android APK & Electron Windows EXE kits)
  app.get('/api/releases/kit/:platform', (req, res) => {
    const platform = req.params.platform === 'windows' ? 'windows' : 'android';
    const firebaseCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const firebaseCfg = fs.existsSync(firebaseCfgPath)
      ? JSON.parse(fs.readFileSync(firebaseCfgPath, 'utf8'))
      : {};

    const kit =
      platform === 'android'
        ? {
            target: 'Android APK (Capacitor 7)',
            appId: 'com.tetherbound.game',
            appName: 'TETHERBOUND',
            version: '1.0.0',
            firebaseStorageBucket: firebaseCfg.storageBucket || '',
            firebaseUpdatePath: 'releases/latest/tetherbound.apk',
            buildSteps: [
              '1. npm install @capacitor/core @capacitor/cli @capacitor/android',
              '2. npm run build',
              '3. npx cap init TETHERBOUND com.tetherbound.game --web-dir dist',
              '4. npx cap add android && npx cap sync android',
              '5. cd android && ./gradlew assembleRelease',
              '6. Upload android/app/build/outputs/apk/release/app-release.apk to Firebase Storage at releases/1.0.1/tetherbound.apk and add a /releases doc in Firestore.',
            ],
            capacitorConfig: {
              appId: 'com.tetherbound.game',
              appName: 'TETHERBOUND',
              webDir: 'dist',
              server: { androidScheme: 'https' },
              android: { allowMixedContent: false, captureInput: true },
            },
          }
        : {
            target: 'Windows EXE (Electron + electron-updater)',
            appId: 'com.tetherbound.desktop',
            productName: 'TETHERBOUND',
            version: '1.0.0',
            firebaseStorageBucket: firebaseCfg.storageBucket || '',
            firebaseUpdatePath: 'releases/latest/tetherbound-setup.exe',
            buildSteps: [
              '1. npm install -D electron electron-builder electron-updater',
              '2. npm run build',
              '3. Add electron/main.cjs loading dist/index.html (or your deployed APP_URL for live multiplayer)',
              '4. Run npx electron-builder --win nsis',
              '5. Upload dist-electron/TETHERBOUND Setup.exe to Firebase Storage at releases/1.0.1/tetherbound-setup.exe and add a /releases doc in Firestore.',
            ],
            electronBuilderConfig: {
              appId: 'com.tetherbound.desktop',
              productName: 'TETHERBOUND',
              directories: { output: 'dist-electron' },
              win: { target: 'nsis' },
              nsis: { oneClick: false, allowToChangeInstallationDirectory: true },
            },
          };

    const body = JSON.stringify(kit, null, 2);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="tetherbound-${platform}-build-kit.json"`);
    res.send(body);
  });

  // ---- Server-side Gemini High-Thinking Route Tactician ----
  app.post('/api/coach', async (req, res) => {
    try {
      const altitude = Number(req.body?.altitude || 0);
      const zoneName = String(req.body?.zoneName || 'Sunlit Base Camp').slice(0, 64);
      const ropeTension = Number(req.body?.ropeTension || 0);
      const falls = Number(req.body?.falls || 0);
      const question = String(req.body?.question || 'Give us a concise co-op climbing strategy for this zone.').slice(0, 400);

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are the TETHERBOUND climbing tactician for a 3D chained-together multiplayer physics game. Give crisp, actionable co-op strategy in 3 short bullet points covering jump timing, Anchor/Brace (Shift), Pull/Yank (F), and upcoming obstacles (sweepers, ferry barge, pendulums, bounce pads, wind jets). Keep total length under 120 words.',
        input: `Zone: ${zoneName}\nAltitude: ${Math.round(altitude)}m / 104m\nRope Tension: ${Math.round(ropeTension * 100)}%\nFalls so far: ${falls}\nPlayer question: ${question}`,
        generation_config: {
          thinking_level: 'high',
        },
        store: false,
      });

      const advice = interaction.output_text?.trim();
      if (!advice) {
        res.status(502).json({ error: 'No strategy returned by AI coach.' });
        return;
      }
      res.json({ advice, model: 'gemini-helium' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach AI Route Tactician.';
      res.status(500).json({ error: message });
    }
  });

  // ---- Vite Middleware (dev) or Static Dist (prod) ----
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TETHERBOUND server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
