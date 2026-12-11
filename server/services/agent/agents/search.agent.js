import { getRecentSearchTool, getSearchTool, getVendorSearchTool, vendorDomainFor } from '../config/tavily.js';
import { getRuntime } from './runtime.js';

const MAX_RESULTS = 5;
const MAX_CHARS = 1200;
const SNIPPET_CHARS = 280;

// Questions about the current state of something need pages from this year.
const RECENCY_INTENT =
  /\b(latest|newest|current|currently|today|this (?:week|month|year)|as of|most recent|just released|release date)\b/i;

// Tavily's index carries syndicated posts and Q&A scrapers that repeat an old
// answer verbatim, which is how a question about the current release ends up
// citing a two-year-old number. Trusted sources are cited first, known-weak ones
// last, and everything else keeps the order Tavily returned, so a small result
// set is reordered but never emptied.
const TRUSTED_HOSTS = [
  'python.org',
  'nodejs.org',
  'github.com',
  'developer.mozilla.org',
  'wikipedia.org',
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'nature.com',
  'arxiv.org',
];

const WEAK_HOSTS = [
  'linkedin.com',
  'glarity.app',
  'quora.com',
  'pinterest.com',
  'facebook.com',
  'brainly.com',
  'slideshare.net',
];

const hostOf = (url = '') => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

const matchesHost = (host, list) => list.some((domain) => host === domain || host.endsWith(`.${domain}`));

/** Stable sort: trusted hosts first, weak hosts last, ties keep Tavily's order. */
const rankBySource = (results, priority = new Set()) =>
  results
    .map((result, index) => {
      const host = hostOf(result.url);
      // Pages fetched straight from the vendor outrank every other host, because
      // for "latest <product>" that is the only place the current version is
      // written down.
      const weight = priority.has(result.url)
        ? -1
        : matchesHost(host, WEAK_HOSTS)
          ? 2
          : matchesHost(host, TRUSTED_HOSTS)
            ? 0
            : 1;
      return { result, index, weight };
    })
    .sort((a, b) => a.weight - b.weight || a.index - b.index)
    .map(({ result }) => result);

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
    let rawResults = response.results || [];
    // "Latest", "current", "as of now": the default index will happily rank a
    // two-year-old page first, so ask again inside a 90-day window and put those
    // results in front. The general results stay as background, and duplicates
    // collapse below.
    let vendorUrls = new Set();
    if (RECENCY_INTENT.test(state.rawPrompt)) {
      // Ask the vendor directly first: for "latest <product>" the release page on
      // the vendor's own site is the only place the current version is written.
      const vendor = vendorDomainFor(state.rawPrompt);
      if (vendor) {
        try {
          // "release notes" returned the vendor's homepage, which carries no
          // version number, so the query names the domain and asks for the
          // version page directly.
          const own = await getVendorSearchTool(vendor).invoke({
            query: `${state.rawPrompt} latest version release notes site:${vendor}`,
          });
          vendorUrls = new Set((own.results || []).map((result) => result.url));
          rawResults = [...(own.results || []), ...rawResults];
        } catch (error) {
          console.error('Vendor search failed:', error.message); // eslint-disable-line no-console
        }
      }
      try {
        const fresh = await getRecentSearchTool().invoke({ query: state.rawPrompt });
        rawResults = [...(fresh.results || []), ...rawResults];
      } catch (error) {
        console.error('Recency search failed:', error.message); // eslint-disable-line no-console
      }
    }
    // One page can arrive several times under different anchors, so the key is
    // the host and path rather than the full URL.
    const seen = new Set();
    const urlKey = (value = '') => {
      try {
        const { hostname, pathname } = new URL(value);
        // The same page also arrives per locale (/pt-br/about, /fr/about), so the
        // key drops a leading language segment as well as the anchor.
        const path = pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i, '').replace(/\/$/, '');
        return `${hostname.replace(/^www\./, '')}${path}`;
      } catch {
        return value;
      }
    };
    const ranked = rankBySource(rawResults, vendorUrls).filter(({ url }) =>
      url && !seen.has(urlKey(url)) ? seen.add(urlKey(url)) : false,
    );
    // When the best result comes from a trusted host, spend the remaining slots on
    // that host's other pages before letting an aggregator in. One nodejs.org
    // releases page is a better second source than four different blogs.
    const leadHost = hostOf(ranked[0]?.url);
    const ordered = matchesHost(leadHost, TRUSTED_HOSTS)
      ? [
          ...ranked.filter((result) => hostOf(result.url) === leadHost),
          ...ranked.filter((result) => hostOf(result.url) !== leadHost),
        ]
      : ranked;
    const results = ordered
      .slice(0, MAX_RESULTS)
      // The publication date travels with the text so the answer can say when a
      // source was written instead of presenting an old page as current.
      .map(({ title, url, content = '', published_date: published }) => ({
        title,
        url,
        content: published
          ? `${content.slice(0, MAX_CHARS)}\n(Published ${published})`
          : content.slice(0, MAX_CHARS),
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
