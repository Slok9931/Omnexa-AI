import redis from "../../../shared/redis/redis.js";
import { getMessages } from "../utils/getMessages.js";

export const getMemory = async (conversationId) => {
    const key = `memory:${conversationId}`;
    const memory = await redis.get(key);
    if (memory) {
        return JSON.parse(memory);
    }
    const messages = await getMessages(conversationId);
    await redis.set(key, JSON.stringify(messages), 'EX', 60 * 60 * 24);
    return messages;
}

export const addMessage = async (conversationId, role, message) => {
    const key = `memory:${conversationId}`;
    const memory = await redis.get(key);
    const messages = memory ? JSON.parse(memory) : [];
    messages.push({ role, content: message });
    if(messages.length > 25) {
        messages.shift();
    }
    await redis.set(key, JSON.stringify(messages), 'EX', 60 * 60 * 24);
}