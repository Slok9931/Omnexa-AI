import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { getModel } from "../config/llmModels.js";

// Asks the LLM for a JSON outline shared by the PDF and PPT agents.
export const createOutline = async (state, guidance) => {
  const llm = await getModel("document");
  const history = (state.messages || []).slice(-6).map((m) => `${m.role}: ${m.content}`).join("\n");
  const { content } = await llm.invoke([
    new SystemMessage(`${guidance}
Return only JSON: {"title":"","sections":[{"heading":"","paragraphs":[""],"bullets":[""]}]}
Plain text only, no Markdown. Never invent facts. Use the user's language.`),
    new HumanMessage(`Conversation so far:\n${history}\n\nRequest: ${state.prompt}`),
  ]);
  const outline = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1));
  if (!outline.title || !outline.sections?.length) throw new Error("The model returned an empty outline");
  return outline;
};

export const fileResult = (state, { title, format, url }) => ({
  ...state,
  aiResponse: `Your ${format.toUpperCase()} **${title}** is ready.`,
  artifacts: [{ id: Date.now(), type: "File", title, format, url, files: [] }],
});
