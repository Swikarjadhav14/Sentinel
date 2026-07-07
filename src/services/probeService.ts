import axios from 'axios';
import { performance } from 'node:perf_hooks';
import { env } from '../config/env';

export interface ProbeResult {
  success: boolean;
  statusCode: number | null;
  latencyMs: number;
  errorMessage: string | null;
}

/**
 * Performs a single HTTP GET against the target URL and measures wall-clock
 * latency. A 2xx/3xx response is considered UP; anything else (4xx/5xx,
 * timeout, DNS failure, connection refused, TLS error) is DOWN, with the
 * failure reason captured in errorMessage.
 */
export async function probeUrl(url: string): Promise<ProbeResult> {
  const start = performance.now();
  try {
    const response = await axios.get(url, {
      timeout: env.probeTimeoutMs,
      validateStatus: () => true, // we classify status codes ourselves below
      maxRedirects: 5,
      headers: {
        'User-Agent': 'UptimeMonitor/1.0 (+https://github.com/)',
      },
    });

    const latencyMs = Math.round(performance.now() - start);
    const success = response.status >= 200 && response.status < 400;

    return {
      success,
      statusCode: response.status,
      latencyMs,
      errorMessage: success ? null : `Unexpected HTTP status ${response.status}`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const message = axios.isAxiosError(err)
      ? err.code === 'ECONNABORTED'
        ? `Request timed out after ${env.probeTimeoutMs}ms`
        : err.message
      : (err as Error).message;

    return {
      success: false,
      statusCode: null,
      latencyMs,
      errorMessage: message,
    };
  }
}
