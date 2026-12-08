import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { AppError, notFound } from '../errors.js';
import { errorHandler, normalizeError, notFoundHandler } from '../http/errorHandler.js';
import { validate } from '../http/validate.js';
import { requireInternalKey, identifyUser } from '../http/internalAuth.js';
import { createRateLimiter } from '../http/rateLimit.js';
import { requestId } from '../http/requestContext.js';

const silent = { error() {}, warn() {}, info() {} };

const createFakeRedis = () => {
  const counters = new Map();
  return {
    incr: async (key) => counters.set(key, (counters.get(key) ?? 0) + 1).get(key),
    expire: async () => 1,
    ttl: async () => 42,
  };
};

const buildApp = (configure) => {
  const app = express();
  app.use(express.json());
  app.use(requestId());
  configure(app);
  app.use(notFoundHandler);
  app.use(errorHandler(silent));
  return app;
};

test('loadEnv applies defaults and coerces values', () => {
  const env = loadEnv({ PORT: z.coerce.number().default(1234) }, { source: {} });
  assert.equal(env.PORT, 1234);
  assert.equal(env.NODE_ENV, 'development');
  assert.ok(Object.isFrozen(env));
});

test('loadEnv reports every invalid variable', () => {
  assert.throws(
    () =>
      loadEnv(
        { MONGODB_URI: z.string().min(1) },
        { source: { LOG_LEVEL: 'loud' }, service: 'demo' },
      ),
    (error) =>
      /demo/.test(error.message) &&
      /MONGODB_URI/.test(error.message) &&
      /LOG_LEVEL/.test(error.message),
  );
});

test('loadEnv requires an internal key in production', () => {
  assert.throws(() => loadEnv({}, { source: { NODE_ENV: 'production' } }), /INTERNAL_API_KEY/);
  assert.doesNotThrow(() =>
    loadEnv({}, { source: { NODE_ENV: 'production', INTERNAL_API_KEY: 'x'.repeat(16) } }),
  );
});

test('normalizeError hides internals unless asked', () => {
  assert.equal(
    normalizeError(new Error('db password is hunter2')).message,
    'Internal server error',
  );
  assert.equal(normalizeError(new Error('boom'), { exposeInternals: true }).message, 'boom');
  assert.equal(normalizeError(notFound('nope')).status, 404);
  assert.equal(normalizeError({ name: 'CastError' }).status, 400);
});

test('errors are returned as JSON with a request id', async () => {
  const app = buildApp((a) => {
    a.get('/boom', () => {
      throw new AppError(418, 'teapot', { code: 'TEAPOT' });
    });
  });
  const res = await request(app).get('/boom').set('x-request-id', 'abc');
  assert.equal(res.status, 418);
  assert.deepEqual(
    { message: res.body.message, code: res.body.code, requestId: res.body.requestId },
    { message: 'teapot', code: 'TEAPOT', requestId: 'abc' },
  );
  assert.equal((await request(app).get('/missing')).status, 404);
});

test('validate rejects bad bodies and exposes parsed defaults', async () => {
  const app = buildApp((a) => {
    a.post(
      '/echo',
      validate({ body: z.object({ text: z.string().min(1), n: z.number().default(7) }) }),
      (req, res) => res.json(req.valid.body),
    );
  });
  const bad = await request(app).post('/echo').send({ text: '' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, 'VALIDATION_FAILED');
  const ok = await request(app).post('/echo').send({ text: 'hi' });
  assert.deepEqual(ok.body, { text: 'hi', n: 7 });
  const malformed = await request(app)
    .post('/echo')
    .set('content-type', 'application/json')
    .send('{oops');
  assert.equal(malformed.body.code, 'INVALID_JSON');
});

test('internal key and user id guards', async () => {
  const app = buildApp((a) => {
    a.get('/secure', requireInternalKey('s'.repeat(20)), identifyUser, (req, res) =>
      res.json({ id: req.userId }),
    );
  });
  assert.equal((await request(app).get('/secure')).status, 401);
  assert.equal((await request(app).get('/secure').set('x-internal-key', 'wrong')).status, 401);
  const key = 's'.repeat(20);
  assert.equal((await request(app).get('/secure').set('x-internal-key', key)).status, 401);
  const ok = await request(app).get('/secure').set('x-internal-key', key).set('x-user-id', 'u1');
  assert.deepEqual(ok.body, { id: 'u1' });
});

test('rate limiter blocks after max and sets headers', async () => {
  const limiter = createRateLimiter({
    redis: createFakeRedis(),
    prefix: 't',
    windowSeconds: 60,
    max: 2,
    keyFn: () => 'user',
  });
  const app = buildApp((a) => a.get('/', limiter, (_req, res) => res.json({ ok: true })));
  assert.equal((await request(app).get('/')).headers['x-ratelimit-remaining'], '1');
  assert.equal((await request(app).get('/')).status, 200);
  const blocked = await request(app).get('/');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers['retry-after'], '42');
});

test('rate limiter fails open when redis is down', async () => {
  const redis = {
    incr: async () => {
      throw new Error('down');
    },
  };
  const limiter = createRateLimiter({
    redis,
    prefix: 't',
    windowSeconds: 1,
    max: 1,
    keyFn: () => 'u',
    logger: silent,
  });
  const app = buildApp((a) => a.get('/', limiter, (_req, res) => res.json({ ok: true })));
  assert.equal((await request(app).get('/')).status, 200);
});
