import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp as createAuthApp } from '../../auth/src/app.js';
import { createKeyVault } from '../../auth/src/llmVault.js';
import { createAuthClient } from '../clients/chatClient.js';
import { selectUserLlm } from '../config/llmModels.js';

/**
 * The agent service and the auth service over real HTTP: a user saves a key in
 * Settings, and the agent later receives it, decrypted, for exactly that user.
 */

const INTERNAL = 'k'.repeat(24);
const KEY = 'sk-ant-INTEGRATION-PLAINTEXT-7788';
const silent = { error() {}, warn() {}, info() {} };

const users = { u1: {}, u2: {} };
const User = {
  findById: (id) => ({
    select: (fields) => ({
      lean: async () => {
        const { llm, ...rest } = users[id] ?? {};
        if (!users[id]) return null;
        return String(fields).includes('+llm') ? { ...rest, llm } : rest;
      },
    }),
  }),
  findByIdAndUpdate: (id, update) => ({
    select: (fields) => ({
      lean: async () => {
        Object.assign(users[id], structuredClone(update.$set));
        const { llm, ...rest } = users[id];
        return String(fields).includes('+llm') ? { ...rest, llm } : rest;
      },
    }),
  }),
};

let server;
let authApp;
let authClient;

before(async () => {
  authApp = createAuthApp({
    config: { NODE_ENV: 'test', COOKIE_SAMESITE: 'lax', INTERNAL_API_KEY: INTERNAL },
    logger: silent,
    User,
    redis: {},
    getFirebaseAuth: () => ({}),
    vault: createKeyVault('integration-secret-'.repeat(3)),
    checkKey: async () => ({ models: [] }),
  });
  server = authApp.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  authClient = createAuthClient({
    baseURL: `http://127.0.0.1:${server.address().port}`,
    internalKey: INTERNAL,
  });
});
after(() => server.close());

const settingsApi = (userId) => ({
  put: (body) =>
    request(authApp)
      .put('/preferences/llm')
      .set('x-internal-key', INTERNAL)
      .set('x-user-id', userId)
      .send(body),
});

test('a key saved in Settings reaches the agent decrypted, and selects the right model', async () => {
  const saved = await settingsApi('u1').put({
    keys: { anthropic: KEY },
    models: { auto: { provider: 'anthropic', model: 'claude-sonnet-5-5' } },
  });
  assert.equal(saved.status, 200);

  const settings = await authClient.getLlmSettings('u1');
  assert.equal(settings.keys.anthropic, KEY);

  const plan = selectUserLlm(settings, 'auto');
  assert.equal(plan.lead.provider, 'anthropic');
  assert.equal(plan.lead.model, 'claude-sonnet-5-5');
  assert.equal(plan.lead.apiKey, KEY);
  assert.equal(
    selectUserLlm(settings, 'chat'),
    null,
    'a specific agent without its own model stays on the free models',
  );
});

test("one user's keys are never handed over for another user", async () => {
  const other = await authClient.getLlmSettings('u2');
  assert.deepEqual(other, { keys: {}, models: {} });
});

test('the ordinary preferences call the agent already makes still carries no keys', async () => {
  const preferences = await authClient.getPreferences('u1');
  assert.ok(!JSON.stringify(preferences).includes(KEY));
  assert.ok(!('llm' in preferences) && !('keys' in preferences));
});

test('an unknown user is an error for the agent, not an empty success', async () => {
  await assert.rejects(
    () => authClient.getLlmSettings('ghost'),
    (error) => error.status === 404,
  );
});

test('the agent client cannot read settings without the internal key', async () => {
  const stranger = createAuthClient({
    baseURL: `http://127.0.0.1:${server.address().port}`,
    internalKey: 'wrong-key-wrong-key-wrong',
  });
  await assert.rejects(
    () => stranger.getLlmSettings('u1'),
    (error) => error.status === 401,
  );
});
