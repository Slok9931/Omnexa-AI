import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { createAuthMiddleware } from './middleware/auth.js';
import { createDeveloperGuard } from './middleware/developerGuard.js';
import { createServiceProxy } from './proxy.js';
import { createRateLimiter } from '../../shared/http/rateLimit.js';
import { errorHandler, notFoundHandler } from '../../shared/http/errorHandler.js';
import { requestId, requestLogger } from '../../shared/http/requestContext.js';
import { healthRouter } from '../../shared/http/health.js';

/**
 * Builds the gateway. Dependencies are injected so tests can run it without
 * Redis or real downstream services.
 */
export const createApp = ({ config, redis, logger }) => {
  const app = express();
  const protect = createAuthMiddleware({ redis });
  const { isDeveloper, requireDeveloper } = createDeveloperGuard(config.DEVELOPER_EMAILS);
  const proxyTo = (target, targetPath = '') =>
    createServiceProxy({ target, targetPath, internalKey: config.INTERNAL_API_KEY, logger });

  const limit = (prefix, max, windowSeconds, keyFn) =>
    createRateLimiter({ redis, prefix, max, windowSeconds, keyFn, logger });

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestId());
  app.use(helmet());
  app.use(
    cors({
      origin: config.CLIENT_URL.split(',').map((origin) => origin.trim()),
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Retry-After'],
    }),
  );
  app.use(requestLogger(logger));
  app.use(cookieParser());

  app.use(healthRouter('gateway', { redis: () => redis.ping() }));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Gateway!' }));

  // The auth service's /internal routes hand decrypted API keys to the agent. The
  // public /auth proxy would forward them with the internal key attached, so they
  // are walled off here; services reach them directly, never through the gateway.
  app.use('/auth/internal', (_req, res) => res.sendStatus(404));

  // Public: sign-in / sign-out, throttled per IP against brute force.
  app.use(
    '/auth',
    limit(
      'auth',
      config.AUTH_RATE_LIMIT_MAX,
      config.AUTH_RATE_LIMIT_WINDOW_SECONDS,
      (req) => req.ip,
    ),
    proxyTo(config.AUTH_SERVICE_URL),
  );

  // Private: everything below needs a valid session.
  app.get('/me', protect, (req, res) => {
    const { userId, ...profile } = req.user;
    res.json({ _id: userId, ...profile });
  });
  app.use(
    '/preferences/llm/test',
    protect,
    limit(
      'llm-test',
      config.LLM_TEST_RATE_LIMIT_MAX ?? 10,
      config.LLM_TEST_RATE_LIMIT_WINDOW_SECONDS ?? 600,
      (req) => req.user.userId,
    ),
  );
  app.use('/preferences', protect, proxyTo(config.AUTH_SERVICE_URL, '/preferences'));
  app.use('/chat', protect, proxyTo(config.CHAT_SERVICE_URL));
  // Developer page: only allow-listed emails, and not subject to the chat request limiter.
  app.get('/agent/dev/access', protect, (req, res) => res.json({ allowed: isDeveloper(req.user) }));
  app.use('/agent/dev', protect, requireDeveloper, proxyTo(config.AGENT_SERVICE_URL, '/dev'));
  // The usage page is read-only and polled by the UI, so it skips the chat request limiter.
  app.use('/agent/usage', protect, proxyTo(config.AGENT_SERVICE_URL, '/usage'));
  app.use(
    '/agent',
    protect,
    limit(
      'agent',
      config.AGENT_RATE_LIMIT_MAX,
      config.AGENT_RATE_LIMIT_WINDOW_SECONDS,
      (req) => req.user.userId,
    ),
    proxyTo(config.AGENT_SERVICE_URL),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
