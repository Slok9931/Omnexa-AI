import express from 'express';
import cookieParser from 'cookie-parser';
import { Router } from 'express';
import { z } from 'zod';
import { createAuthController } from './controllers/auth.controller.js';
import { createPreferencesController } from './controllers/preferences.controller.js';
import { MAX_INSTRUCTIONS_LENGTH } from './models/user.model.js';
import { AGENT_CHOICES } from '../../../shared/agents.js';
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

export const createApp = ({ config, logger, User, redis, getFirebaseAuth, ready = {} }) => {
  const app = express();
  const auth = createAuthController({ User, redis, getFirebaseAuth, config });
  const preferences = createPreferencesController({ User });

  const preferenceRoutes = Router()
    .use(requireInternalKey(config.INTERNAL_API_KEY), identifyUser)
    .get('/', preferences.get)
    .put('/', validate({ body: preferencesBody }), preferences.update);

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '16kb' }), cookieParser());
  app.use(healthRouter('auth', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Auth service!' }));
  app.post('/login', validate({ body: loginBody }), auth.login);
  app.get('/logout', auth.logout);
  app.use('/preferences', preferenceRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
