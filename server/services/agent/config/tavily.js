import { TavilySearch } from '@langchain/tavily';

let tool;

/** Built lazily: the constructor throws when TAVILY_API_KEY is missing. */
export const getSearchTool = () => {
  tool ??= new TavilySearch({ maxResults: 5, topic: 'general', includeImages: true });
  return tool;
};

/** Test seam: inject a stand-in search tool (null restores the real one). */
export const setSearchTool = (replacement) => {
  tool = replacement ?? undefined;
};
