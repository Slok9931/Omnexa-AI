import axios from 'axios';
import { INTERNAL_KEY_HEADER, USER_ID_HEADER } from '../../../shared/http/internalAuth.js';

/**
 * Tells the agent service to forget a deleted conversation's uploaded PDFs.
 * Returns undefined when no agent URL is configured (the hook is then skipped).
 */
export const createConversationDeletedHook = ({ agentUrl, internalKey, http = axios }) => {
  if (!agentUrl) return undefined;
  return async ({ userId, conversationId }) => {
    await http.delete(`${agentUrl}/documents`, {
      params: { conversationId },
      timeout: 10_000,
      headers: {
        [USER_ID_HEADER]: String(userId),
        ...(internalKey && { [INTERNAL_KEY_HEADER]: internalKey }),
      },
    });
  };
};
