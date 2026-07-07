import tls from 'node:tls';
import { createLogger } from '../lib/logger';

const logger = createLogger('ssl-service');

const SSL_CHECK_TIMEOUT_MS = 5000;

/**
 * Opens a raw TLS socket to the target host and reads the peer certificate's
 * expiry to compute days remaining. Returns null for non-HTTPS URLs or when
 * the handshake/lookup fails for any reason (host down, self-signed cert
 * chain issues, etc.) - SSL health is best-effort and must never fail a probe.
 */
export function getSslDaysRemaining(rawUrl: string): Promise<number | null> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      resolve(null);
      return;
    }

    if (parsed.protocol !== 'https:') {
      resolve(null);
      return;
    }

    const port = parsed.port ? Number.parseInt(parsed.port, 10) : 443;
    let settled = false;

    const socket = tls.connect(
      {
        host: parsed.hostname,
        port,
        servername: parsed.hostname,
        timeout: SSL_CHECK_TIMEOUT_MS,
        // We only want to read the certificate's validity window, not
        // enforce trust chain validation here - a self-signed/expired cert
        // on the target is exactly the kind of thing this monitor should
        // surface via sslDaysRemaining, not throw away.
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_to) {
            resolve(null);
          } else {
            const validToMs = new Date(cert.valid_to).getTime();
            const daysRemaining = Math.floor((validToMs - Date.now()) / (1000 * 60 * 60 * 24));
            resolve(daysRemaining);
          }
        } catch (err) {
          logger.warn('Failed reading peer certificate', { url: rawUrl, error: (err as Error).message });
          resolve(null);
        } finally {
          settled = true;
          socket.end();
        }
      }
    );

    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        logger.warn('TLS socket error during SSL check', { url: rawUrl, error: err.message });
        resolve(null);
      }
    });

    socket.on('timeout', () => {
      if (!settled) {
        settled = true;
        socket.destroy();
        resolve(null);
      }
    });
  });
}
