import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { requireAuth, sameOriginGuard } from './auth';
import { errorHandler, HttpError } from './http';
import { sseHandler } from './realtime';
import { authRouter } from './routes/auth';
import { expensesRouter } from './routes/expenses';
import { attachmentsRouter } from './routes/attachments';
import { settlementsRouter } from './routes/settlements';
import { categoriesRouter } from './routes/categories';
import { insightsRouter } from './routes/insights';
import { exportsRouter } from './routes/exports';
import { CLIENT_DIST, TRUST_PROXY } from './config';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (TRUST_PROXY) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          frameSrc: ["'self'"],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '200kb' }));

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(sameOriginGuard);
  api.get('/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  api.use(authRouter);
  api.get('/events', requireAuth, sseHandler);
  api.use('/expenses', requireAuth, expensesRouter);
  api.use('/attachments', requireAuth, attachmentsRouter);
  api.use('/settlements', requireAuth, settlementsRouter);
  api.use('/categories', requireAuth, categoriesRouter);
  api.use('/export', requireAuth, exportsRouter);
  api.use(requireAuth, insightsRouter);
  api.use((_req, _res, next) => next(new HttpError(404, 'API route not found')));
  app.use('/api', api);

  // Production: serve the built React app.
  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1y', immutable: true }));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
