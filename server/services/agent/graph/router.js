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
/**
 * The routing decision on its own, so the developer page can test it without
 * running a whole turn. Returns the plan and how it was reached:
 * forced (chosen in the UI), rules (one obvious deliverable), planner (the
 * model decided) or fallback (the planner failed or said nothing usable).
 * `config` is the running turn's config: it carries the user's own model, if they chose one.
 * Without it (the developer page) the free model plans.
 */
export const decideRoute = async ({ prompt, agent, hasDocuments, history, config }) => {
  const forced = parseAgentName(agent);
  const hits = forced ? [] : detectAgents(prompt);

  let plan = [];
  let via = 'planner';
  if (forced) {
    plan = [{ agent: forced, task: prompt }];
    via = 'forced';
  } else if (hits.length === 1 && !needsPlanner(prompt, hits)) {
    plan = [{ agent: hits[0], task: prompt }];
    via = 'rules';
  } else {
    try {
      const llm = await getModel('router', config);
      const response = await llm.invoke(
        buildRoutingPrompt({ query: prompt.slice(0, 2000), hasDocuments, history, hits }),
      );
      plan = parsePlan(contentToText(response.content), { prompt, hasDocuments });
    } catch {
      plan = [];
    }
    // The planner failed but the prompt itself names the deliverables.
    if (!plan.length && hits.length) {
      plan = planFromHits(hits, prompt);
      via = 'fallback';
    }
  }
  if (!plan.length) {
    plan = [{ agent: 'chat', task: prompt }];
    via = 'fallback';
  }
  return { plan, via };
};

export const router = async (state, config) => {
  const { emit } = getRuntime(config);
  const prompt = state.rawPrompt;
  const { plan, via } = await decideRoute({
    prompt,
    agent: state.agent,
    hasDocuments: state.hasDocuments,
    history: state.messages,
    config,
  });
  const agents = plan.map((step) => step.agent);
  emit('meta', plan.length > 1 ? { agent: agents[0], agents } : { agent: agents[0] });
  return { plan, stepIndex: 0, userPrompt: prompt, agent: agents[0], routeVia: via };
};
