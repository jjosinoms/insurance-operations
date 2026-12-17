import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import type { PrismaClient } from '@prisma/client';
import { config } from './config';
import { createRoutes } from './http/routes';
import { errorHandler, notFound } from './http/errors';
import type { JobProducer } from './queue/producer';

export function createApp(db: PrismaClient, producer: JobProducer) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin, credentials: false }));
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'insurance-operations-api' }));

  // Limite mais rígido no login contra força bruta.
  app.use(
    '/api/auth/login',
    rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }),
  );
  app.use(
    '/api',
    rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false }),
  );

  app.use('/api', createRoutes(db, producer));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
