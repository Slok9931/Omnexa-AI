/**
 * Runs the whole backend (auth, chat, agent and the gateway) inside ONE Node
 * process, so it fits a single Render free web service.
 *
 * Why this works: every service calls `listen(process.env.PORT)` when its
 * index.js is imported. We import them one after another, giving each its own
 * PORT first. The three internal services listen on fixed loopback ports; the
 * gateway goes last and takes Render's public PORT. Browsers only ever talk to
 * the gateway, exactly as before; the gateway reaches the others on 127.0.0.1.
 *
 * Auth and chat both call `mongoose.connect(MONGODB_URI)` with the same URI,
 * which Mongoose treats as one shared connection.
 */

const INTERNAL = [
  { name: 'auth', entry: '../services/auth/index.js', port: 8001, urlKey: 'AUTH_SERVICE_URL' },
  { name: 'chat', entry: '../services/chat/index.js', port: 8002, urlKey: 'CHAT_SERVICE_URL' },
  { name: 'agent', entry: '../services/agent/index.js', port: 8003, urlKey: 'AGENT_SERVICE_URL' },
];
const GATEWAY = { name: 'gateway', entry: '../gateway/index.js' };

export const DEFAULT_PUBLIC_PORT = 10000;

export const startAll = async ({
  env = process.env,
  internal = INTERNAL,
  gateway = GATEWAY,
  importer = (url) => import(url),
  log = console,
} = {}) => {
  const publicPort = Number(env.PORT) || DEFAULT_PUBLIC_PORT;
  const clash = internal.find((service) => service.port === publicPort);
  if (clash) {
    throw new Error(
      `PORT ${publicPort} is reserved for the internal ${clash.name} service. Use another PORT.`,
    );
  }

  // The services find each other on loopback unless the environment says otherwise.
  for (const service of internal) {
    if (service.urlKey) env[service.urlKey] ||= `http://127.0.0.1:${service.port}`;
  }

  const start = async (service, port) => {
    env.PORT = String(port);
    log.info(`[start-all] starting ${service.name} on port ${port}`);
    try {
      await importer(new URL(service.entry, import.meta.url).href);
    } catch (error) {
      log.error(`[start-all] ${service.name} failed to start: ${error.message}`);
      throw error;
    }
  };

  // One at a time: each service reads PORT while it is being imported.
  for (const service of internal) await start(service, service.port);
  await start(gateway, publicPort);

  env.PORT = String(publicPort);
  log.info(`[start-all] all services are up; the gateway is public on port ${publicPort}`);
  return { publicPort, ports: Object.fromEntries(internal.map((s) => [s.name, s.port])) };
};
