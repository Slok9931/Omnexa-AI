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
      // PDF Q&A (RAG). Optional: without both keys the feature reports itself as disabled.
      GOOGLE_API_KEY: z.string().optional(),
      EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
      MONGODB_URI: z.string().optional(),
      MONGODB_DATABASE: z.string().default('omnexa-rag'),
      MONGODB_COLLECTION: z.string().default('documents'),
      MONGODB_VECTOR_INDEX: z.string().default('omnexa_documents_vector'),
      MAX_PDF_MB: positiveInt(15),
      MAX_PDF_PAGES: positiveInt(300),
      MAX_DOCUMENTS_PER_CONVERSATION: positiveInt(5),
      // Cost controls. A daily token allowance per user (UTC day); 0 turns the limit off.
      DAILY_TOKEN_BUDGET: z.coerce.number().int().nonnegative().default(500000),
      // Developer page: share of finished turns graded by the judge model (0 turns grading off).
      JUDGE_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),
      // Developer page: USD per million tokens by model, as JSON, e.g. {"model":{"input":0.15,"output":0.6}}. Optional.
      MODEL_PRICES: z.string().default(''),
      // How long an identical web search is reused; 0 turns the cache off.
      SEARCH_CACHE_TTL_SECONDS: z.coerce.number().int().nonnegative().default(3600),
    },
    { service: 'agent', source },
  );
