import Conversation from '../models/conversation.model.js';
import Message from '../models/message.model.js';

export const createConversation = async (req, res) => {
    try {
        const userId = req.headers['x-user-id'];
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized: user ID not found' });
        }
        const conversation = await Conversation.create({ userId });
        return res.status(200).json(conversation);
    } catch (error) {
        return res.status(500).json({ message: `Error creating conversation: ${error.message}` });
    }
}

export const updateConversation = async (req, res) => {
    try {
        const { id, title } = req.body;
        const conversation = await Conversation.findByIdAndUpdate(id, { title });
        return res.status(200).json(conversation);
    } catch (error) {
        return res.status(500).json({ message: `Error updating conversation: ${error.message}` });
    }
}

export const getConversations = async (req, res) => {
    try {
        const userId = req.headers['x-user-id'];
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized: user ID not found' });
        }
        const conversations = await Conversation.find({ userId }).sort({ updatedAt: -1 });
        return res.status(200).json(conversations);
    } catch (error) {
        return res.status(500).json({ message: `Error fetching conversations: ${error.message}` });
    }
}

export const saveMessage = async (req, res) => {
    try {
        const { conversationId, role, content, images, artifacts } = req.body;
        const message = await Message.create({ conversationId, role, content, images, artifacts });
        return res.status(200).json(message);
    } catch (error) {
        return res.status(500).json({ message: `Error saving message: ${error.message}` });
    }
}

export const getMessages = async (req, res) => {
    try {
        const { conversationId } = req.body;
        const messages = await Message.find({ conversationId }).sort({ createdAt: 1 });
        return res.status(200).json(messages);
    } catch (error) {
        return res.status(500).json({ message: `Error fetching messages: ${error.message}` });
    }
}