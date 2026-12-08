import { SESSION_COOKIE, sessionKey } from '../../../shared/session.js';
import { unauthorized } from '../../../shared/errors.js';

/**
 * Resolves the `sessionId` cookie to a user via Redis and exposes it as
 * `req.user`. Missing or unknown sessions are 401 (previously 400).
 */
export const createAuthMiddleware =
  ({ redis }) =>
  async (req, _res, next) => {
    const sessionId = req.cookies?.[SESSION_COOKIE];
    if (!sessionId) return next(unauthorized('Unauthorized: no session found'));

    const raw = await redis.get(sessionKey(sessionId));
    if (!raw) return next(unauthorized('Unauthorized: session expired or invalid'));

    try {
      req.user = JSON.parse(raw);
    } catch {
      return next(unauthorized('Unauthorized: corrupted session'));
    }
    return next();
  };
