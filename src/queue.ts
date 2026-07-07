import { Queue, QueueEvents } from 'bullmq';
import { redis } from './lib/redis';

export const MONITOR_QUEUE_NAME = 'MonitorProbingQueue';

export interface MonitorJobData {
  monitorId: string;
  url: string;
}

export const monitorQueue = new Queue<MonitorJobData>(MONITOR_QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 1, // a failed HTTP probe is a valid result, not a job failure - retries would skew flapping detection
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 86400 },
  },
});

export const queueEvents = new QueueEvents(MONITOR_QUEUE_NAME, { connection: redis });
