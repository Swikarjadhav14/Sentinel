import dotenv from 'dotenv';

dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: optionalInt('PORT', 3000),

  databaseUrl: required('DATABASE_URL'),

  // Managed Redis (Render, Upstash, etc.) is typically exposed as a single
  // connection string; local dev via docker-compose uses discrete host/port.
  redisUrl: process.env.REDIS_URL || null,
  redisHost: process.env.REDIS_HOST || '127.0.0.1',
  redisPort: optionalInt('REDIS_PORT', 6379),

  failureThreshold: optionalInt('FAILURE_THRESHOLD', 3),
  schedulerTickMs: optionalInt('SCHEDULER_TICK_MS', 5000),
  probeTimeoutMs: optionalInt('PROBE_TIMEOUT_MS', 10000),

  alertWebhookUrl: process.env.ALERT_WEBHOOK_URL || null,
};
