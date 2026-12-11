import request from 'supertest';
import { createApp } from '../app.js';
import { graph } from '../graph/graph.js';
import { createTurnService } from '../services/turn.service.js';
import { AppError } from '../../../shared/errors.js';

export const silent = { error() {}, warn() {}, info() {} };
export const CONVO = 'a'.repeat(24);

/**
 * Scripted model. `invoke` answers via `reply(promptText)`; `stream` yields `words`.
 * Every prompt it receives is recorded in `calls`.
 */
export const createFakeModel = ({ reply = () => 'chat', words = ['ok'] } = {}) => {
  const calls = [];
  return {
    calls,
    invoke: async (input) => {
      const text = typeof input === 'string' ? input : JSON.stringify(input);
      calls.push(text);
      return { content: reply(text) };
    },
    stream: async function* (messages) {
      calls.push(messages);
      for (const word of words) yield { content: word };
    },
  };
};

export const createFakeChatClient = ({
  stored = [{ _id: '1', role: 'user', content: 'x' }],
} = {}) => {
  const saved = [];
  let seq = 100;
  return {
    saved,
    getMessages: async () => stored,
    saveMessage: async (_user, message) => {
      const row = {
        _id: String(++seq).padStart(24, '0'),
        images: [],
        artifacts: [],
        sources: [],
        ...message,
      };
      saved.push(row);
      return row;
    },
    deleteMessage: async () => {},
    renameConversation: async () => {},
  };
};

export const buildApp = ({ chatClient = createFakeChatClient(), preferences = {} } = {}) => {
  const turns = createTurnService({
    graph,
    logger: silent,
    chatClient,
    authClient: { getPreferences: async () => preferences },
  });
  return { app: createApp({ config: { NODE_ENV: 'test' }, logger: silent, turns }), chatClient };
};

export const parseSSE = (text) =>
  text
    .split('\n\n')
    .filter((frame) => frame.startsWith('event:'))
    .map((frame) => ({
      event: /^event: (.+)$/m.exec(frame)[1],
      data: JSON.parse(/^data: (.+)$/m.exec(frame)[1]),
    }));

export const streamTurn = (app, body, user = 'u1') =>
  request(app)
    .post('/chat/stream')
    .set('x-user-id', user)
    .send({ conversationId: CONVO, ...body })
    .buffer(true)
    .parse((res, cb) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => cb(null, data));
    });

export { AppError };

/** A real 1x1 PNG, for tests that embed pictures. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
