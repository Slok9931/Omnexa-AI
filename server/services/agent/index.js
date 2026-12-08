import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { graph } from './graph/graph.js';
import { createChatClient, createAuthClient } from './clients/chatClient.js';
import { createTurnService } from './services/turn.service.js';
import { createLogger } from '../../shared/logger.js';
import { registerGracefulShutdown } from '../../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('agent', { level: config.LOG_LEVEL });

const turns = createTurnService({
  graph,
  logger,
  chatClient: createChatClient({
    baseURL: config.CHAT_SERVICE_URL,
    internalKey: config.INTERNAL_API_KEY,
  }),
  authClient: createAuthClient({
    baseURL: config.AUTH_SERVICE_URL,
    internalKey: config.INTERNAL_API_KEY,
  }),
});

const app = createApp({ config, logger, turns });
const server = app.listen(config.PORT, () =>
  logger.info(`Agent service is running on port ${config.PORT}`),
);

registerGracefulShutdown(server, logger);
