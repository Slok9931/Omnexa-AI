import { Router } from 'express';
import { AppError } from '../../../shared/errors.js';

const RANGES = [1, 7, 30];

/**
 * Developer-only metrics. The gateway lets only allow-listed emails through;
 * these routes return aggregates and timings, never prompts or answers.
 */
export const createDevRouter = ({ telemetry, routingEval }) =>
  Router()
    .get('/dev/summary', async (req, res) => {
      const days = RANGES.includes(Number(req.query.days)) ? Number(req.query.days) : 7;
      res.json(await telemetry.summary({ days }));
    })
    .get('/dev/turns', async (req, res) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
      res.json({ turns: await telemetry.recent(limit) });
    })
    .get('/dev/eval/routing', async (_req, res) => {
      res.json({ run: await telemetry.lastEval(), cases: routingEval.size });
    })
    .post('/dev/eval/routing', async (_req, res) => {
      const outcome = await routingEval.run();
      if (outcome.status === 'busy') {
        throw new AppError(409, 'A routing check is already running.', { code: 'EVAL_BUSY' });
      }
      if (outcome.status === 'cooldown') {
        throw new AppError(429, 'Wait a few seconds before running the routing check again.', {
          code: 'EVAL_COOLDOWN',
          details: { retryInMs: outcome.retryInMs },
        });
      }
      res.json({ run: outcome.run, cases: routingEval.size });
    });
