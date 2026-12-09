/** Agents a conversation turn can be handled by. `auto` lets the router decide. */
export const AGENT_IDS = ['chat', 'search', 'coding', 'pdf', 'ppt', 'image', 'diagram', 'rag'];
export const AGENT_CHOICES = ['auto', ...AGENT_IDS];
