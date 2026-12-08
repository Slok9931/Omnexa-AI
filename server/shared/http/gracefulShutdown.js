/** Closes the HTTP server, then runs cleanup callbacks, on SIGINT/SIGTERM. */
export const registerGracefulShutdown = (server, logger, cleanups = []) => {
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(async () => {
      await Promise.allSettled(cleanups.map((cleanup) => cleanup()));
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};
