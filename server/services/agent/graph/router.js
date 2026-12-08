import { getModel } from "../config/llmModels.js";

export const router = async (state) => {
    if(state.agent && state.agent !== 'auto') {
        return state;
    }
    const llm = await getModel("router");
    const prompt = `You are a router agent.
    You are responsible for routing requests to the appropriate agent based on the user's intent.
    You have access to the following agents:
    - chat
    - search
    - coding
    - pdf
    - ppt
    - image
    Rules:
    chat: General conversations, explanations, learnings, questions, and answers.
    search: Current events, latest information, news, recent developments, internet lookup.
    coding: Generate code, debug code, build projects, architecture, API design, code review.
    pdf: Questions about generate PDFs or document context.
    ppt: Questions about generate PPTs or presentation context.
    image: Questions about generate images or image context.
    Based on the user's intent, you will route the request to the appropriate agent.
    You will return only one word, which is the name of the agent to route to.
    Return ONLY one word: 
    chat
    search
    coding
    pdf
    ppt
    image
    User's Query: ${state.prompt}`

    const response = await llm.invoke(prompt)
    return {
        ...state,
        agent: response.content.trim().toLowerCase()
    }
}