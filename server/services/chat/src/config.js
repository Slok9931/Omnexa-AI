import 'dotenv/config';
import { z } from 'zod';
import { loadEnv, positiveInt } from '../../../shared/config/env.js';

export const loadConfig = (source = process.env) =>
  loadEnv(
    {
      PORT: positiveInt(8002),
      MONGODB_URI: z.string().min(1),
      // Optional: lets conversation deletes also remove uploaded PDF data.
      AGENT_SERVICE_URL: z.string().url().optional(),
    },
    { service: 'chat', source },
  );
