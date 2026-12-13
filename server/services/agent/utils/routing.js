import { AGENT_IDS } from '../../../shared/agents.js';

/**
 * Cheap, high-precision rules that settle obvious requests without an LLM
 * call. Anything ambiguous returns null and falls through to the LLM router.
 * Each rule needs both an action verb and a target noun to avoid false hits
 * such as "explain what a PDF is".
 */
const MAKE = '(?:make|create|generate|build|write|draft|prepare|produce|export|turn)';
const CHART_REQUEST = /\b(?:charts?|graphs?|plots?|histograms?|scatter ?plots?|heat ?maps?)\b/i;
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
    new RegExp(
      `${CHART_REQUEST.source}|\\b(?:flow ?chart|sequence diagram|er diagram|class diagram|mind ?map|mermaid|architecture diagram|state diagram|gantt)\\b`,
      'i',
    ),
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

/**
 * Every deliverable the prompt asks for, in the order it is mentioned.
 * "Draw a diagram and make a PDF of it" -> ['diagram', 'pdf'].
 */
export const detectAgents = (prompt = '') =>
  RULES.map(([agent, pattern]) => [agent, prompt.search(pattern)])
    // A chart is a diagram deliverable. Do not also route it to image
    // generation just because the prompt calls the chart an image or picture.
    .filter(([agent, index]) => index !== -1 && !(agent === 'image' && CHART_REQUEST.test(prompt)))
    .sort((a, b) => a[1] - b[1])
    .map(([agent]) => agent);

const COMPOUND =
  /\b(?:and then|then|after that|afterwards|followed by|along with|as well as|also|plus|finally|and (?:also )?(?:make|create|generate|build|draw|write|give|export|prepare|produce|explain|summari[sz]e|search|research|find|include))\b/i;

/**
 * A single obvious deliverable can go straight to its agent. Several
 * deliverables, or wording that chains tasks ("... and then ..."), is handed
 * to the planner, which may split the request across agents.
 */
export const needsPlanner = (prompt = '', hits = detectAgents(prompt)) =>
  hits.length >= 2 || (hits.length === 1 && COMPOUND.test(prompt));
