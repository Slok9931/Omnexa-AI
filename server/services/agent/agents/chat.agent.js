import { getModel } from "../config/llmModels.js";
import { getMemory } from "../config/memory.js";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";

export const chatAgent = async (state) => {
    const llm = await getModel("chat")
    const history = await getMemory(state.conversationId);
    const prompt = `You are Omnexa AI. You are a helpful assistant. You will be provided with a conversation between a human and an AI. Your task is to provide a helpful and informative response to the human's last message. If you don't know the answer, you should respond with "I'm not sure how to help with that." Do not make up an answer. The conversation is as follows:\n\n${state.messages.map(message => `${message.role}: ${message.content}`).join('\n')}\n\nAI:
    Rules: 
    - For simple questions, greetings, and short queries, respond naturally in plain english.
    - For technical, educational, coding, or detailed topics, use clean Markdown.
    Formatting:
    - Use # for titles and ## for sections.
    - Leave a blank line after headings.
    - Use bullet points for lists.
    - Use numbered lists for steps.
    - Use fenced code blocks with language tags for code.
    - Keep paragrpaphs short and readable.
    - Never write headings and contents in the same line.
    - Never generate large walls of text.`;
    const messages = [
        new SystemMessage(prompt),
    ]
    history.forEach(message => {
        if (message.role === 'user') {
            messages.push(new HumanMessage(message.content));
        } else if (message.role === 'assistant') {
            messages.push(new AIMessage(message.content));
        }
    });
    messages.push(new HumanMessage(state.prompt));
    const response = await llm.invoke(messages);
    return {
        ...state,
        aiResponse: response.content,
    }
}