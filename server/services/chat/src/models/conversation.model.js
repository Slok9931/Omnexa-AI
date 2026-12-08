import mongoose from 'mongoose';

export const DEFAULT_TITLE = 'New Conversation';

const conversationSchema = new mongoose.Schema(
  {
    title: { type: String, default: DEFAULT_TITLE, trim: true, maxlength: 120 },
    userId: { type: String, required: true },
    pinned: { type: Boolean, default: false },
    lastMessageAt: Date,
  },
  { timestamps: true },
);

// Sidebar query: a user's conversations, pinned first, most recent first.
conversationSchema.index({ userId: 1, pinned: -1, updatedAt: -1 });

export default mongoose.models.Conversation ?? mongoose.model('Conversation', conversationSchema);
