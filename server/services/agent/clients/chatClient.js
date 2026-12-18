import { createServiceClient } from './serviceClient.js';

/** Typed wrapper over the chat service's HTTP API. */
export const createChatClient = (options) => {
  const call = createServiceClient({ ...options, name: 'chat' });
  return {
    getMessages: (userId, conversationId, extra = {}) =>
      call({ userId, url: '/get-messages', data: { conversationId, ...extra } }),
    saveMessage: (userId, message) => call({ userId, url: '/save-message', data: message }),
    deleteMessage: (userId, conversationId, messageId) =>
      call({ userId, url: '/delete-message', data: { conversationId, messageId } }),
    renameConversation: (userId, id, title) =>
      call({ userId, url: '/update-conversation', data: { id, title } }),
  };
};

/** Reads user preferences (custom instructions) from the auth service. */
export const createAuthClient = (options) => {
  const call = createServiceClient({ ...options, name: 'auth' });
  return {
    // Preferences are a nice-to-have: never fail a chat turn because of them.
    getPreferences: (userId) =>
      call({ userId, method: 'get', url: '/preferences' }).catch(() => ({})),
    // The user's own API keys and model choices (decrypted, service-to-service only).
    // Unlike preferences this must NOT be swallowed: if a user picked their own model,
    // quietly running on a different one is worse than a clear error.
    getLlmSettings: (userId) => call({ userId, method: 'get', url: '/internal/llm' }),
  };
};
