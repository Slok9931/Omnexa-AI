import { getModel } from '../config/llmModels.js';
import { contentToText } from '../utils/text.js';
import { detectAgents, needsPlanner, parseAgentName } from '../utils/routing.js';
import { getRuntime } from '../agents/runtime.js';
import { buildRoutingPrompt, parsePlan, planFromHits } from './plan.js';

/**
 * Decides who works on this turn, as an ordered plan of one or more steps.
 *   1. an explicit choice from the UI is always a single step: that agent
 *   2. one obvious deliverable ("make a PDF about X") goes straight there, no LLM call
 *   3. otherwise the planner LLM chooses one agent, or several that must team up
 *      (it sees the recent conversation, so "now make that a deck" resolves)
 * Anything the planner says that is not a known agent falls back to plain chat
 * instead of crashing the graph.
 */
export const router = async (state, config) => {
  const { emit } = getRuntime(config);
  const prompt = state.rawPrompt;
  const forced = parseAgentName(state.agent);
  const hits = forced ? [] : detectAgents(prompt);

  let plan = [];
  if (forced) {
    plan = [{ agent: forced, task: prompt }];
  } else if (hits.length === 1 && !needsPlanner(prompt, hits)) {
    plan = [{ agent: hits[0], task: prompt }];
  } else {
    try {
      const llm = await getModel('router');
      const response = await llm.invoke(
        buildRoutingPrompt({
          query: prompt.slice(0, 2000),
          hasDocuments: state.hasDocuments,
          history: state.messages,
          hits,
        }),
      );
      plan = parsePlan(contentToText(response.content), {
        prompt,
        hasDocuments: state.hasDocuments,
      });
    } catch {
      plan = [];
    }
    // The planner failed but the prompt itself names the deliverables.
    if (!plan.length && hits.length) plan = planFromHits(hits, prompt);
  }
  if (!plan.length) plan = [{ agent: 'chat', task: prompt }];

  const agents = plan.map((step) => step.agent);
  emit('meta', plan.length > 1 ? { agent: agents[0], agents } : { agent: agents[0] });
  return { plan, stepIndex: 0, userPrompt: prompt, agent: agents[0] };
};
