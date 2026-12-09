import { StateGraph } from '@langchain/langgraph';
import { agentState } from './state.js';
import { router } from './router.js';
import { chatAgent } from '../agents/chat.agent.js';
import { searchAgent } from '../agents/search.agent.js';
import { codingAgent } from '../agents/coding.agent.js';
import { pdfAgent } from '../agents/pdf.agent.js';
import { pptAgent } from '../agents/ppt.agent.js';
import { imageAgent } from '../agents/image.agent.js';
import { diagramAgent } from '../agents/diagram.agent.js';
import { ragAgent } from '../agents/rag.agent.js';
import { researchAgent } from '../agents/research.agent.js';
import { RESEARCH_AGENTS } from '../utils/research.js';
import { AGENT_IDS } from '../../../shared/agents.js';

const nodes = {
  chat: chatAgent,
  search: searchAgent,
  coding: codingAgent,
  pdf: pdfAgent,
  ppt: pptAgent,
  image: imageAgent,
  diagram: diagramAgent,
  rag: ragAgent,
};

/**
 *   __start__ -> router -> { chat | search | image | rag }            (direct)
 *                        -> research -> { coding | pdf | ppt | diagram }   (silent web context first)
 *   search -> chat (answers from the retrieved sources); everything else ends.
 */
export const buildGraph = () => {
  const workflow = new StateGraph(agentState)
    .addNode('router', router)
    .addNode('research', researchAgent);
  for (const id of AGENT_IDS) workflow.addNode(id, nodes[id]);

  const target = (state) => (AGENT_IDS.includes(state.agent) ? state.agent : 'chat');

  workflow.addEdge('__start__', 'router');
  // pdf / ppt / diagram / coding pass through the silent research step first.
  workflow.addConditionalEdges(
    'router',
    (state) => (RESEARCH_AGENTS.has(target(state)) ? 'research' : target(state)),
    Object.fromEntries([...AGENT_IDS, 'research'].map((id) => [id, id])),
  );
  workflow.addConditionalEdges(
    'research',
    target,
    Object.fromEntries([...RESEARCH_AGENTS].map((id) => [id, id])),
  );
  workflow.addEdge('search', 'chat');
  for (const id of AGENT_IDS.filter((agent) => agent !== 'search')) workflow.addEdge(id, '__end__');

  return workflow.compile();
};

export const graph = buildGraph();
