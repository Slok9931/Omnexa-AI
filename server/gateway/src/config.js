import 'dotenv/config';
import { z } from 'zod';
import { loadEnv, positiveInt } from '../../shared/config/env.js';

export const loadConfig = (source = process.env) =>
  loadEnv(
    {
      PORT: positiveInt(8000),
      CLIENT_URL: z.string().default('http://localhost:5173'),
      AUTH_SERVICE_URL: z.string().url(),
      CHAT_SERVICE_URL: z.string().url(),
      AGENT_SERVICE_URL: z.string().url(),
      // Comma-separated emails that may open the developer page. Empty means nobody.
      DEVELOPER_EMAILS: z.string().default(''),
      AGENT_RATE_LIMIT_MAX: positiveInt(40),
      AGENT_RATE_LIMIT_WINDOW_SECONDS: positiveInt(600),
      AUTH_RATE_LIMIT_MAX: positiveInt(20),
      AUTH_RATE_LIMIT_WINDOW_SECONDS: positiveInt(300),
      // "Test my API key" makes a real call to a third-party provider, so it is throttled per user.
      LLM_TEST_RATE_LIMIT_MAX: positiveInt(10),
      LLM_TEST_RATE_LIMIT_WINDOW_SECONDS: positiveInt(600),
    },
    { service: 'gateway', source },
  );
