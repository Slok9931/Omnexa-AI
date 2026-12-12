import express from 'express';
import { createAgentController } from './controllers/agent.controller.js';
import { createAgentRouter } from './routes/agent.route.js';
import { createDocumentsController } from './controllers/documents.controller.js';
import { createDocumentsRouter } from './routes/documents.route.js';
import { createDocumentService } from './services/document.service.js';
import { createUsageRouter } from './routes/usage.route.js';

const DISABLED_DOCUMENTS = createDocumentService({
  store: null,
  chatClient: null,
  limits: { maxMb: 15, maxPages: 300, maxDocuments: 5 },
});
import { identifyUser, requireInternalKey } from '../../shared/http/internalAuth.js';
import { errorHandler, notFoundHandler } from '../../shared/http/errorHandler.js';
import { requestId, requestLogger } from '../../shared/http/requestContext.js';
import { healthRouter } from '../../shared/http/health.js';

export const createApp = ({
  config,
  logger,
  turns,
  documents = DISABLED_DOCUMENTS,
  usage = null,
  ready = {},
}) => {
  const app = express();
  const controller = createAgentController({ turns, logger });
  const documentsController = createDocumentsController({ documents });

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '1mb' }));
  app.use(healthRouter('agent', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Agent service!' }));
  app.use(
    requireInternalKey(config.INTERNAL_API_KEY),
    identifyUser,
    createAgentRouter(controller),
    ...(usage ? [createUsageRouter(usage)] : []),
    createDocumentsRouter(documentsController, { maxMb: documents.limits.maxMb }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
