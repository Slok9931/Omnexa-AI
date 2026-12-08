import { TavilySearch } from "@langchain/tavily";

export const tool = new TavilySearch({
    maxResults: 10,
    topic: "general",
    includeImages: true,
});
