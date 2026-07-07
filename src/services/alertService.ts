import axios from 'axios';
import { env } from '../config/env';
import { createLogger } from '../lib/logger';

const logger = createLogger('alert-service');

export type AlertType = 'DOWN' | 'RECOVERY';

export interface AlertPayload {
  monitorId: string;
  url: string;
  type: AlertType;
  consecutiveFailures: number;
  errorMessage: string | null;
}

/**
 * Fires an alert for a debounced status transition (see the flapping
 * prevention logic in worker.ts - this is only called once the monitor's
 * global status actually flips, not on every individual failed ping).
 * Posts to a Slack-compatible incoming webhook if ALERT_WEBHOOK_URL is set;
 * always logs locally regardless, so alerting failures never mask the event.
 */
export async function sendAlert(payload: AlertPayload): Promise<void> {
  const { monitorId, url, type, consecutiveFailures, errorMessage } = payload;

  const text =
    type === 'DOWN'
      ? `🔴 *DOWN*: ${url} failed ${consecutiveFailures} consecutive checks. Last error: ${errorMessage ?? 'unknown'}`
      : `✅ *RECOVERED*: ${url} is back UP.`;

  logger.warn(`Alert triggered: ${type}`, { monitorId, url, consecutiveFailures });

  if (!env.alertWebhookUrl) {
    return;
  }

  try {
    await axios.post(
      env.alertWebhookUrl,
      { text },
      { timeout: 5000 }
    );
  } catch (err) {
    logger.error('Failed to deliver alert webhook', {
      monitorId,
      error: (err as Error).message,
    });
  }
}
