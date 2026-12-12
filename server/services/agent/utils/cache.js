/**
 * A small JSON cache on Redis with a TTL. It fails open: a Redis problem means a
 * cache miss, never a failed request.
 */
export const createJsonCache = ({ redis, ttlSeconds, logger }) => ({
  ttlSeconds,
  get: async (key) => {
    try {
      const raw = await redis.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      logger?.warn({ err: error }, 'cache read failed');
      return null;
    }
  },
  set: async (key, value) => {
    try {
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      logger?.warn({ err: error }, 'cache write failed');
    }
  },
});
