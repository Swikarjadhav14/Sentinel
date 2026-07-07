import IORedis from 'ioredis';
import { env } from '../config/env';

// Single shared ioredis connection. BullMQ requires maxRetriesPerRequest: null
// on any connection it manages (Queue, Worker, QueueEvents); we reuse the same
// setting here since this connection is also used directly for the flapping
// prevention counters and scheduler locks.
export const redis = env.redisUrl
  ? new IORedis(env.redisUrl, { maxRetriesPerRequest: null })
  : new IORedis({ host: env.redisHost, port: env.redisPort, maxRetriesPerRequest: null });

redis.on('error', (err) => {
  console.error(`[redis] connection error: ${err.message}`);
});
