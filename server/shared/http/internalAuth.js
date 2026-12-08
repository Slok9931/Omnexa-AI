import { timingSafeEqual } from 'node:crypto';
import { unauthorized } from '../errors.js';

export const INTERNAL_KEY_HEADER = 'x-internal-key';
export const USER_ID_HEADER = 'x-user-id';

/**
 * Only lets service-to-service calls through. The gateway (and other
 * services) attach INTERNAL_API_KEY; browsers never see it. When no key is
 * configured (local development) the check is skipped.
 */
export const requireInternalKey = (expected) => (req, _res, next) => {
  if (!expected) return next();
  const received = Buffer.from(req.get(INTERNAL_KEY_HEADER) ?? '');
  const wanted = Buffer.from(expected);
  if (received.length !== wanted.length || !timingSafeEqual(received, wanted)) {
    return next(unauthorized('Invalid internal API key', { code: 'INVALID_INTERNAL_KEY' }));
  }
  return next();
};

/** Reads the user id the gateway authenticated and forwarded. */
export const identifyUser = (req, _res, next) => {
  const userId = req.get(USER_ID_HEADER);
  if (!userId) return next(unauthorized('Unauthorized: user ID not found'));
  req.userId = userId;
  return next();
};
