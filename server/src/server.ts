import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import {
  ALLOWED_ORIGINS,
  CLIENT_DIST_DIR,
  CLIENT_URL,
  COOKIE_DOMAIN,
  DATABASE_URL,
  HOST,
  LOADED_ENV_PATH,
  PORT,
  UPLOADS_DIR,
  getMissingEmailEnvVars,
  isCloudinaryConfigured,
  isOriginAllowed,
  validateDatabaseUrl,
} from './config/env';
import { cleanupExpiredSessions, initializeDatabase, pool } from './database/db';
import { initializeSocketIO } from './socket/socketManager';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/authRoutes';
import postsRoutes from './routes/postsRoutes';
import commentsRoutes from './routes/commentsRoutes';
import usersRoutes from './routes/usersRoutes';
import notificationsRoutes from './routes/notificationsRoutes';
import channelsRoutes from './routes/channelsRoutes';
import messagesRoutes from './routes/messagesRoutes';

const app = express();
app.set('trust proxy', 1);
const httpServer = http.createServer(app);

initializeSocketIO(httpServer);

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    callback(null, isOriginAllowed(origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors(corsOptions));

// Configure Helmet for cross-origin frontend image loading
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    originAgentCluster: false,
  })
);

app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Serve locally stored uploaded images
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '7d',
    fallthrough: true,
  })
);

// Public health endpoints
app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok', app: 'Meshly' });
});

app.get('/api/health/db', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', app: 'Meshly', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', app: 'Meshly', database: 'unavailable' });
  }
});

// Core REST API routes
app.use('/api/auth', authRoutes);
app.use('/api/posts', postsRoutes);
app.use('/api/comments', commentsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/channels', channelsRoutes);
app.use('/api/messages', messagesRoutes);

// API 404 handler (logs method and path for diagnosing client/server route mismatches)
app.use('/api', (req, res) => {
  console.warn(`[API 404] ${req.method} ${req.originalUrl}`);
  res.status(404).json({ error: 'The requested action is not available.', code: 'NOT_FOUND' });
});

// Serve built React frontend in production / same-origin LAN mode
if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      next();
      return;
    }
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

app.use(errorHandler);

const cleanupTimer = setInterval(() => {
  void cleanupExpiredSessions().catch((err) => {
    console.error('[DB] Session cleanup failed:', err);
  });
}, 60 * 60 * 1000);
cleanupTimer.unref();

async function bootstrap(): Promise<void> {
  await initializeDatabase();

  httpServer.listen(PORT, HOST, () => {
    const missingEnv = getMissingEmailEnvVars();
    const dbSummary = validateDatabaseUrl('DATABASE_URL', DATABASE_URL);
    console.log('\n====================================================');
    console.log('  Meshly — Bring what matters together.');
    console.log('====================================================');
    console.log(`  Env file      : ${LOADED_ENV_PATH ?? 'Not found (.env missing)'}`);
    console.log(
      `  Database      : ${
        dbSummary.ok
          ? `${dbSummary.value.protocol}://${dbSummary.value.hostname}`
          : 'INVALID / MISSING DATABASE_URL'
      }`
    );
    console.log(`  CLIENT_URL    : ${CLIENT_URL || 'Not set (local dev origins only)'}`);
    console.log(`  COOKIE_DOMAIN : ${COOKIE_DOMAIN || 'Not set (host-only cookie)'}`);
    console.log(`  Media storage : ${isCloudinaryConfigured ? 'Cloudinary (persistent)' : 'Local disk fallback'}`);
    console.log(`  CORS origins  : ${ALLOWED_ORIGINS.join(', ')}`);
    if (missingEnv.length > 0) {
      console.warn(`  [WARN] Missing or placeholder email env vars: ${missingEnv.join(', ')}`);
    }
    console.log(`  Listening on  : http://localhost:${PORT}`);
    console.log('====================================================\n');
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Meshly server:', err);
  process.exit(1);
});
