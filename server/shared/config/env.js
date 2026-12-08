import { z } from 'zod';

/** Variables every service understands. */
const baseShape = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  /** Shared secret that proves a request came from another Omnexa service. */
  INTERNAL_API_KEY: z.string().min(16, 'must be at least 16 characters').optional(),
};

/** `"true"` / `"false"` strings from .env files to real booleans. */
export const booleanFlag = (fallback = false) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true');

export const positiveInt = (fallback) => z.coerce.number().int().positive().default(fallback);

/**
 * Validates environment variables once, at boot, and returns a frozen object.
 * Failing fast with a readable list beats a cryptic crash on the first request.
 */
export const loadEnv = (shape, { service = 'service', source = process.env } = {}) => {
  const result = z.object({ ...baseShape, ...shape }).safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration for ${service}:\n${details}`);
  }

  const env = result.data;
  if (env.NODE_ENV === 'production' && !env.INTERNAL_API_KEY) {
    throw new Error(
      `Invalid environment configuration for ${service}:\n  - INTERNAL_API_KEY: required in production`,
    );
  }
  return Object.freeze(env);
};
