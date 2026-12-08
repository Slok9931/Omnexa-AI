import Redis from 'ioredis';

/**
 * Creates a Redis client that logs instead of crashing on connection errors.
 * Without an 'error' listener ioredis would surface them as unhandled events.
 */
export const createRedis = (url, logger) => {
  const client = new Redis(url, { maxRetriesPerRequest: 3 });
  client.on('connect', () => logger?.info('Connected to Redis'));
  client.on('error', (error) => logger?.error({ err: error }, 'Redis error'));
  return client;
};
