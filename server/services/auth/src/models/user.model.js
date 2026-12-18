import mongoose from 'mongoose';
import { AGENT_CHOICES } from '../../../../shared/agents.js';
import { LLM_PROVIDERS, LLM_SLOTS } from '../../../../shared/llm.js';

export const MAX_INSTRUCTIONS_LENGTH = 1500;

const preferencesSchema = new mongoose.Schema(
  {
    customInstructions: { type: String, default: '', maxlength: MAX_INSTRUCTIONS_LENGTH },
    defaultAgent: { type: String, enum: AGENT_CHOICES, default: 'auto' },
    // Let pdf/ppt/diagram/coding run a quick web search first when it would help.
    webContext: { type: Boolean, default: true },
  },
  { _id: false },
);

// Bring-your-own-key settings. Kept out of `preferences` on purpose: preferences are
// returned to the browser wholesale, and `select: false` keeps this out of every
// query that does not ask for it by name.
const llmSchema = new mongoose.Schema(
  {
    // provider -> AES-256-GCM sealed API key (see llmVault.js). Never plaintext.
    keys: new mongoose.Schema(Object.fromEntries(LLM_PROVIDERS.map((p) => [p, String])), {
      _id: false,
    }),
    // slot (auto / an agent) -> the model that answers the whole turn.
    models: new mongoose.Schema(
      Object.fromEntries(
        LLM_SLOTS.map((slot) => [
          slot,
          new mongoose.Schema(
            {
              provider: { type: String, enum: LLM_PROVIDERS, required: true },
              model: { type: String, required: true, maxlength: 100 },
            },
            { _id: false },
          ),
        ]),
      ),
      { _id: false },
    ),
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    name: String,
    avatar: String,
    preferences: { type: preferencesSchema, default: () => ({}) },
    llm: { type: llmSchema, select: false },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

export default mongoose.models.User ?? mongoose.model('User', userSchema);
