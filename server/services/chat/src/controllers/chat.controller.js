import { notFound } from '../../../../shared/errors.js';
import { conversationToMarkdown, exportFileName } from '../utils/exportMarkdown.js';

const MAX_LIST = 200;
const DEFAULT_MESSAGE_LIMIT = 200;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Chat use-cases. Every operation is scoped to the authenticated user: a
 * conversation that belongs to someone else is indistinguishable from one that
 * does not exist (404), so ids cannot be probed.
 */
export const createChatController = ({ Conversation, Message, onConversationDeleted, logger }) => {
  const findOwned = async (id, userId) => {
    const conversation = await Conversation.findOne({ _id: id, userId });
    if (!conversation) throw notFound('Conversation not found');
    return conversation;
  };

  return {
    createConversation: async (req, res) => {
      const conversation = await Conversation.create({ userId: req.userId });
      res.json(conversation);
    },

    getConversations: async (req, res) => {
      const { q } = req.valid.query;
      const filter = { userId: req.userId };

      if (q) {
        const owned = await Conversation.find({ userId: req.userId }).select('_id').lean();
        const ids = owned.map((conversation) => conversation._id);
        const byContent = await Message.distinct('conversationId', {
          conversationId: { $in: ids },
          $text: { $search: q },
        });
        filter.$or = [
          { title: { $regex: escapeRegex(q), $options: 'i' } },
          { _id: { $in: byContent } },
        ];
      }

      const conversations = await Conversation.find(filter)
        .sort({ pinned: -1, updatedAt: -1 })
        .limit(MAX_LIST);
      res.json(conversations);
    },

    updateConversation: async (req, res) => {
      const { id, title, pinned } = req.valid.body;
      const updates = {
        ...(title !== undefined && { title }),
        ...(pinned !== undefined && { pinned }),
      };
      // timestamps:false so renaming/pinning does not reorder by "last activity".
      const conversation = await Conversation.findOneAndUpdate(
        { _id: id, userId: req.userId },
        updates,
        {
          returnDocument: 'after',
          timestamps: false,
          runValidators: true,
        },
      );
      if (!conversation) throw notFound('Conversation not found');
      res.json(conversation);
    },

    deleteConversation: async (req, res) => {
      const { id } = req.valid.body;
      await findOwned(id, req.userId);
      await Message.deleteMany({ conversationId: id });
      await Conversation.deleteOne({ _id: id, userId: req.userId });
      // Best effort: related data (e.g. uploaded PDF vectors) is removed too, but a
      // failure there must not turn a successful delete into an error.
      await Promise.resolve(
        onConversationDeleted?.({ userId: req.userId, conversationId: id }),
      ).catch((error) =>
        logger?.warn({ err: error, conversationId: id }, 'conversation cleanup hook failed'),
      );
      res.json({ deleted: true, id });
    },

    saveMessage: async (req, res) => {
      const { conversationId, ...payload } = req.valid.body;
      await findOwned(conversationId, req.userId);
      const message = await Message.create({ conversationId, ...payload });
      await Conversation.updateOne({ _id: conversationId }, { lastMessageAt: new Date() });
      res.json(message);
    },

    getMessages: async (req, res) => {
      const {
        conversationId,
        limit = DEFAULT_MESSAGE_LIMIT,
        includeAttachmentContent,
      } = req.valid.body;
      await findOwned(conversationId, req.userId);
      const query = Message.find({ conversationId }).sort({ createdAt: -1 }).limit(limit);
      if (!includeAttachmentContent) query.select('-attachments.content');
      const latest = await query.lean();
      res.json(latest.reverse());
    },

    deleteMessage: async (req, res) => {
      const { conversationId, messageId } = req.valid.body;
      await findOwned(conversationId, req.userId);
      const { deletedCount } = await Message.deleteOne({ _id: messageId, conversationId });
      if (!deletedCount) throw notFound('Message not found');
      res.json({ deleted: true, id: messageId });
    },

    setFeedback: async (req, res) => {
      const { conversationId, messageId, feedback } = req.valid.body;
      await findOwned(conversationId, req.userId);
      const message = await Message.findOneAndUpdate(
        { _id: messageId, conversationId, role: 'assistant' },
        { feedback },
        { returnDocument: 'after', timestamps: false },
      );
      if (!message) throw notFound('Message not found');
      res.json({ id: message._id, feedback: message.feedback });
    },

    exportConversation: async (req, res) => {
      const { id } = req.valid.query;
      const conversation = await findOwned(id, req.userId);
      const messages = await Message.find({ conversationId: id })
        .sort({ createdAt: 1 })
        .select('-attachments.content')
        .lean();
      res
        .set({
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${exportFileName(conversation.title)}"`,
        })
        .send(conversationToMarkdown(conversation, messages));
    },
  };
};
