import { tool } from "../config/tavily.js"
export const searchAgent = async (state) => {
    try{
        const results = await tool.invoke({ query: state.prompt });
        return {
            ...state,
            searchResults: results,
            images: results.images || [],
        }
    } catch (error) {
        return {
            ...state,
            searchResults: [],
            images: [],
        }
    }
}