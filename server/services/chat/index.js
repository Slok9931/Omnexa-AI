import mongoose from 'mongoose';
import { loadConfig } from './src/config.js';
import { createApp } from './src/app.js';
import Conversation from './src/models/conversation.model.js';
import Message from './src/models/message.model.js';
import { createConversationDeletedHook } from './src/agentNotifier.js';
import { createLogger } from '../../shared/logger.js';
import { registerGracefulShutdown } from '../../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('chat', { level: config.LOG_LEVEL });

await mongoose.connect(config.MONGODB_URI);
logger.info('MongoDB connected');
await Promise.all([Conversation.syncIndexes(), Message.syncIndexes()]);

const app = createApp({
  config,
  logger,
  models: { Conversation, Message },
  onConversationDeleted: createConversationDeletedHook({
    agentUrl: config.AGENT_SERVICE_URL,
    internalKey: config.INTERNAL_API_KEY,
  }),
  ready: { mongo: async () => mongoose.connection.db.admin().ping() },
});
const server = app.listen(config.PORT, () =>
  logger.info(`Chat service is running on port ${config.PORT}`),
);

registerGracefulShutdown(server, logger, [() => mongoose.disconnect()]);
