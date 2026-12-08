import { randomUUID } from 'node:crypto';

const REQUEST_ID_HEADER = 'x-request-id';

/** Reuses an incoming request id (so a trace spans services) or mints one. */
export const requestId = () => (req, res, next) => {
  req.id = req.get(REQUEST_ID_HEADER) || randomUUID();
  res.setHeader(REQUEST_ID_HEADER, req.id);
  next();
};

/** One structured log line per finished request. */
export const requestLogger = (logger) => (req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    logger.info(
      {
        requestId: req.id,
        method: req.method,
        url: req.originalUrl,
        status: res.statusCode,
        durationMs: Math.round(durationMs),
      },
      'request completed',
    );
  });
  next();
};
