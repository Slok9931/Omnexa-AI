import api from "../utils/axios";

export const getMessages = async (conversationId) =>
  (await api.post("/chat/get-messages", { conversationId })).data;

/** `feedback` is "up", "down" or null (clear). */
export const sendFeedback = async (conversationId, messageId, feedback) =>
  (await api.post("/chat/message-feedback", { conversationId, messageId, feedback })).data;
