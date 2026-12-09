import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { graph } from './graph/graph.js';
import { createChatClient, createAuthClient } from './clients/chatClient.js';
import { createTurnService } from './services/turn.service.js';
import { createDocumentService } from './services/document.service.js';
import { createDocumentStore } from './rag/documentStore.js';
import { createGeminiEmbeddings } from './rag/embeddings.js';
import { createLogger } from '../../shared/logger.js';
import { registerGracefulShutdown } from '../../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('agent', { level: config.LOG_LEVEL });

const chatClient = createChatClient({
  baseURL: config.CHAT_SERVICE_URL,
  internalKey: config.INTERNAL_API_KEY,
});

// PDF Q&A needs both an embedding key and a Qdrant server; without them the
// feature reports itself as disabled and everything else keeps working.
const ragConfigured = Boolean(config.GOOGLE_API_KEY && config.QDRANT_URL);
if (!ragConfigured) logger.warn('PDF Q&A disabled: set GOOGLE_API_KEY and QDRANT_URL to enable it');

const documents = createDocumentService({
  chatClient,
  store: ragConfigured
    ? createDocumentStore({
        embeddings: createGeminiEmbeddings({
          apiKey: config.GOOGLE_API_KEY,
          model: config.EMBEDDING_MODEL,
        }),
        url: config.QDRANT_URL,
        apiKey: config.QDRANT_API_KEY,
        collection: config.QDRANT_COLLECTION,
      })
    : null,
  limits: {
    maxMb: config.MAX_PDF_MB,
    maxPages: config.MAX_PDF_PAGES,
    maxDocuments: config.MAX_DOCUMENTS_PER_CONVERSATION,
  },
});

const turns = createTurnService({
  graph,
  logger,
  documents,
  chatClient,
  authClient: createAuthClient({
    baseURL: config.AUTH_SERVICE_URL,
    internalKey: config.INTERNAL_API_KEY,
  }),
});

const app = createApp({ config, logger, turns, documents });
const server = app.listen(config.PORT, () =>
  logger.info(`Agent service is running on port ${config.PORT}`),
);

registerGracefulShutdown(server, logger);
