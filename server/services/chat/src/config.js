import 'dotenv/config';
import { z } from 'zod';
import { loadEnv, positiveInt } from '../../../shared/config/env.js';

export const loadConfig = (source = process.env) =>
  loadEnv({ PORT: positiveInt(8002), MONGODB_URI: z.string().min(1) }, { service: 'chat', source });
