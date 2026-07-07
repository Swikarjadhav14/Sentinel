type LogMeta = Record<string, unknown>;

function timestamp(): string {
  return new Date().toISOString();
}

function format(level: string, service: string, message: string, meta?: LogMeta): string {
  const metaStr = meta ? ` ${JSON.stringify(meta)}` : '';
  return `[${timestamp()}] [${level}] [${service}] ${message}${metaStr}`;
}

export function createLogger(service: string) {
  return {
    info(message: string, meta?: LogMeta) {
      console.log(format('INFO', service, message, meta));
    },
    warn(message: string, meta?: LogMeta) {
      console.warn(format('WARN', service, message, meta));
    },
    error(message: string, meta?: LogMeta) {
      console.error(format('ERROR', service, message, meta));
    },
  };
}

export type Logger = ReturnType<typeof createLogger>;
