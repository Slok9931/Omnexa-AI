import { Router } from 'express';

/** GET /usage: today's token use, the last 30 days and a per-agent split for the signed-in user. */
export const createUsageRouter = (usage) =>
  Router().get('/usage', async (req, res) => {
    res.json(await usage.summary(req.userId, 30));
  });
