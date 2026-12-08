import { getModel } from '../config/llmModels.js';
import { contentToText } from '../utils/text.js';
import { detectAgent, parseAgentName } from '../utils/routing.js';
import { getRuntime } from '../agents/runtime.js';

const ROUTER_PROMPT = (query) => `You are a router agent.
You are responsible for routing requests to the appropriate agent based on the user's intent.
Rules:
chat: General conversations, explanations, learnings, questions, and answers.
search: Current events, latest information, news, recent developments, internet lookup.
coding: Generate code, debug code, build projects, architecture, API design, code review.
pdf: Questions about generate PDFs or document context.
ppt: Questions about generate PPTs or presentation context.
image: Questions about generate images or image context.
diagram: Flowcharts, sequence diagrams, mind maps, ER diagrams, architecture diagrams.
Return ONLY one word, the agent name: chat, search, coding, pdf, ppt, image or diagram.
User's Query: ${query}`;

/**
 * Picks the agent for this turn.
 *   1. an explicit choice from the UI always wins
 *   2. deterministic rules for unambiguous requests (no LLM call)
 *   3. the LLM router, whose answer is validated against the known agents
 * Anything unrecognised falls back to plain chat instead of crashing the graph.
 */
export const router = async (state, config) => {
  const { emit } = getRuntime(config);
  let agent = parseAgentName(state.agent);

  if (!agent) {
    agent = detectAgent(state.rawPrompt);
    if (!agent) {
      try {
        const llm = await getModel('router');
        const response = await llm.invoke(ROUTER_PROMPT(state.rawPrompt.slice(0, 2000)));
        agent = parseAgentName(contentToText(response.content));
      } catch {
        agent = null;
      }
    }
  }

  agent ??= 'chat';
  emit('meta', { agent });
  return { agent };
};
