import express from 'express';
import { createAgentController } from './controllers/agent.controller.js';
import { createAgentRouter } from './routes/agent.route.js';
import { identifyUser, requireInternalKey } from '../../shared/http/internalAuth.js';
import { errorHandler, notFoundHandler } from '../../shared/http/errorHandler.js';
import { requestId, requestLogger } from '../../shared/http/requestContext.js';
import { healthRouter } from '../../shared/http/health.js';

export const createApp = ({ config, logger, turns, ready = {} }) => {
  const app = express();
  const controller = createAgentController({ turns, logger });

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '1mb' }));
  app.use(healthRouter('agent', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Agent service!' }));
  app.use(requireInternalKey(config.INTERNAL_API_KEY), identifyUser, createAgentRouter(controller));

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
