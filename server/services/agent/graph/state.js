import { Annotation } from '@langchain/langgraph';

/** Shared state flowing through the graph. Each field is last-write-wins. */
export const agentState = Annotation.Root({
  /** What the user typed. */
  rawPrompt: Annotation(),
  /** rawPrompt plus any attached file contents; what the models read. */
  prompt: Annotation(),
  attachments: Annotation(),
  /** Earlier messages of the conversation (excludes the current prompt). */
  messages: Annotation(),
  instructions: Annotation(),
  conversationId: Annotation(),
  userId: Annotation(),
  /** True when this conversation has uploaded PDFs (lets the router pick the rag agent). */
  hasDocuments: Annotation(),
  agent: Annotation(),
  aiResponse: Annotation(),
  /** Whether the user allows silent web research before pdf/ppt/diagram/coding (default true). */
  webContext: Annotation(),
  /** Formatted notes from that research, added to the agent's prompt. */
  researchContext: Annotation(),
  searchResults: Annotation(),
  sources: Annotation(),
  images: Annotation(),
  artifacts: Annotation(),
});
