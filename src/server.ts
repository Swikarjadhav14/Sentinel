import path from 'node:path';
import express, { Request, Response, NextFunction } from 'express';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { createLogger } from './lib/logger';
import { monitorRoutes } from './routes/monitorRoutes';

const logger = createLogger('server');
const app = express();

app.use(express.json());

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'degraded', reason: 'database unreachable' });
  }
});

app.use('/api/monitors', monitorRoutes);

// Static site - lives one level up from both src/ (ts-node-dev) and dist/ (compiled),
// so this path resolves correctly in dev and in production.
const publicDir = path.join(__dirname, '../public');
app.get('/dashboard', (_req, res) => res.sendFile(path.join(publicDir, 'dashboard.html')));
app.use(express.static(publicDir));

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
});

// Centralized error handler - all route handlers use asyncHandler to funnel
// rejected promises here instead of crashing the process.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  logger.error('Unhandled request error', { error: (err as Error).message, stack: (err as Error).stack });
  res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(env.port, () => {
  logger.info(`API server listening on port ${env.port}`);
});

async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down server gracefully`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
