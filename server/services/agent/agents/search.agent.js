import { tool } from "../config/tavily.js";

const MAX_RESULTS = 5;
const MAX_CHARS = 1200;

export const searchAgent = async (state) => {
    try {
        const response = await tool.invoke({ query: state.prompt });
        const results = (response.results || [])
            .slice(0, MAX_RESULTS)
            .map(({ title, url, content }) => ({ title, url, content: content?.slice(0, MAX_CHARS) }));
        return { ...state, searchResults: { results }, images: response.images || [] };
    } catch (error) {
        console.error("Search failed:", error.message);
        return { ...state, searchResults: { results: [] }, images: [] };
    }
};