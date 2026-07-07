import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';

export const monitorRoutes = Router();

const createMonitorSchema = z.object({
  url: z.string().url({ message: 'url must be a valid, fully-qualified URL' }),
  name: z.string().min(1).max(255).optional(),
  checkIntervalSeconds: z.number().int().min(10, 'minimum check interval is 10 seconds').max(86400).optional(),
});

const updateMonitorSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    checkIntervalSeconds: z.number().int().min(10).max(86400).optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'at least one field must be provided' });

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// POST /api/monitors - register a new target URL to watch
monitorRoutes.post(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = createMonitorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { url, name, checkIntervalSeconds } = parsed.data;

    const monitor = await prisma.monitor.create({
      data: {
        url,
        name,
        checkIntervalSeconds: checkIntervalSeconds ?? 60,
      },
    });

    res.status(201).json(monitor);
  })
);

// GET /api/monitors - list all monitors
monitorRoutes.get(
  '/',
  asyncHandler(async (_req, res) => {
    const monitors = await prisma.monitor.findMany({ orderBy: { createdAt: 'desc' } });
    res.json(monitors);
  })
);

// GET /api/monitors/:id - fetch a single monitor
monitorRoutes.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const monitor = await prisma.monitor.findUnique({ where: { id: req.params.id } });
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }
    res.json(monitor);
  })
);

// GET /api/monitors/:id/metrics - latest status, 24h avg latency, 24h uptime %
monitorRoutes.get(
  '/:id/metrics',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const monitor = await prisma.monitor.findUnique({ where: { id } });
    if (!monitor) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [latencyAgg, totalChecks24h, upChecks24h, latestLog] = await Promise.all([
      prisma.uptimeLog.aggregate({
        where: { monitorId: id, timestamp: { gte: since }, latencyMs: { not: null } },
        _avg: { latencyMs: true },
      }),
      prisma.uptimeLog.count({
        where: { monitorId: id, timestamp: { gte: since } },
      }),
      prisma.uptimeLog.count({
        where: { monitorId: id, timestamp: { gte: since }, status: 'UP' },
      }),
      prisma.uptimeLog.findFirst({
        where: { monitorId: id },
        orderBy: { timestamp: 'desc' },
      }),
    ]);

    const uptimePercentage24h = totalChecks24h > 0 ? (upChecks24h / totalChecks24h) * 100 : null;

    res.json({
      monitorId: monitor.id,
      url: monitor.url,
      currentStatus: monitor.status,
      lastChecked: monitor.lastChecked,
      consecutiveFailures: monitor.failureCount,
      last24h: {
        averageLatencyMs:
          latencyAgg._avg.latencyMs !== null ? Math.round(latencyAgg._avg.latencyMs) : null,
        uptimePercentage: uptimePercentage24h !== null ? Number(uptimePercentage24h.toFixed(2)) : null,
        totalChecks: totalChecks24h,
      },
      latestPing: latestLog
        ? {
            status: latestLog.status,
            latencyMs: latestLog.latencyMs,
            sslDaysRemaining: latestLog.sslDaysRemaining,
            errorMessage: latestLog.errorMessage,
            timestamp: latestLog.timestamp,
          }
        : null,
    });
  })
);

// PATCH /api/monitors/:id - update interval, active state, or name
monitorRoutes.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const parsed = updateMonitorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const existing = await prisma.monitor.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    const monitor = await prisma.monitor.update({
      where: { id: req.params.id },
      data: parsed.data,
    });

    res.json(monitor);
  })
);

// DELETE /api/monitors/:id - stop watching a target
monitorRoutes.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.monitor.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      res.status(404).json({ error: 'Monitor not found' });
      return;
    }

    await prisma.monitor.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
