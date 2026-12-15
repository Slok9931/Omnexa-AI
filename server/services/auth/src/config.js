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
    },
    { service: 'auth', source },
  );
