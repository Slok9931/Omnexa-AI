import { getModel } from "../config/llmModels.js";

const contentToText = (content) =>
  Array.isArray(content)
    ? content.map((part) => typeof part === "string" ? part : part?.text || "").join("")
    : content;

export const createOutline = async (state, systemPrompt) => {
  const model = await getModel("ppt");
  const history = (state.messages || [])
    .slice(-10)
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");
  const response = await model.invoke(`${systemPrompt}

# Output format

Return only one valid JSON object with this shape:
{"title":"Presentation title","subtitle":"Optional subtitle","sections":[{"heading":"Slide heading","bullets":["Short point"]}]}

Do not wrap the JSON in Markdown fences. Escape newlines and quotation marks inside JSON strings.

# Conversation history

${history || "No earlier messages."}

# User request

${state.prompt}`);
  const text = contentToText(response.content);
  if (typeof text !== "string") {
    throw new Error("The model returned no presentation outline");
  }

  const json = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = json.indexOf("{");
  const end = json.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("The model did not return a valid presentation outline");
  }

  const outline = JSON.parse(json.slice(start, end + 1));
  if (!Array.isArray(outline.sections)) {
    throw new Error("The presentation outline must include a sections array");
  }

  return {
    ...outline,
    title: String(outline.title || "Generated presentation"),
    subtitle: String(outline.subtitle || ""),
    sections: outline.sections.map((section) => ({
      ...section,
      heading: String(section.heading || section.title || "Key points"),
      bullets: Array.isArray(section.bullets)
        ? section.bullets.map((bullet) => typeof bullet === "string" ? bullet : bullet?.text || "").filter(Boolean)
        : [],
    })),
  };
};

export const fileResult = (state, { title, format, url }) => ({
  ...state,
  aiResponse: `Your ${format.toUpperCase()} "${title}" is ready.`,
  images: [],
  artifacts: [{ id: Date.now(), type: "Presentation", title, format, url }],
});