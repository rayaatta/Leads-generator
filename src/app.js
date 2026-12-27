import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfigStatus, env } from './config/environment.js';
import { getDefaultStore } from './database/json-store.js';
import { SCORE_WEIGHTS } from './services/leads/scoring-service.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import authRoutes from './routes/auth.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import discoveryRoutes from './routes/discovery.routes.js';
import discoveryPresetsRoutes from './routes/discovery-presets.routes.js';
import savedSearchesRoutes from './routes/saved-searches.routes.js';
import leadsRoutes from './routes/leads.routes.js';
import intelligenceRoutes from './routes/intelligence.routes.js';
import activitiesRoutes from './routes/activities.routes.js';
import followUpsRoutes from './routes/follow-ups.routes.js';
import icpRoutes from './routes/icp.routes.js';
import importsRoutes from './routes/imports.routes.js';
import storageRoutes from './routes/storage.routes.js';
import captureRoutes from './routes/capture.routes.js';
import signalsRoutes from './routes/signals.routes.js';
import agentRunsRoutes from './routes/agent-runs.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

/**
 * Build the Express app.
 * `store` can be injected in tests (an isolated temporary JSON file store).
 * `authMiddleware` can also be injected in tests (with a clearly-marked fake
 * store); production always uses the real local-session check.
 */
export function createApp({
  store = getDefaultStore(),
  authMiddleware = requireAuth,
  enableRateLimit = env.nodeEnv !== 'test',
  rateLimits = {},
} = {}) {
  const limits = {
    auth: { windowMs: 15 * 60 * 1000, limit: 40, ...(rateLimits.auth || {}) },
    api: { windowMs: 15 * 60 * 1000, limit: 900, ...(rateLimits.api || {}) },
    // Paid external API (Google Places): keep a tighter per-window budget.
    discovery: { windowMs: 15 * 60 * 1000, limit: 60, ...(rateLimits.discovery || {}) },
    // Quick-Capture can fetch a public URL; cap fetches per window.
    capture: { windowMs: 15 * 60 * 1000, limit: 60, ...(rateLimits.capture || {}) },
    // Agent runs fan out to multiple sources; keep manual triggers bounded.
    agentRun: { windowMs: 15 * 60 * 1000, limit: 20, ...(rateLimits.agentRun || {}) },
  };
  const app = express();
  app.disable('x-powered-by');
  app.locals.store = store;

  // Security headers. CSP allows only same-origin scripts; inline styles are
  // permitted because the UI sets dynamic widths for progress bars.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  // Make the active JSON store available to every request (auth routes need it
  // before authentication; protected routes also get it via requireAuth).
  app.use((req, _res, next) => {
    req.store = store;
    next();
  });

  // Rate limiting: stricter on auth endpoints, general limit on API.
  if (enableRateLimit) {
    const authLimiter = rateLimit({
      ...limits.auth,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a few minutes and try again.' } },
    });
    const apiLimiter = rateLimit({
      ...limits.api,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again.' } },
    });
    const discoveryLimiter = rateLimit({
      ...limits.discovery,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many discovery searches. Please wait a few minutes and try again.' } },
    });
    const captureLimiter = rateLimit({
      ...limits.capture,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many captures. Please wait a few minutes and try again.' } },
    });
    const agentRunLimiter = rateLimit({
      ...limits.agentRun,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many agent runs. Please wait a few minutes and try again.' } },
    });
    app.use('/api/auth', authLimiter);
    app.use('/api/discovery/search', discoveryLimiter);
    app.use('/api/capture', captureLimiter);
    app.use('/api/agent-runs/run-now', agentRunLimiter);
    app.use('/api', apiLimiter);
  }

  // Static frontend files (no directory listing, no dotfiles).
  app.use(express.static(PUBLIC_DIR, { dotfiles: 'ignore', index: 'index.html', extensions: false }));
  app.get('/', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

  // Public health + config status (never exposes secrets).
  app.get('/api/health', (_req, res) => {
    res.json({
      data: {
        status: 'ok',
        time: new Date().toISOString(),
        config: getConfigStatus(),
        scoring_weights: SCORE_WEIGHTS,
      },
    });
  });

  app.use('/api/auth', authRoutes);

  // All application APIs require a valid local session and enforce ownership.
  app.use('/api/dashboard', authMiddleware, dashboardRoutes);
  app.use('/api/discovery/presets', authMiddleware, discoveryPresetsRoutes);
  app.use('/api/discovery/searches', authMiddleware, savedSearchesRoutes);
  app.use('/api/discovery', authMiddleware, discoveryRoutes);
  app.use('/api/intelligence', authMiddleware, intelligenceRoutes);
  app.use('/api/leads/:id/activities', authMiddleware, activitiesRoutes);
  app.use('/api/leads', authMiddleware, leadsRoutes);
  app.use('/api/follow-ups', authMiddleware, followUpsRoutes);
  app.use('/api/icp', authMiddleware, icpRoutes);
  app.use('/api/imports', authMiddleware, importsRoutes);
  app.use('/api/storage', authMiddleware, storageRoutes);
  app.use('/api/capture', authMiddleware, captureRoutes);
  app.use('/api/signals', authMiddleware, signalsRoutes);
  app.use('/api/agent-runs', authMiddleware, agentRunsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
