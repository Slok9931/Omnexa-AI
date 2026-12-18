import { getRuntime } from '../agents/runtime.js';
import { AGENT_LABELS } from '../utils/collaboration.js';
import { FAILURE_REPLY, logBranchFailure } from '../utils/failure.js';
import { choiceFor, withAgent } from '../config/llmModels.js';
import { buildMemory } from '../utils/memory.js';
import { classifyProviderError } from '../utils/providerErrors.js';
import { composePrompt } from '../utils/prompt.js';
import { formatResearch, RESEARCH_AGENTS } from '../utils/research.js';

/**
 * Runs a plan of one or more steps, passing each agent's work on to the next.
 *
 *   memory -> router -> dispatch -> [research ->] agent -> advance -> dispatch ... -> finalize
 *
 * For a single-step plan this behaves exactly like the old one-agent graph:
 * no extra events, no rewritten prompts.
 */

const isMulti = (state) => (state.plan?.length ?? 0) > 1;
const currentStep = (state) => state.plan?.[state.stepIndex];

/** Replaces the stored history with a digested one (artifacts described, old turns summarised). */
export const memory = async (state, config) => ({
  messages: await buildMemory({
    messages: state.messages,
    conversationId: state.conversationId,
    config,
  }),
});

/** Picks the current step. In a team plan, gives the agent its own task and reports progress. */
export const dispatch = async (state, config) => {
  const { emit, signal } = getRuntime(config);
  const step = currentStep(state);
  if (!step || state.halted || signal?.aborted) return {};
  if (!isMulti(state)) return { agent: step.agent };

  const plan = state.plan;
  if (state.stepIndex > 0) {
    const agents = plan.map((s) => s.agent);
    emit('meta', { agent: step.agent, agents });
    // Keeps consecutive streamed answers from running together on screen.
    if (state.stepResults?.some((result) => result.text?.trim())) emit('token', { text: '\n\n' });
  }
  emit('status', {
    message: `Step ${state.stepIndex + 1} of ${plan.length}: ${AGENT_LABELS[step.agent] ?? step.agent}…`,
  });
  const rawPrompt = step.task || state.userPrompt;
  return {
    agent: step.agent,
    rawPrompt,
    prompt: composePrompt(rawPrompt, state.attachments),
  };
};

/** Where to go after dispatch: the step's research (if it benefits), the agent, or the end. */
export const routeStep = (state, config) => {
  const { signal } = getRuntime(config);
  const step = currentStep(state);
  if (!step || state.halted || signal?.aborted) return 'finalize';
  return RESEARCH_AGENTS.has(step.agent) && !state.verbatimSource ? 'research' : step.agent;
};

/** Moves to the next step. Per-step leftovers are cleared so they cannot leak into it. */
export const advance = async (state) => ({
  stepIndex: (state.stepIndex ?? 0) + 1,
  searchResults: null,
});

/** Combines the steps' replies into the one message the user receives. */
export const finalize = async (state) => {
  const results = state.stepResults ?? [];
  if (!isMulti(state)) return {};
  const text = results
    .map((result) => result.text?.trim())
    .filter(Boolean)
    .join('\n\n');
  // Every step came back empty: say so in words rather than sending silence.
  return { aiResponse: text || FAILURE_REPLY, agent: results.at(-1)?.agent ?? state.agent };
};

/**
 * Wraps an agent node so that, in a team plan, its output is recorded as a step
 * result, silent steps are shown to the user, and a failure keeps the work
 * already done instead of discarding the whole turn.
 */
export const asStep = (id, node) => async (state, config) => {
  const multi = isMulti(state);
  const step = currentStep(state);
  const { emit, signal, logger } = getRuntime(config);

  let streamed = false;
  const watched = multi
    ? {
        ...config,
        configurable: {
          ...config?.configurable,
          emit: (event, data) => {
            if (event === 'token') streamed = true;
            emit(event, data);
          },
        },
      }
    : config;

  // From here on, every model call in this step uses the model the user chose for THIS agent.
  const agentId = step?.agent ?? id;
  let output;
  try {
    output = await node(state, withAgent(watched, agentId));
  } catch (error) {
    if (signal?.aborted) throw error;
    // A problem with the user's own key or model is theirs to fix, so say so plainly.
    const providerProblem = classifyProviderError(
      error,
      choiceFor(config?.configurable?.llm, agentId),
    );
    if (!multi) throw providerProblem ?? error;
    const label = AGENT_LABELS[agentId] ?? id;
    // The branch's own reason is for the server log; the user gets plain words.
    logBranchFailure(error, { logger, agent: agentId, step: 'multi' });
    const text =
      providerProblem?.message ??
      `I could not finish the ${label} step. Please try again, or ask in a different way.`;
    emit('token', { text: `${text}\n\n` });
    return {
      halted: true,
      stepResults: [
        { agent: step?.agent ?? id, task: step?.task, text, images: [], artifacts: [] },
      ],
    };
  }

  // The synthesising chat node after a search belongs to the search step; search itself writes no answer.
  if (id === 'search') {
    const results = output.searchResults?.results ?? [];
    return results.length ? { ...output, researchContext: formatResearch(results) } : output;
  }

  if (multi && !streamed && output.aiResponse) emit('token', { text: `${output.aiResponse}\n\n` });
  return {
    ...output,
    stepResults: [
      {
        agent: step?.agent ?? id,
        task: step?.task,
        text: output.aiResponse ?? '',
        images: output.images ?? [],
        artifacts: output.artifacts ?? [],
      },
    ],
  };
};
