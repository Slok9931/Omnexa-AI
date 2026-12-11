import { AGENT_IDS } from '../../../shared/agents.js';
import { contentToText, extractJson, truncate } from '../utils/text.js';
import { parseAgentName } from '../utils/routing.js';

export const MAX_STEPS = 4;

/** Document builders go last: they consume what the other agents produce. */
const DOCUMENT_AGENTS = new Set(['pdf', 'ppt']);

const AGENT_HELP = (
  hasDocuments,
) => `chat: General conversations, explanations, learnings, questions, and answers.
search: Current events, latest information, news, recent developments, internet lookup.
coding: Generate code, debug code, build projects, architecture, API design, code review.
pdf: Questions about generate PDFs or document context.
ppt: Questions about generate PPTs or presentation context.
image: Questions about generate images or image context.
diagram: Flowcharts, sequence diagrams, mind maps, ER diagrams, architecture diagrams.${
  hasDocuments
    ? "\nrag: The user uploaded PDF document(s) to this conversation. Choose rag for questions about their contents: summaries, facts, 'in the document', 'according to the file'. Not for general questions or for creating new files."
    : ''
}`;

/** Prompt for the planner: one agent for most requests, several when they must team up. */
export const buildRoutingPrompt = ({ query, hasDocuments, history = [], hits = [] }) => {
  const recent = history
    .slice(-4)
    .map((message) => `${message.role}: ${truncate(message.content ?? '', 400)}`)
    .join('\n');
  return `You are the planner of a team of AI agents. Decide which agent(s) handle the user's request, and in what order.
Rules:
${AGENT_HELP(hasDocuments)}
Planning rules:
- Most requests need exactly ONE agent. Use several only when the user clearly asks for more than one deliverable, or when one agent needs another's output (for example "build a calculator and explain the code in a PDF": coding, then pdf).
- Put agents that gather or create material (search, rag, coding, image, diagram) before agents that package it (pdf, ppt). Their results are passed on automatically.
- pdf and ppt can already embed diagrams and images from the conversation and can create illustrations themselves. Add a separate diagram or image step only when the user wants it as its own deliverable, or it does not exist yet and a diagram is needed.
- At most ${MAX_STEPS} steps. Never use the same agent twice.
- "task" is a complete instruction for that agent, keeping every detail of the user's request that matters for that step.
${hits.length ? `The request mentions these deliverables: ${hits.join(', ')}.\n` : ''}Return ONLY JSON like {"steps":[{"agent":"coding","task":"..."},{"agent":"pdf","task":"..."}]}. For a single agent you may instead return just its name: ${AGENT_IDS.filter((id) => id !== 'rag' || hasDocuments).join(', ')}.
${recent ? `\nRecent conversation:\n${recent}\n` : ''}
User's Query: ${query}`;
};

/** Cleans a plan: known agents only, no repeats, at most MAX_STEPS, documents last. */
export const normalizePlan = (steps, { prompt, hasDocuments }) => {
  const seen = new Set();
  const cleaned = [];
  for (const step of Array.isArray(steps) ? steps : []) {
    const agent = parseAgentName(step?.agent);
    if (!agent || seen.has(agent)) continue;
    if (agent === 'rag' && !hasDocuments) continue;
    seen.add(agent);
    const task = typeof step.task === 'string' && step.task.trim() ? step.task.trim() : prompt;
    cleaned.push({ agent, task: truncate(task, 2_000) });
  }
  const ordered = [
    ...cleaned.filter((step) => !DOCUMENT_AGENTS.has(step.agent)),
    ...cleaned.filter((step) => DOCUMENT_AGENTS.has(step.agent)),
  ];
  return ordered.slice(0, MAX_STEPS);
};

/** Reads the planner's reply: JSON steps, or just an agent name. Returns [] when it is neither. */
export const parsePlan = (content, options) => {
  const text = contentToText(content);
  try {
    const steps = extractJson(text, 'plan').steps;
    const plan = normalizePlan(steps, options);
    if (plan.length) return plan;
  } catch {
    /* not JSON: maybe a bare agent name */
  }
  const agent = parseAgentName(text);
  if (agent === 'rag' && !options.hasDocuments) return [];
  return agent ? [{ agent, task: options.prompt }] : [];
};

/** When the planner is unavailable, deliverables named in the prompt still run, in a sensible order. */
export const planFromHits = (hits, prompt) =>
  normalizePlan(
    hits.map((agent) => ({ agent, task: prompt })),
    { prompt, hasDocuments: false },
  );
