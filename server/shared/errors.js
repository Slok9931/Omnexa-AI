/** An error that is safe to show to the client: it carries an HTTP status. */
export class AppError extends Error {
  constructor(status, message, { code, details, cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code ?? `HTTP_${status}`;
    this.details = details;
  }
}

export const badRequest = (message = 'Bad request', options) =>
  new AppError(400, message, { code: 'BAD_REQUEST', ...options });
export const unauthorized = (message = 'Unauthorized', options) =>
  new AppError(401, message, { code: 'UNAUTHORIZED', ...options });
export const forbidden = (message = 'Forbidden', options) =>
  new AppError(403, message, { code: 'FORBIDDEN', ...options });
export const notFound = (message = 'Not found', options) =>
  new AppError(404, message, { code: 'NOT_FOUND', ...options });
export const tooManyRequests = (message = 'Too many requests', options) =>
  new AppError(429, message, { code: 'RATE_LIMITED', ...options });
export const badGateway = (message = 'Upstream service failed', options) =>
  new AppError(502, message, { code: 'UPSTREAM_FAILED', ...options });
