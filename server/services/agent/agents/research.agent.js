import { getModel } from '../config/llmModels.js';
import { getSearchTool } from '../config/tavily.js';
import {
  buildPlannerPrompt,
  formatResearch,
  parsePlan,
  RESEARCH_AGENTS,
} from '../utils/research.js';
import { contentToText } from '../utils/text.js';
import { getRuntime } from './runtime.js';

const MAX_RESULTS = 5;
const MAX_CHARS = 1200;
const SNIPPET_CHARS = 280;

/**
 * Silent research step that runs before pdf / ppt / diagram / coding.
 *
 * It never produces output for the user. A fast model first decides whether a
 * search would help and writes a focused query; if so the results become
 * "background research" in the agent's prompt and are listed as sources.
 *
 * Skipped when: the user turned web context off, the agent is not one that
 * benefits, files are attached (the user supplied the material), or an earlier
 * step of a multi-agent plan already researched. Any
 * failure simply means the agent runs without research.
 */
export const researchAgent = async (state, config) => {
  const { emit, signal } = getRuntime(config);

  if (!RESEARCH_AGENTS.has(state.agent)) return {};
  if (state.webContext === false) return {};
  if (state.attachments?.length) return {};
  // An earlier step of the plan (a web search, say) already gathered material.
  if (state.researchContext) return {};

  let plan;
  try {
    const llm = await getModel('router', config);
    const response = await llm.invoke(
      buildPlannerPrompt({ agent: state.agent, prompt: state.rawPrompt, history: state.messages }),
      { signal },
    );
    plan = parsePlan(contentToText(response.content));
  } catch {
    return {};
  }
  if (!plan.search) return {};

  emit('status', { message: `Researching: ${plan.query}…` });
  try {
    const response = await getSearchTool().invoke({ query: plan.query });
    const results = (response.results || [])
      .slice(0, MAX_RESULTS)
      .map(({ title, url, content = '' }) => ({
        title,
        url,
        content: content.slice(0, MAX_CHARS),
      }));
    if (!results.length) return {};

    const sources = results.map(({ title, url, content }) => ({
      title,
      url,
      snippet: content.slice(0, SNIPPET_CHARS),
    }));
    emit('sources', { sources });
    return { researchContext: formatResearch(results), sources };
  } catch (error) {
    console.error('Research failed:', error.message); // eslint-disable-line no-console
    emit('status', { message: 'Web research is unavailable, continuing without it…' });
    return {};
  }
};
