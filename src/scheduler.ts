import cron from 'node-cron';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';
import { monitorQueue } from './queue';
import { createLogger } from './lib/logger';
import { env } from './config/env';

const logger = createLogger('scheduler');

function schedulerLockKey(monitorId: string): string {
  return `scheduler:lock:${monitorId}`;
}

/**
 * Ticks every SCHEDULER_TICK_MS and enqueues exactly one BullMQ job for each
 * active monitor that is due for a check, i.e. it has never been checked or
 * (now - lastChecked) >= checkIntervalSeconds. This lets every monitor run on
 * its own per-row interval without needing a separate BullMQ repeatable job
 * (and its own cron schedule) per monitor.
 *
 * A short-lived Redis lock (SET NX EX) keyed per monitor prevents the tick
 * from re-enqueueing the same monitor again before its previous job has had
 * a chance to run and update lastChecked - important because the tick
 * interval is typically much shorter than most monitors' check intervals.
 */
interface DueMonitorRow {
  id: string;
  url: string;
  checkIntervalSeconds: number;
}

async function tick(): Promise<void> {
  // Per-row interval comparison (lastChecked + checkIntervalSeconds <= now())
  // can't be expressed with Prisma's query builder since the threshold
  // differs per row, so we drop to a raw parameterized query. This also lets
  // Postgres do the filtering with the (active, lastChecked) index instead of
  // pulling every active monitor into Node on each tick.
  const toEnqueue = await prisma.$queryRaw<DueMonitorRow[]>`
    SELECT id, url, "checkIntervalSeconds"
    FROM "Monitor"
    WHERE active = true
      AND (
        "lastChecked" IS NULL
        OR "lastChecked" <= NOW() - ("checkIntervalSeconds" * INTERVAL '1 second')
      )
  `;

  if (toEnqueue.length === 0) {
    return;
  }

  const now = Date.now();

  await Promise.all(
    toEnqueue.map(async (monitor) => {
      const lockKey = schedulerLockKey(monitor.id);
      // NX: only one tick wins the lock; EX: auto-expires so a crashed worker
      // can never permanently strand a monitor in "locked" state.
      const acquired = await redis.set(lockKey, '1', 'EX', monitor.checkIntervalSeconds, 'NX');
      if (!acquired) {
        return; // already queued/running for this interval window
      }

      try {
        await monitorQueue.add(
          'probe',
          { monitorId: monitor.id, url: monitor.url },
          { jobId: `${monitor.id}-${now}` }
        );
        logger.info('Enqueued monitor check', { monitorId: monitor.id, url: monitor.url });
      } catch (err) {
        // Release the lock on enqueue failure so the next tick can retry.
        await redis.del(lockKey);
        logger.error('Failed to enqueue monitor check', {
          monitorId: monitor.id,
          error: (err as Error).message,
        });
      }
    })
  );
}

const tickIntervalCronExpr = `*/${Math.max(1, Math.round(env.schedulerTickMs / 1000))} * * * * *`;

logger.info('Scheduler started', {
  tickIntervalMs: env.schedulerTickMs,
  cronExpression: tickIntervalCronExpr,
});

const task = cron.schedule(tickIntervalCronExpr, () => {
  tick().catch((err) => {
    logger.error('Scheduler tick failed', { error: (err as Error).message });
  });
});

async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down scheduler gracefully`);
  task.stop();
  await prisma.$disconnect();
  await redis.quit();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
