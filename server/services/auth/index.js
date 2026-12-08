import mongoose from 'mongoose';
import { loadConfig } from './src/config.js';
import { createApp } from './src/app.js';
import User from './src/models/user.model.js';
import { getFirebaseApp } from './src/firebase.js';
import { getAuth } from 'firebase-admin/auth';
import { createLogger } from '../../shared/logger.js';
import { createRedis } from '../../shared/redis/redis.js';
import { registerGracefulShutdown } from '../../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('auth', { level: config.LOG_LEVEL });
const redis = createRedis(config.REDIS_URL, logger);

await mongoose.connect(config.MONGODB_URI);
logger.info('MongoDB connected');

const app = createApp({
  config,
  logger,
  User,
  redis,
  getFirebaseAuth: () => getAuth(getFirebaseApp()),
  ready: { mongo: async () => mongoose.connection.db.admin().ping(), redis: () => redis.ping() },
});
const server = app.listen(config.PORT, () =>
  logger.info(`Auth service is running on port ${config.PORT}`),
);

registerGracefulShutdown(server, logger, [() => mongoose.disconnect(), () => redis.quit()]);
