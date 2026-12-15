import 'dotenv/config';
import { z } from 'zod';
import { loadEnv, positiveInt } from '../../../shared/config/env.js';

export const loadConfig = (source = process.env) =>
  loadEnv(
    {
      PORT: positiveInt(8001),
      MONGODB_URI: z.string().min(1),
      COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('lax'),
      FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
      FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
      // Seals users' own API keys at rest. Optional: without it, "bring your own key" is switched off.
      KEY_ENCRYPTION_SECRET: z.preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().min(32, 'must be at least 32 characters').optional(),
      ),
    },
    { service: 'auth', source },
  );
