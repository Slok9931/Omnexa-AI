import mongoose from 'mongoose';
import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { graph } from './graph/graph.js';
import { createChatClient, createAuthClient } from './clients/chatClient.js';
import { createTurnService } from './services/turn.service.js';
import { createDocumentService } from './services/document.service.js';
import { createDocumentStore } from './rag/documentStore.js';
import { createGeminiEmbeddings } from './rag/embeddings.js';
import { createUsageStore } from './utils/usage.js';
import { createTelemetryStore, parseModelPrices } from './utils/telemetry.js';
import { createJudge } from './utils/judge.js';
import { createRoutingEvalRunner } from './utils/routingEval.js';
import { ROUTING_CASES } from './eval/routingCases.js';
import { decideRoute } from './graph/router.js';
import { createJsonCache } from './utils/cache.js';
import { setSearchCache } from './config/tavily.js';
import { createRedis } from '../../shared/redis/redis.js';
import { createLogger } from '../../shared/logger.js';
import { registerGracefulShutdown } from '../../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('agent', { level: config.LOG_LEVEL });

// Redis backs the cost controls: per-user token counters and the web-search cache.
const redis = createRedis(config.REDIS_URL, logger);
const usage = createUsageStore({ redis, dailyBudget: config.DAILY_TOKEN_BUDGET, logger });
const telemetry = createTelemetryStore({
  redis,
  prices: parseModelPrices(config.MODEL_PRICES, logger),
  logger,
});
const judge = createJudge({ telemetry, sampleRate: config.JUDGE_SAMPLE_RATE, logger });
const routingEval = createRoutingEvalRunner({
  cases: ROUTING_CASES,
  decide: decideRoute,
  telemetry,
});
if (config.SEARCH_CACHE_TTL_SECONDS > 0) {
  setSearchCache(createJsonCache({ redis, ttlSeconds: config.SEARCH_CACHE_TTL_SECONDS, logger }));
}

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
  usage,
  telemetry,
  judge,
  chatClient,
  authClient: createAuthClient({
    baseURL: config.AUTH_SERVICE_URL,
    internalKey: config.INTERNAL_API_KEY,
  }),
});

const app = createApp({
  config,
  logger,
  turns,
  documents,
  usage,
  dev: { telemetry, routingEval },
});
const server = app.listen(config.PORT, () =>
  logger.info(`Agent service is running on port ${config.PORT}`),
);

registerGracefulShutdown(server, logger, [() => mongoConnection?.close(), () => redis.quit()]);
