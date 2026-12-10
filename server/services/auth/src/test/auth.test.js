import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { sessionKey } from '../../../../shared/session.js';
import { loadServiceAccount } from '../firebase.js';

const silent = { error() {}, warn() {}, info() {} };
const KEY = 'i'.repeat(20);

test('Firebase service account can be loaded from a JSON environment secret', () => {
  const serviceAccount = { project_id: 'test-project', client_email: 'test@example.com' };
  assert.deepEqual(
    loadServiceAccount({ FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount) }),
    serviceAccount,
  );
});

const build = ({ verify } = {}) => {
  const sessions = new Map();
  const users = new Map();
  const redis = {
    set: async (key, value) => sessions.set(key, value),
    del: async (key) => sessions.delete(key),
  };
  const User = {
    findOneAndUpdate: async (filter, update) => {
      const existing = users.get(filter.firebaseUid);
      const user = existing ?? {
        _id: 'u1',
        ...update.$setOnInsert,
        preferences: { defaultAgent: 'auto' },
      };
      Object.assign(user, update.$set);
      users.set(filter.firebaseUid, user);
      return user;
    },
    findByIdAndUpdate: (id, update) => ({
      select: () => ({
        lean: async () => ({
          preferences: Object.fromEntries(
            Object.entries(update.$set).map(([k, v]) => [k.replace('preferences.', ''), v]),
          ),
        }),
      }),
    }),
    findById: () => ({
      select: () => ({ lean: async () => ({ preferences: { customInstructions: 'Be brief' } }) }),
    }),
  };
  const config = { NODE_ENV: 'test', COOKIE_SAMESITE: 'lax', INTERNAL_API_KEY: KEY };
  const getFirebaseAuth = () => ({
    verifyIdToken:
      verify ?? (async () => ({ uid: 'f1', email: 'a@b.dev', name: 'Ada', picture: 'p.png' })),
  });
  return { app: createApp({ config, logger: silent, User, redis, getFirebaseAuth }), sessions };
};

test('login creates a session and sets an httpOnly cookie', async () => {
  const { app, sessions } = build();
  const res = await request(app).post('/login').send({ token: 'good' });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.email, 'a@b.dev');
  assert.equal(res.body.user.firebaseUid, undefined, 'internal ids are not exposed');
  const cookie = res.headers['set-cookie'][0];
  assert.match(cookie, /sessionId=.+HttpOnly/i);
  const sessionId = /sessionId=([^;]+)/.exec(cookie)[1];
  assert.ok(sessions.has(sessionKey(sessionId)));
});

test('login rejects missing and invalid tokens', async () => {
  assert.equal((await request(build().app).post('/login').send({})).status, 400);
  const { app } = build({
    verify: async () => {
      throw new Error('expired');
    },
  });
  const res = await request(app).post('/login').send({ token: 'bad' });
  assert.equal(res.status, 401);
});

test('logout deletes the redis session (regression: cookie was never parsed)', async () => {
  const { app, sessions } = build();
  sessions.set(sessionKey('abc'), '{}');
  const res = await request(app).get('/logout').set('Cookie', 'sessionId=abc');
  assert.equal(res.status, 200);
  assert.equal(sessions.has(sessionKey('abc')), false);
});

test('preferences require the internal key and a user', async () => {
  const { app } = build();
  assert.equal((await request(app).get('/preferences')).status, 401);
  assert.equal((await request(app).get('/preferences').set('x-internal-key', KEY)).status, 401);
  const ok = await request(app)
    .get('/preferences')
    .set('x-internal-key', KEY)
    .set('x-user-id', 'u1');
  assert.deepEqual(ok.body, {
    customInstructions: 'Be brief',
    defaultAgent: 'auto',
    webContext: true,
  });
});

test('preferences validate input strictly', async () => {
  const { app } = build();
  const put = (body) =>
    request(app).put('/preferences').set('x-internal-key', KEY).set('x-user-id', 'u1').send(body);
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ defaultAgent: 'hacker' })).status, 400);
  assert.equal((await put({ role: 'admin' })).status, 400);
  assert.equal((await put({ customInstructions: 'x'.repeat(1501) })).status, 400);
  const ok = await put({ defaultAgent: 'coding', customInstructions: '  Answer in French  ' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.defaultAgent, 'coding');
  assert.equal(ok.body.customInstructions, 'Answer in French');
});

test('webContext can be switched off and must be a boolean', async () => {
  const { app } = build();
  const put = (body) =>
    request(app).put('/preferences').set('x-internal-key', KEY).set('x-user-id', 'u1').send(body);
  const off = await put({ webContext: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.webContext, false);
  assert.equal((await put({ webContext: 'no' })).status, 400);
});
