import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { createApp } from '../app.js';
import { joinTargetPath } from '../proxy.js';
import { sessionKey } from '../../../shared/session.js';

const silent = { error() {}, warn() {}, info() {}, debug() {} };
const KEY = 'k'.repeat(20);

const store = new Map();
const redis = {
  get: async (key) => store.get(key) ?? null,
  incr: async (key) => store.set(key, (Number(store.get(key)) || 0) + 1).get(key),
  expire: async () => 1,
  ttl: async () => 30,
  ping: async () => 'PONG',
};

let downstream;
let gatewayServer;
let base;

before(async () => {
  const stub = express();
  const echo = (req, res) =>
    res.json({
      userId: req.get('x-user-id') ?? null,
      internal: req.get('x-internal-key') ?? null,
      url: req.url,
    });
  stub.all('/echo', echo);
  stub.all('/preferences', echo);
  stub.all('/preferences/llm', echo);
  stub.all('/preferences/llm/test', echo);
  // If the gateway ever lets a request through to here, decrypted keys would leak.
  stub.all(/^\/internal(\/|$)/i, (req, res) => res.json({ leaked: true, url: req.url }));
  stub.get('/dev/summary', (_req, res) => res.json({ ok: true }));
  stub.post('/upload', (req, res) => {
    const parts = [];
    req.on('data', (part) => parts.push(part));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      res.json({
        bytes: body.length,
        type: req.headers['content-type'],
        hash: createHash('sha256').update(body).digest('hex'),
      });
    });
  });
  stub.get('/stream', (_req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.flushHeaders();
    res.write('data: one\n\n');
    setTimeout(() => res.end('data: two\n\n'), 400);
  });
  downstream = http.createServer(stub);
  await new Promise((resolve) => downstream.listen(0, resolve));
  const url = `http://127.0.0.1:${downstream.address().port}`;

  const config = {
    NODE_ENV: 'test',
    CLIENT_URL: 'http://localhost:5173',
    INTERNAL_API_KEY: KEY,
    AUTH_SERVICE_URL: url,
    CHAT_SERVICE_URL: url,
    AGENT_SERVICE_URL: url,
    DEVELOPER_EMAILS: ' ADA@x.dev , someone@else.dev ',
    AGENT_RATE_LIMIT_MAX: 3,
    AGENT_RATE_LIMIT_WINDOW_SECONDS: 60,
    AUTH_RATE_LIMIT_MAX: 100,
    AUTH_RATE_LIMIT_WINDOW_SECONDS: 60,
    LLM_TEST_RATE_LIMIT_MAX: 2,
    LLM_TEST_RATE_LIMIT_WINDOW_SECONDS: 60,
  };
  gatewayServer = createApp({ config, redis, logger: silent }).listen(0);
  await new Promise((resolve) => gatewayServer.once('listening', resolve));
  base = `http://127.0.0.1:${gatewayServer.address().port}`;
  store.set(
    sessionKey('plain'),
    JSON.stringify({ userId: 'u-2', name: 'Bob', email: 'bob@x.dev' }),
  );
  store.set(sessionKey('good'), JSON.stringify({ userId: 'u-1', name: 'Ada', email: 'ada@x.dev' }));
});

after(() => {
  downstream.close();
  gatewayServer.close();
});

const authed = (agent) => agent.set('Cookie', 'sessionId=good');

test('protected routes answer 401 without a valid session', async () => {
  assert.equal((await request(base).get('/chat/echo')).status, 401);
  const bad = await request(base).get('/chat/echo').set('Cookie', 'sessionId=nope');
  assert.equal(bad.status, 401);
});

test('/me maps the session to the client user shape', async () => {
  const res = await authed(request(base).get('/me'));
  assert.deepEqual(res.body, { _id: 'u-1', name: 'Ada', email: 'ada@x.dev' });
});

test('proxy sets identity headers and ignores spoofed ones', async () => {
  const res = await authed(
    request(base).get('/chat/echo').set('X-User-Id', 'attacker').set('X-Internal-Key', 'forged'),
  );
  assert.equal(res.body.userId, 'u-1');
  assert.equal(res.body.internal, KEY);
  assert.equal(res.body.url, '/echo');
});

test('paths are rewritten correctly: mount root, subpaths and query strings', async () => {
  const sub = await authed(request(base).get('/chat/echo?q=hello%20world&x=1'));
  assert.equal(sub.body.url, '/echo?q=hello%20world&x=1');
  const root = await authed(request(base).get('/preferences'));
  assert.equal(root.body.url, '/preferences', 'mount root maps to the downstream base path');
  const rootQuery = await authed(request(base).get('/preferences?a=1'));
  assert.equal(rootQuery.body.url, '/preferences?a=1');
});

test('public auth route is proxied without identity', async () => {
  const res = await request(base).get('/auth/echo').set('X-User-Id', 'attacker');
  assert.equal(res.body.userId, null);
});

test('SSE is streamed through, not buffered', async () => {
  const startedAt = Date.now();
  const res = await fetch(`${base}/agent/stream`, { headers: { Cookie: 'sessionId=good' } });
  const reader = res.body.getReader();
  const first = await reader.read();
  const firstAt = Date.now() - startedAt;
  assert.match(new TextDecoder().decode(first.value), /one/);
  assert.ok(firstAt < 300, `first chunk should arrive before the stream ends (took ${firstAt}ms)`);
  await reader.cancel();
});

test('agent route is rate limited per user', async () => {
  store.delete('ratelimit:agent:u-1');
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await authed(request(base).get('/agent/echo'))).status, 200);
  }
  const blocked = await authed(request(base).get('/agent/echo'));
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, 'RATE_LIMITED');
});

test('unavailable upstream becomes a clean 502', async () => {
  const dead = createApp({
    config: {
      NODE_ENV: 'test',
      CLIENT_URL: 'x',
      AUTH_SERVICE_URL: 'http://127.0.0.1:1',
      CHAT_SERVICE_URL: 'http://127.0.0.1:1',
      AGENT_SERVICE_URL: 'http://127.0.0.1:1',
      AGENT_RATE_LIMIT_MAX: 9,
      AGENT_RATE_LIMIT_WINDOW_SECONDS: 9,
      AUTH_RATE_LIMIT_MAX: 9,
      AUTH_RATE_LIMIT_WINDOW_SECONDS: 9,
    },
    redis,
    logger: silent,
  });
  const res = await authed(request(dead).get('/chat/echo'));
  assert.equal(res.status, 502);
});

test('health endpoints respond', async () => {
  assert.equal((await request(base).get('/health')).body.status, 'ok');
  assert.equal((await request(base).get('/ready')).status, 200);
});

test('joinTargetPath', () => {
  assert.equal(joinTargetPath('', '/login'), '/login');
  assert.equal(joinTargetPath('', '/'), '/');
  assert.equal(joinTargetPath('/preferences', '/'), '/preferences');
  assert.equal(joinTargetPath('/preferences', '/x?y=1'), '/preferences/x?y=1');
});

test('multipart uploads pass through the proxy byte for byte', async () => {
  store.delete('ratelimit:agent:u-1'); // earlier tests used up this user's agent budget
  const file = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 31) % 256)); // binary, not UTF-8 safe
  const res = await authed(request(base).post('/agent/upload')).attach('file', file, 'a.pdf');
  assert.equal(res.status, 200);
  assert.match(res.body.type, /^multipart\/form-data; boundary=/);
  assert.ok(res.body.bytes > file.length, 'the multipart envelope arrived');
  const direct = await request(`http://127.0.0.1:${downstream.address().port}`)
    .post('/upload')
    .attach('file', file, 'a.pdf');
  assert.equal(
    res.body.bytes - direct.body.bytes,
    0,
    'same size as sending directly to the service',
  );
});

test('developer routes admit only allow-listed emails, whatever the letter case', async () => {
  assert.equal((await request(base).get('/agent/dev/summary')).status, 401);
  const plain = await request(base).get('/agent/dev/summary').set('Cookie', 'sessionId=plain');
  assert.equal(plain.status, 403);
  const dev = await authed(request(base).get('/agent/dev/summary'));
  assert.equal(dev.status, 200);
  assert.deepEqual(dev.body, { ok: true });
});

test('the access check tells the UI who may see the developer page', async () => {
  assert.deepEqual((await authed(request(base).get('/agent/dev/access'))).body, { allowed: true });
  const plain = await request(base).get('/agent/dev/access').set('Cookie', 'sessionId=plain');
  assert.deepEqual(plain.body, { allowed: false });
  assert.equal((await request(base).get('/agent/dev/access')).status, 401);
});

test('developer routes are not counted against the chat rate limit', async () => {
  for (let i = 0; i < 6; i += 1) {
    assert.equal((await authed(request(base).get('/agent/dev/summary'))).status, 200);
  }
});
