import { tooManyRequests } from '../errors.js';

/**
 * Fixed-window rate limiter backed by Redis, so limits hold across several
 * gateway instances. Fails open: a Redis outage must not take the API down.
 *
 * @param {object}   options
 * @param {object}   options.redis          ioredis-compatible client (incr/expire/ttl)
 * @param {string}   options.prefix         namespace for the counter keys
 * @param {number}   options.windowSeconds  window length
 * @param {number}   options.max            requests allowed per window
 * @param {(req) => string} options.keyFn   who is being limited (user id, IP, ...)
 */
export const createRateLimiter = ({ redis, prefix, windowSeconds, max, keyFn, logger }) => {
  return async (req, res, next) => {
    let state;
    try {
      const key = `ratelimit:${prefix}:${keyFn(req)}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, windowSeconds);
      let ttl = await redis.ttl(key);
      if (ttl < 0) {
        await redis.expire(key, windowSeconds);
        ttl = windowSeconds;
      }
      state = { count, ttl };
    } catch (error) {
      logger?.warn({ err: error }, 'rate limiter unavailable, allowing request');
      return next();
    }

    res.set({
      'X-RateLimit-Limit': String(max),
      'X-RateLimit-Remaining': String(Math.max(0, max - state.count)),
      'X-RateLimit-Reset': String(state.ttl),
    });
    if (state.count > max) {
      res.set('Retry-After', String(state.ttl));
      return next(
        tooManyRequests(`Rate limit reached. Try again in ${state.ttl} seconds.`, {
          details: { retryAfterSeconds: state.ttl },
        }),
      );
    }
    return next();
  };
};
