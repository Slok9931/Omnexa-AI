import { truncate } from './text.js';
import { collectWork, workBlock } from './work.js';

const STEP_TEXT_CHARS = 3_000;

export const AGENT_LABELS = {
  chat: 'Chat',
  search: 'Web search',
  coding: 'Coding',
  pdf: 'PDF',
  ppt: 'Presentation',
  image: 'Image',
  diagram: 'Diagram',
  rag: 'PDF Q&A',
};

/**
 * Prompt section for an agent that is one step of a multi-agent plan: the
 * user's full request, which step this is, and what the earlier agents
 * produced. Empty for ordinary single-agent turns.
 */
export const collaborationBlock = (state) => {
  const plan = state?.plan ?? [];
  if (plan.length < 2) return '';

  const done = (state.stepResults ?? []).filter((step) => step.text?.trim());
  const lines = [
    '\n\n# Team work',
    '',
    `Several specialist agents are working on this request together (${plan
      .map((step) => AGENT_LABELS[step.agent] ?? step.agent)
      .join(' -> ')}). You are step ${(state.stepIndex ?? 0) + 1} of ${plan.length}.`,
    `The user's full request: ${truncate(state.userPrompt ?? '', 1_500)}`,
    'Do only your own part. Build on what earlier agents produced and stay consistent with it; do not redo it.',
  ];
  if (done.length) {
    lines.push('', 'What earlier agents produced in this turn:');
    for (const step of done) {
      lines.push(
        '',
        `## ${AGENT_LABELS[step.agent] ?? step.agent} agent`,
        truncate(step.text.trim(), STEP_TEXT_CHARS),
      );
    }
  }
  return `${lines.join('\n')}\n`;
};

/**
 * Everything an agent needs to know about work that already exists: this
 * turn's team work and earlier files, diagrams and documents.
 */
export const contextBlocks = (state, options) =>
  `${collaborationBlock(state)}${workBlock(collectWork(state), options)}`;
