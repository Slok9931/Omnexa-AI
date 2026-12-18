import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const loggerPath = fileURLToPath(new URL('../logger.js', import.meta.url));

/** Runs the real logger in a child process and returns what it printed. */
const logLine = (payload) =>
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { createLogger } from ${JSON.stringify(loggerPath)};
       createLogger('test', { level: 'info' }).info(JSON.parse(process.argv[1]), 'hello');`,
      JSON.stringify(payload),
    ],
    { encoding: 'utf8', env: { ...process.env, LOG_PRETTY: 'false' } },
  );

test('the logger redacts users API keys wherever they show up', () => {
  const SECRET = 'sk-ant-SHOULD-NEVER-BE-LOGGED';
  const shapes = [
    { llm: { apiKey: SECRET, provider: 'anthropic' } },
    { config: { apiKey: SECRET } },
    { keys: { openai: SECRET, anthropic: SECRET } },
    { llm: { keys: { openai: SECRET } } },
    { req: { headers: { authorization: `Bearer ${SECRET}`, cookie: SECRET } } },
  ];
  for (const shape of shapes) {
    const out = logLine(shape);
    assert.ok(!out.includes(SECRET), `leaked in ${JSON.stringify(Object.keys(shape))}: ${out}`);
    assert.match(out, /redacted/);
  }
});

test('ordinary fields are still logged', () => {
  const out = logLine({ llm: { provider: 'openai', model: 'gpt-4o' } });
  assert.match(out, /openai/);
  assert.match(out, /gpt-4o/);
});
