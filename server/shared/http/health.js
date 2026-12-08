import { Router } from 'express';

/**
 * `/health` (liveness) and `/ready` (dependencies reachable).
 * @param {Record<string, () => Promise<unknown>>} checks named async probes
 */
export const healthRouter = (service, checks = {}) => {
  const router = Router();
  router.get('/health', (_req, res) => res.json({ status: 'ok', service }));
  router.get('/ready', async (_req, res) => {
    const results = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await check();
          return [name, 'up'];
        } catch {
          return [name, 'down'];
        }
      }),
    );
    const dependencies = Object.fromEntries(results);
    const ready = results.every(([, status]) => status === 'up');
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'degraded', service, dependencies });
  });
  return router;
};
