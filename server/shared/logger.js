import pino from 'pino';

/**
 * One structured JSON logger per service. Set LOG_PRETTY=true locally for
 * human-readable output (requires `pino-pretty`, which is optional).
 */
export const createLogger = (service, { level = process.env.LOG_LEVEL || 'info' } = {}) =>
  pino({
    name: service,
    level,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'headers.cookie',
        '*.token',
        // Bring-your-own-key secrets must never reach a log line.
        '*.apiKey',
        'llm.apiKey',
        'llm.keys',
        'keys.*',
      ],
      censor: '[redacted]',
    },
    ...(process.env.LOG_PRETTY === 'true' && {
      transport: { target: 'pino-pretty', options: { colorize: true } },
    }),
  });
