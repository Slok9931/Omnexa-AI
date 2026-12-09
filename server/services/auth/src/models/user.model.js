import mongoose from 'mongoose';
import { AGENT_CHOICES } from '../../../../shared/agents.js';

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

const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    name: String,
    avatar: String,
    preferences: { type: preferencesSchema, default: () => ({}) },
    lastLoginAt: Date,
  },
  { timestamps: true },
);

export default mongoose.models.User ?? mongoose.model('User', userSchema);
