import { loadConfig } from './src/config.js';
import { createApp } from './src/app.js';
import { createLogger } from '../shared/logger.js';
import { createRedis } from '../shared/redis/redis.js';
import { registerGracefulShutdown } from '../shared/http/gracefulShutdown.js';

const config = loadConfig();
const logger = createLogger('gateway', { level: config.LOG_LEVEL });
const redis = createRedis(config.REDIS_URL, logger);

const server = createApp({ config, redis, logger }).listen(config.PORT, () => {
  logger.info(`Gateway is running on port ${config.PORT}`);
});

registerGracefulShutdown(server, logger, [() => redis.quit()]);
