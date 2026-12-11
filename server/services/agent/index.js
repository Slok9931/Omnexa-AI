import mongoose from 'mongoose';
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

// PDF Q&A is optional; a MongoDB connection or index failure leaves other agents available.
let mongoConnection = null;
let documentStore = null;
if (config.GOOGLE_API_KEY && config.MONGODB_URI) {
  try {
    mongoConnection = mongoose.createConnection(config.MONGODB_URI, {
      dbName: config.MONGODB_DATABASE,
    });
    await mongoConnection.asPromise();
    documentStore = createDocumentStore({
      embeddings: createGeminiEmbeddings({
        apiKey: config.GOOGLE_API_KEY,
        model: config.EMBEDDING_MODEL,
      }),
      collection: mongoConnection.db.collection(config.MONGODB_COLLECTION),
      fileCollection: mongoConnection.db.collection(`${config.MONGODB_COLLECTION}_files`),
      vectorIndex: config.MONGODB_VECTOR_INDEX,
    });
  } catch (error) {
    logger.warn({ err: error }, 'PDF Q&A disabled: MongoDB connection failed');
    await mongoConnection?.close().catch(() => {});
    mongoConnection = null;
  }
} else {
  logger.warn('PDF Q&A disabled: set GOOGLE_API_KEY and MONGODB_URI to enable it');
}

const documents = createDocumentService({
  chatClient,
  store: documentStore,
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

registerGracefulShutdown(server, logger, [() => mongoConnection?.close()]);
