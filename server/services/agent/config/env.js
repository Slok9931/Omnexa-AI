import 'dotenv/config';
import { z } from 'zod';
import { loadEnv, positiveInt } from '../../../shared/config/env.js';

export const loadConfig = (source = process.env) =>
  loadEnv(
    {
      PORT: positiveInt(8003),
      CHAT_SERVICE_URL: z.string().url(),
      AUTH_SERVICE_URL: z.string().url(),
      GROQ_API_KEY: z.string().optional(),
      OPENROUTER_API_KEY: z.string().optional(),
      TAVILY_API_KEY: z.string().optional(),
      GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
      GROQ_FAST_MODEL: z.string().optional(),
      CODING_MODEL: z.string().default('deepseek/deepseek-chat'),
      CODING_MAX_TOKENS: positiveInt(6000),
    },
    { service: 'agent', source },
  );
