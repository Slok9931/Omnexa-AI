import { ZodError } from 'zod';
import { AppError } from '../errors.js';

/** Maps any thrown value to `{ status, code, message, details }`. */
export const normalizeError = (error, { exposeInternals = false } = {}) => {
  if (error instanceof AppError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }
  if (error instanceof ZodError) {
    return {
      status: 400,
      code: 'VALIDATION_FAILED',
      message: error.issues[0]
        ? `${error.issues[0].path.join('.') || 'request'}: ${error.issues[0].message}`
        : 'Invalid request',
      details: error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
    };
  }
  if (error?.type === 'entity.parse.failed') {
    return { status: 400, code: 'INVALID_JSON', message: 'Request body is not valid JSON' };
  }
  if (error?.type === 'entity.too.large') {
    return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' };
  }
  if (error?.name === 'MulterError') {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return {
      status: tooLarge ? 413 : 400,
      code: tooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
      message: tooLarge ? 'That file is too large.' : 'The upload could not be processed.',
    };
  }
  if (error?.name === 'CastError') {
    return { status: 400, code: 'INVALID_ID', message: 'Invalid identifier' };
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: exposeInternals && error?.message ? error.message : 'Internal server error',
  };
};

export const notFoundHandler = (req, _res, next) =>
  next(
    new AppError(404, `Route not found: ${req.method} ${req.path}`, { code: 'ROUTE_NOT_FOUND' }),
  );

/** Terminal Express error middleware. Never leaks stack traces. */
export const errorHandler =
  (logger, { exposeInternals = false } = {}) =>
  (error, req, res, _next) => {
    const { status, code, message, details } = normalizeError(error, { exposeInternals });
    const log = status >= 500 ? logger.error.bind(logger) : logger.warn.bind(logger);
    log({ err: error, requestId: req.id, status, code }, message);

    // A streaming response already started; all we can do is end it.
    if (res.headersSent) return res.end();
    return res
      .status(status)
      .json({ message, code, requestId: req.id, ...(details && { details }) });
  };
