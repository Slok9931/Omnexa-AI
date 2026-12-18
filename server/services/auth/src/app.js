import express from 'express';
import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { z } from 'zod';
import { createAuthController } from './controllers/auth.controller.js';
import { createPreferencesController } from './controllers/preferences.controller.js';
import { createLlmController } from './controllers/llm.controller.js';
import { createKeyVault } from './llmVault.js';
import { checkProviderKey } from './llmProviders.js';
import { MAX_INSTRUCTIONS_LENGTH } from './models/user.model.js';
import { AGENT_CHOICES } from '../../../shared/agents.js';
import {
  API_KEY_MAX_LENGTH,
  API_KEY_MIN_LENGTH,
  LLM_PROVIDERS,
  LLM_SLOTS,
  MODEL_ID_PATTERN,
} from '../../../shared/llm.js';
import { validate } from '../../../shared/http/validate.js';
import { identifyUser, requireInternalKey } from '../../../shared/http/internalAuth.js';
import { errorHandler, notFoundHandler } from '../../../shared/http/errorHandler.js';
import { requestId, requestLogger } from '../../../shared/http/requestContext.js';
import { healthRouter } from '../../../shared/http/health.js';

const loginBody = z.object({ token: z.string().min(1, 'A Firebase ID token is required') });

const preferencesBody = z
  .object({
    customInstructions: z.string().trim().max(MAX_INSTRUCTIONS_LENGTH).optional(),
    defaultAgent: z.enum(AGENT_CHOICES).optional(),
    webContext: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one preference to update');

const providerName = z.enum(LLM_PROVIDERS);

// `null` removes a key or clears a slot; anything else sets it.
const llmBody = z
  .object({
    keys: z
      .record(
        providerName,
        z.string().trim().min(API_KEY_MIN_LENGTH).max(API_KEY_MAX_LENGTH).nullable(),
      )
      .optional(),
    models: z
      .record(
        z.enum(LLM_SLOTS),
        z
          .object({
            provider: providerName,
            model: z.string().trim().regex(MODEL_ID_PATTERN, 'is not a valid model id'),
          })
          .strict()
          .nullable(),
      )
      .optional(),
  })
  .strict()
  .refine(
    (body) => Object.keys(body.keys ?? {}).length + Object.keys(body.models ?? {}).length > 0,
    'Provide at least one key or model to update',
  );

const llmTestBody = z
  .object({
    provider: providerName,
    // Omit to test the key that is already saved.
    apiKey: z.string().trim().min(API_KEY_MIN_LENGTH).max(API_KEY_MAX_LENGTH).optional(),
  })
  .strict();

const noStore = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

export const createApp = ({
  config,
  logger,
  User,
  redis,
  getFirebaseAuth,
  ready = {},
  vault = createKeyVault(config.KEY_ENCRYPTION_SECRET),
  checkKey = checkProviderKey,
}) => {
  const app = express();
  const auth = createAuthController({ User, redis, getFirebaseAuth, config });
  const preferences = createPreferencesController({ User });
  const llm = createLlmController({ User, vault, checkKey, logger });

  const preferenceRoutes = Router()
    .use(requireInternalKey(config.INTERNAL_API_KEY), identifyUser)
    .get('/', preferences.get)
    .put('/', validate({ body: preferencesBody }), preferences.update)
    .get('/llm', noStore, llm.get)
    .put('/llm', noStore, validate({ body: llmBody }), llm.update)
    .post('/llm/test', noStore, validate({ body: llmTestBody }), llm.test);

  // Service-to-service only. The gateway must never expose this (see its /auth/internal block).
  const internalRoutes = Router()
    .use(requireInternalKey(config.INTERNAL_API_KEY), identifyUser, noStore)
    .get('/llm', llm.internal);

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '16kb' }), cookieParser());
  app.use(healthRouter('auth', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Auth service!' }));
  app.post('/login', validate({ body: loginBody }), auth.login);
  app.get('/logout', auth.logout);
  app.use('/preferences', preferenceRoutes);
  app.use('/internal', internalRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
