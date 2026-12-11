import { TavilySearch } from '@langchain/tavily';

let tool;

/** Built lazily: the constructor throws when TAVILY_API_KEY is missing. */
export const getSearchTool = () => {
  tool ??= new TavilySearch({ maxResults: 5, topic: 'general', includeImages: true });
  return tool;
};

/**
 * A second tool for questions about the current state of something ("latest",
 * "newest", "this week"). Tavily's default index happily returns a page from two
 * years ago; restricting it to a recent window is the only way to ask it for
 * fresh pages instead.
 */
let recentTool;

export const getRecentSearchTool = () => {
  recentTool ??= new TavilySearch({ maxResults: 5, topic: 'general', days: 90, includeImages: false });
  return recentTool;
};

/** Test seam: inject a stand-in search tool (null restores the real one). */
export const setSearchTool = (replacement) => {
  tool = replacement ?? undefined;
  recentTool = replacement ?? undefined;
};
