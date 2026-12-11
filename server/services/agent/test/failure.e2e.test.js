import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { clearModelOverrides, overrideModel } from '../config/llmModels.js';
import { setSearchTool } from '../config/tavily.js';
import { clearMemoryCache } from '../utils/memory.js';
import { FAILURE_REPLY } from '../utils/failure.js';
import { finalize } from '../graph/orchestrator.js';
import {
  buildApp,
  createFakeChatClient,
  createFakeModel,
  parseSSE,
  streamTurn,
} from './helpers.js';

/**
 * A branch's own failure text is for the server log. Whatever a model, a parser
 * or a service writes as its reason, the user reads one short human sentence.
 */

beforeEach(() => {
  clearModelOverrides();
  clearMemoryCache();
  setSearchTool(null);
});
after(() => {
  clearModelOverrides();
  setSearchTool(null);
});

const run = async (body, model) => {
  overrideModel('*', model);
  const { app, chatClient } = buildApp({ chatClient: createFakeChatClient() });
  const events = parseSSE((await streamTurn(app, body)).body);
  return { events, saved: chatClient.saved };
};

const INTERNAL_SENTENCE = 'I only build front-end projects, so a Django backend is out of scope.';

test('a project the builder declines reads as a plain answer, not the model sentence', async () => {
  const model = createFakeModel({
    reply: (text) => {
      if (text.includes('You are an intent classifier')) return 'PROJECT_GENERATION';
      if (text.includes("Omnexa AI's coding agent")) {
        return JSON.stringify({ files: [], error: INTERNAL_SENTENCE });
      }
      return 'chat';
    },
  });

  const { events, saved } = await run(
    { prompt: 'Build me a Django app with login', agent: 'coding' },
    model,
  );

  const answer = saved.at(-1).content;
  assert.ok(!answer.includes(INTERNAL_SENTENCE), 'the model sentence never reaches the reply');
  assert.match(answer, /I could not turn that into a project/);
  assert.ok(!events.some((event) => event.event === 'error'));
});

test('a document request the model declines reads as a plain message', async () => {
  const model = createFakeModel({
    reply: (text) => {
      if (text.includes('You decide whether a web search')) return '{"search": false}';
      if (text.includes("Omnexa AI's PDF agent")) {
        return JSON.stringify({
          error: 'That is not a document request, so I will not write one.',
        });
      }
      return 'chat';
    },
  });

  const { events } = await run({ prompt: 'write me a pdf about tea', agent: 'pdf' }, model);

  const failure = events.find((event) => event.event === 'error');
  assert.ok(failure, 'the user is told something went wrong');
  assert.doesNotMatch(failure.data.message, /not a document request/);
  assert.match(failure.data.message, /couldn't build a document from that request/);
});

test('a failed step in a team plan keeps the work done and drops the internal reason', async () => {
  const model = createFakeModel({
    reply: (text) => {
      if (text.includes('You are the planner')) {
        return JSON.stringify({
          steps: [
            { agent: 'chat', task: 'say hello' },
            { agent: 'pdf', task: 'write a document about tea' },
          ],
        });
      }
      if (text.includes('You decide whether a web search')) return '{"search": false}';
      if (text.includes("Omnexa AI's PDF agent")) return 'I would rather not write that.';
      return 'chat';
    },
    words: ['Hello', ' there'],
  });

  const { events, saved } = await run(
    { prompt: 'Say hello, then write a pdf about tea', agent: 'auto' },
    model,
  );

  const answer = saved.at(-1).content;
  assert.match(answer, /Hello there/, 'the step that worked is kept');
  assert.match(answer, /I could not finish the PDF step/, 'the failed step says so in plain words');
  assert.doesNotMatch(answer, /valid document|no document/, 'the parser detail stays in the log');
  assert.ok(!events.some((event) => event.event === 'error'));
});

test('a turn that fails outright sends the fallback, not the model or service reason', async () => {
  // No streamed words: the answer layer raises "the model returned an empty response".
  const model = createFakeModel({ reply: () => 'chat', words: [] });

  const { events } = await run({ prompt: 'hello there', agent: 'chat' }, model);

  const failure = events.find((event) => event.event === 'error');
  assert.ok(failure);
  assert.equal(failure.data.message, FAILURE_REPLY);
  assert.doesNotMatch(failure.data.message, /model returned an empty response/i);
});

test('a plan whose steps all come back empty still replies', async () => {
  const state = {
    plan: [{ agent: 'chat' }, { agent: 'pdf' }],
    stepResults: [{ text: '' }, { text: '   ' }],
    agent: 'pdf',
  };
  assert.equal((await finalize(state)).aiResponse, FAILURE_REPLY);
});
