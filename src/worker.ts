import { Worker, Job } from 'bullmq';
import { MonitorStatus } from '@prisma/client';
import { redis } from './lib/redis';
import { prisma } from './lib/prisma';
import { createLogger } from './lib/logger';
import { env } from './config/env';
import { MONITOR_QUEUE_NAME, MonitorJobData } from './queue';
import { probeUrl } from './services/probeService';
import { getSslDaysRemaining } from './services/sslService';
import { sendAlert } from './services/alertService';

const logger = createLogger('worker');

function failureCounterKey(monitorId: string): string {
  return `monitor:failcount:${monitorId}`;
}

/**
 * Flapping prevention: a single failed ping should not immediately flip a
 * monitor to DOWN and page someone - transient blips (a dropped packet, a
 * momentary GC pause on the target) are normal. We keep a per-monitor
 * consecutive-failure counter in Redis (fast, atomic INCR) and only escalate
 * the monitor's *global* status to DOWN, and fire an alert, once that counter
 * reaches FAILURE_THRESHOLD. Every individual ping result is still recorded
 * verbatim in UptimeLog so no granularity is lost for the metrics/uptime%
 * calculations - only the debounced Monitor.status and alerting are gated.
 */
async function processMonitorCheck(job: Job<MonitorJobData>): Promise<void> {
  const { monitorId, url } = job.data;

  const monitor = await prisma.monitor.findUnique({ where: { id: monitorId } });
  if (!monitor) {
    logger.warn('Monitor no longer exists, skipping check', { monitorId });
    return;
  }
  if (!monitor.active) {
    logger.info('Monitor is inactive, skipping check', { monitorId });
    return;
  }

  const [probeResult, sslDaysRemaining] = await Promise.all([
    probeUrl(url),
    getSslDaysRemaining(url),
  ]);

  const rawStatus: MonitorStatus = probeResult.success ? 'UP' : 'DOWN';
  const counterKey = failureCounterKey(monitorId);

  // Always persist the raw ping outcome - this is the source of truth for
  // latency graphs, SSL expiry tracking, and the uptime % calculation.
  await prisma.uptimeLog.create({
    data: {
      monitorId,
      status: rawStatus,
      latencyMs: probeResult.latencyMs,
      sslDaysRemaining,
      errorMessage: probeResult.errorMessage,
    },
  });

  if (probeResult.success) {
    await redis.del(counterKey);

    const wasDown = monitor.status === 'DOWN';
    await prisma.monitor.update({
      where: { id: monitorId },
      data: {
        status: 'UP',
        failureCount: 0,
        lastChecked: new Date(),
      },
    });

    if (wasDown) {
      await sendAlert({
        monitorId,
        url,
        type: 'RECOVERY',
        consecutiveFailures: 0,
        errorMessage: null,
      });
    }

    logger.info('Probe succeeded', { monitorId, url, latencyMs: probeResult.latencyMs });
    return;
  }

  // Failure path: bump the consecutive-failure counter atomically.
  const consecutiveFailures = await redis.incr(counterKey);
  // Safety-net TTL so a counter for a monitor that later gets fixed/removed
  // doesn't linger in Redis forever; well above any realistic check interval.
  await redis.expire(counterKey, 60 * 60 * 24);

  const shouldEscalateToDown = consecutiveFailures >= env.failureThreshold;
  const wasAlreadyDown = monitor.status === 'DOWN';

  await prisma.monitor.update({
    where: { id: monitorId },
    data: {
      status: shouldEscalateToDown ? 'DOWN' : monitor.status,
      failureCount: consecutiveFailures,
      lastChecked: new Date(),
    },
  });

  logger.warn('Probe failed', {
    monitorId,
    url,
    consecutiveFailures,
    threshold: env.failureThreshold,
    error: probeResult.errorMessage,
  });

  if (shouldEscalateToDown && !wasAlreadyDown) {
    await sendAlert({
      monitorId,
      url,
      type: 'DOWN',
      consecutiveFailures,
      errorMessage: probeResult.errorMessage,
    });
  }
}

const worker = new Worker<MonitorJobData>(MONITOR_QUEUE_NAME, processMonitorCheck, {
  connection: redis,
  concurrency: 20,
});

worker.on('completed', (job) => {
  logger.info('Job completed', { jobId: job.id, monitorId: job.data.monitorId });
});

worker.on('failed', (job, err) => {
  logger.error('Job threw an unexpected error', {
    jobId: job?.id,
    monitorId: job?.data.monitorId,
    error: err.message,
  });
});

logger.info('Worker started, listening for monitor probe jobs');

async function shutdown(signal: string): Promise<void> {
  logger.info(`Received ${signal}, shutting down worker gracefully`);
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
