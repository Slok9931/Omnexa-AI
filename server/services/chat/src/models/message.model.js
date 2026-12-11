import mongoose from 'mongoose';

const artifactSchema = new mongoose.Schema(
  {
    id: Number,
    type: String,
    title: String,
    format: String,
    url: String,
    source: String,
    files: [{ name: String, content: String }],
  },
  { _id: false },
);

const sourceSchema = new mongoose.Schema(
  { title: String, url: String, snippet: String, page: Number, documentId: String },
  { _id: false },
);

const attachmentSchema = new mongoose.Schema(
  { name: { type: String, required: true }, size: Number, content: String },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    images: { type: [String], default: [] },
    artifacts: { type: [artifactSchema], default: [] },
    sources: { type: [sourceSchema], default: [] },
    attachments: { type: [attachmentSchema], default: [] },
    agent: String,
    feedback: { type: String, enum: ['up', 'down', null], default: null },
  },
  { timestamps: true },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ content: 'text' });

export default mongoose.models.Message ?? mongoose.model('Message', messageSchema);
