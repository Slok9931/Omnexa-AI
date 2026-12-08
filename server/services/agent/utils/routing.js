import { AGENT_IDS } from '../../../shared/agents.js';

/**
 * Cheap, high-precision rules that settle obvious requests without an LLM
 * call. Anything ambiguous returns null and falls through to the LLM router.
 * Each rule needs both an action verb and a target noun to avoid false hits
 * such as "explain what a PDF is".
 */
const MAKE = '(?:make|create|generate|build|write|draft|prepare|produce|export|turn)';
const RULES = [
  [
    'ppt',
    new RegExp(
      `\\b${MAKE}\\b[^.?!]{0,60}\\b(?:ppt|pptx|powerpoint|slide ?deck|slides?|presentation)\\b`,
      'i',
    ),
  ],
  ['pdf', new RegExp(`\\b${MAKE}\\b[^.?!]{0,60}\\bpdf\\b`, 'i')],
  [
    'diagram',
    /\b(?:flow ?chart|sequence diagram|er diagram|class diagram|mind ?map|mermaid|architecture diagram|state diagram|gantt)\b/i,
  ],
  [
    'image',
    new RegExp(
      `\\b(?:${MAKE}|draw|paint|design|render|illustrate)\\b[^.?!]{0,40}\\b(?:image|picture|photo|illustration|logo|wallpaper|artwork)\\b`,
      'i',
    ),
  ],
];

export const detectAgent = (prompt = '') =>
  RULES.find(([, pattern]) => pattern.test(prompt))?.[0] ?? null;

/** Accepts only a known agent id; anything else (model rambling) becomes null. */
export const parseAgentName = (raw = '') => {
  const word = String(raw)
    .toLowerCase()
    .match(/[a-z]+/)?.[0];
  return AGENT_IDS.includes(word) ? word : null;
};
