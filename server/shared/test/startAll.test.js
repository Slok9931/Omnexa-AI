import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startAll } from '../startAll.js';

const quiet = { info() {}, error() {} };
const services = [
  { name: 'a', entry: '../services/a.js', port: 8001, urlKey: 'A_URL' },
  { name: 'b', entry: '../services/b.js', port: 8002, urlKey: 'B_URL' },
];
const gateway = { name: 'gateway', entry: '../gateway.js' };

/** Records the PORT each module sees at the moment it is imported. */
const recorder = (seen) => (env) => async (url) => {
  seen.push([url.split('/').pop(), env.PORT]);
};

test('internal services get fixed ports, the gateway gets the public PORT and starts last', async () => {
  const env = { PORT: '10000' };
  const seen = [];
  const result = await startAll({
    env,
    internal: services,
    gateway,
    importer: recorder(seen)(env),
    log: quiet,
  });
  assert.deepEqual(seen, [
    ['a.js', '8001'],
    ['b.js', '8002'],
    ['gateway.js', '10000'],
  ]);
  assert.deepEqual(result, { publicPort: 10000, ports: { a: 8001, b: 8002 } });
  assert.equal(env.PORT, '10000', 'PORT is left as Render set it');
});

test('services find each other on loopback unless the environment already says where they are', async () => {
  const env = { PORT: '10000', B_URL: 'http://other-host:9000' };
  await startAll({ env, internal: services, gateway, importer: async () => {}, log: quiet });
  assert.equal(env.A_URL, 'http://127.0.0.1:8001');
  assert.equal(env.B_URL, 'http://other-host:9000');
});

test("without a PORT it falls back to Render's default public port", async () => {
  const env = {};
  const result = await startAll({
    env,
    internal: services,
    gateway,
    importer: async () => {},
    log: quiet,
  });
  assert.equal(result.publicPort, 10000);
});

test('a public PORT that collides with an internal service is rejected before anything starts', async () => {
  const seen = [];
  await assert.rejects(
    startAll({
      env: { PORT: '8002' },
      internal: services,
      gateway,
      importer: async (u) => seen.push(u),
      log: quiet,
    }),
    /reserved for the internal b service/,
  );
  assert.deepEqual(seen, []);
});

test('if one service fails to start, nothing after it is started and the error surfaces', async () => {
  const started = [];
  const importer = async (url) => {
    started.push(url.split('/').pop());
    if (url.endsWith('a.js')) throw new Error('Invalid environment configuration for a');
  };
  await assert.rejects(
    startAll({ env: { PORT: '10000' }, internal: services, gateway, importer, log: quiet }),
    /Invalid environment configuration for a/,
  );
  assert.deepEqual(started, ['a.js']);
});
