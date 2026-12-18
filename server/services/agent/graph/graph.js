import { StateGraph } from '@langchain/langgraph';
import { agentState } from './state.js';
import { router } from './router.js';
import { advance, asStep, dispatch, finalize, memory, routeStep } from './orchestrator.js';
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
import { withAgent } from '../config/llmModels.js';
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
 *   __start__ -> memory -> router (the planner: one or more steps)
 *             -> dispatch -> [research ->] agent -> advance -> dispatch ... -> finalize -> __end__
 *
 * Each step's output stays in the shared state, so a later agent (say the PDF
 * writer) can use what an earlier one made (the code, the diagram, the search
 * results). search is always followed by chat, which writes the cited answer.
 * pdf / ppt / diagram / coding pass through a silent research step first.
 */
export const buildGraph = () => {
  const workflow = new StateGraph(agentState)
    .addNode('memory', memory)
    .addNode('router', router)
    .addNode('dispatch', dispatch)
    // The silent research before an agent is part of that agent's work: it uses that agent's model.
    .addNode('research', (state, config) => researchAgent(state, withAgent(config, state.agent)))
    .addNode('advance', advance)
    .addNode('finalize', finalize);
  for (const id of AGENT_IDS) workflow.addNode(id, asStep(id, nodes[id]));

  workflow.addEdge('__start__', 'memory');
  workflow.addEdge('memory', 'router');
  workflow.addEdge('router', 'dispatch');
  workflow.addConditionalEdges('dispatch', routeStep, [...AGENT_IDS, 'research', 'finalize']);
  workflow.addConditionalEdges('research', (state) => state.agent, [...RESEARCH_AGENTS]);
  workflow.addEdge('search', 'chat');
  for (const id of AGENT_IDS.filter((agent) => agent !== 'search')) workflow.addEdge(id, 'advance');
  workflow.addEdge('advance', 'dispatch');
  workflow.addEdge('finalize', '__end__');

  return workflow.compile();
};

export const graph = buildGraph();
