import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase, getDbMode } from './config/db.js';
import { ensureDemoWorkspace } from './utils/seed.js';
import authRoutes from './routes/auth.js';
import workspaceRoutes from './routes/workspaces.js';
import documentRoutes from './routes/documents.js';
import boardRoutes from './routes/board.js';
import { errorHandler } from './middleware/errorHandler.js';
import { attachSocketServer } from './socket/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistPath = path.resolve(__dirname, '../../client/dist');

async function bootstrap() {
  await connectDatabase();
  const demoWorkspace = await ensureDemoWorkspace();

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false
    })
  );
  const allowedOrigins = [
    env.clientOrigin,
    process.env.RENDER_EXTERNAL_URL,
    process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null,
    'http://localhost:5173',
    'http://127.0.0.1:5173'
  ].filter(Boolean);

  app.use(
    cors({
      origin: env.isProd ? (origin, cb) => cb(null, !origin || allowedOrigins.includes(origin) || origin.endsWith('.onrender.com') || origin.endsWith('.up.railway.app')) : allowedOrigins,
      credentials: true
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const { io, yjsManager, presence } = attachSocketServer(server, {
    clientOrigin: env.clientOrigin,
    allowedOrigins,
    isProd: env.isProd
  });

  app.set('io', io);
  app.set('yjsManager', yjsManager);
  app.set('presence', presence);

  // Health & architecture telemetry endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SyncSpace API',
      dbMode: getDbMode(),
      demoShareCode: demoWorkspace.shareCode,
      presence: presence.getStats(),
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/workspaces', workspaceRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/board', boardRoutes);

  // Serve built frontend in production / single-origin deployment
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        return next();
      }
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        message: 'SyncSpace backend is running. Start the Vite client or run `npm run build`.'
      });
    });
  }

  app.use(errorHandler);

  server.listen(env.port, '0.0.0.0', () => {
    console.log(`[server] SyncSpace listening on http://localhost:${env.port}`);
    console.log(`[server] Database mode: ${getDbMode()}`);
    console.log(`[server] Live demo share code: ${demoWorkspace.shareCode}`);
  });

  async function gracefulShutdown(signal) {
    console.log(`\n[server] Received ${signal}, flushing CRDT rooms...`);
    await yjsManager.flushAll();
    await disconnectDatabase();
    server.close(() => process.exit(0));
  }

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
