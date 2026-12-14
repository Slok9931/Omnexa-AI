import { Annotation } from '@langchain/langgraph';

const concat = () => ({
  reducer: (left, right) => (right?.length ? [...(left ?? []), ...right] : (left ?? [])),
  default: () => [],
});

/** Keeps every source once, in the order first seen. */
const mergeSources = () => ({
  reducer: (left, right) => {
    const seen = new Set();
    return [...(left ?? []), ...(right ?? [])].filter((source) => {
      const key = `${source.url ?? ''}|${source.title ?? ''}|${source.page ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },
  default: () => [],
});

/**
 * Shared state flowing through the graph.
 *
 * Plain fields are last-write-wins. The fields marked "accumulates" collect
 * what every step of a multi-agent plan produces, so a PDF step can still see
 * the diagram an earlier step drew.
 */
export const agentState = Annotation.Root({
  /** What the user typed, unchanged for the whole turn. */
  userPrompt: Annotation(),
  /** The instruction the current agent works on. Equals userPrompt unless a plan gave this step its own task. */
  rawPrompt: Annotation(),
  /** rawPrompt plus any attached file contents; what the models read. */
  prompt: Annotation(),
  attachments: Annotation(),
  /** Earlier messages of the conversation (excludes the current prompt), digested by the memory step. */
  messages: Annotation(),
  /** Full preceding assistant text when the user explicitly requests a verbatim document copy. */
  verbatimSource: Annotation(),
  instructions: Annotation(),
  conversationId: Annotation(),
  userId: Annotation(),
  /** True when this conversation has uploaded PDFs (lets the router pick the rag agent). */
  hasDocuments: Annotation(),
  /** The agent running right now. */
  agent: Annotation(),
  /** How the plan was chosen: forced, rules, planner or fallback. Used by the developer page. */
  routeVia: Annotation(),
  /** The text the answer was built from (PDF excerpts or web results). Used to grade faithfulness. */
  evidence: Annotation(),
  /** Ordered steps [{ agent, task }]. One step for most requests; several when agents must team up. */
  plan: Annotation(),
  /** Index of the step being run. */
  stepIndex: Annotation(),
  /** Set when a step failed: the remaining steps are skipped but earlier results are kept. */
  halted: Annotation(),
  /** Accumulates: one entry per finished step { agent, task, text, images, artifacts }. */
  stepResults: Annotation(concat()),
  aiResponse: Annotation(),
  /** Whether the user allows silent web research before pdf/ppt/diagram/coding (default true). */
  webContext: Annotation(),
  /** Formatted notes from web research, added to later agents' prompts. */
  researchContext: Annotation(),
  searchResults: Annotation(),
  /** Accumulates, without duplicates. */
  sources: Annotation(mergeSources()),
  /** Accumulates. */
  images: Annotation(concat()),
  /** Accumulates. */
  artifacts: Annotation(concat()),
});
