import { getSearchTool } from '../config/tavily.js';
import { getRuntime } from './runtime.js';

const MAX_RESULTS = 5;
const MAX_CHARS = 1200;
const SNIPPET_CHARS = 280;

/**
 * Looks the question up on the web, then hands the results to the chat agent.
 * The same results are sent to the client as `sources` so answers can show
 * where they came from.
 */
export const searchAgent = async (state, config) => {
  const { emit } = getRuntime(config);
  emit('status', { message: 'Searching the web…' });
  try {
    const response = await getSearchTool().invoke({ query: state.rawPrompt });
    const results = (response.results || [])
      .slice(0, MAX_RESULTS)
      .map(({ title, url, content = '' }) => ({
        title,
        url,
        content: content.slice(0, MAX_CHARS),
      }));
    const sources = results.map(({ title, url, content }) => ({
      title,
      url,
      snippet: content.slice(0, SNIPPET_CHARS),
    }));
    emit('sources', { sources });
    return { searchResults: { results }, sources, images: response.images || [] };
  } catch (error) {
    console.error('Search failed:', error.message); // eslint-disable-line no-console
    emit('status', { message: 'Search is unavailable, answering from general knowledge…' });
    return { searchResults: { results: [] }, sources: [], images: [] };
  }
};
