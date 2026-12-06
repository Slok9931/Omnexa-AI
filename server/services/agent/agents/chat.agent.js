import { getModel } from "../config/llmModels.js";

export const chatAgent = async (state) => {
    const llm = await getModel("chat")
    const prompt = `You are Omnexa AI, a large language model trained by OpenAI. You are a helpful assistant. You will be provided with a conversation between a human and an AI. Your task is to provide a helpful and informative response to the human's last message. If you don't know the answer, you should respond with "I'm not sure how to help with that." Do not make up an answer. The conversation is as follows:\n\n${state.messages.map(message => `${message.role}: ${message.content}`).join('\n')}\n\nAI:`;
    const response = await llm.invoke([
        {
            "role": "system",
            "content": prompt,
        },
        {
            role:"human",
            content: state.prompt
        }
    ]);
    return {
        ...state,
        aiResponse: response.content,
    }
}