import express from 'express';
import { createAgentController } from './controllers/agent.controller.js';
import { createAgentRouter, createTranscribeRouter } from './routes/agent.route.js';
import { createTranscribeController } from './controllers/transcribe.controller.js';
import { createTranscribeService } from './services/transcribe.service.js';
import { createDocumentsController } from './controllers/documents.controller.js';
import { createDocumentsRouter } from './routes/documents.route.js';
import { createDocumentService } from './services/document.service.js';
import { createUsageRouter } from './routes/usage.route.js';
import { createDevRouter } from './routes/dev.route.js';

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
  dev = null,
  ready = {},
}) => {
  const app = express();
  const controller = createAgentController({ turns, logger });
  const documentsController = createDocumentsController({ documents });
  const transcribe = createTranscribeService({ apiKey: config.GOOGLE_API_KEY, logger });
  const transcribeController = createTranscribeController({ transcribe });

  app.disable('x-powered-by');
  app.use(requestId(), requestLogger(logger), express.json({ limit: '1mb' }));
  app.use(healthRouter('agent', ready));
  app.get('/', (_req, res) => res.json({ message: 'Hello from the Agent service!' }));
  app.use(
    requireInternalKey(config.INTERNAL_API_KEY),
    identifyUser,
    createAgentRouter(controller),
    createTranscribeRouter(transcribeController),
    ...(usage ? [createUsageRouter(usage)] : []),
    ...(dev ? [createDevRouter(dev)] : []),
    createDocumentsRouter(documentsController, { maxMb: documents.limits.maxMb }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(logger, { exposeInternals: config.NODE_ENV !== 'production' }));
  return app;
};
