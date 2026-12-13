import {
  getRecentSearchTool,
  getSearchTool,
  getVendorSearchTool,
  vendorFor,
} from '../config/tavily.js';
import axios from 'axios';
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

const matchesHost = (host, list) =>
  list.some((domain) => host === domain || host.endsWith(`.${domain}`));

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
 * Reads the vendor's own release page and turns it into one source. The search
 * index keeps returning the vendor's homepage, which says what the product is
 * and not which version is current, so the page that carries the number is
 * fetched directly.
 */
const VERSION_TOKEN = /\bv?(\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)\b/g;
const DATE_TOKEN =
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b/;

/**
 * Picks the version the vendor page itself labels as current. A plain "highest
 * number on the page" is wrong: python.org mentions 3.16 above 3.15.3, and
 * nodejs.org lists v27 as the alpha above v26 as the latest LTS. So a version
 * counts when a word like latest, current, stable, LTS or download sits right
 * before or after it, and the plain highest number is only the fallback.
 */
const versionFacts = (text) => {
  const hits = [];
  for (const match of text.matchAll(VERSION_TOKEN)) {
    const parts = match[1].split('.').map(Number);
    if (parts[0] > 99) continue;
    const before = text.slice(Math.max(0, match.index - 45), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 30);
    const rank = /latest|current|stable|\blts\b/i.test(after)
      ? 0
      : /download|latest|current|stable|release/i.test(before)
        ? 1
        : 9;
    hits.push({ raw: match[1], index: match.index, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || a.index - b.index);
  const best = hits[0];
  if (!best) return null;
  const near = text.slice(Math.max(0, best.index - 40), best.index + 160);
  return { version: best.raw, labeled: best.rank < 9, date: DATE_TOKEN.exec(near)?.[0] ?? null };
};

/**
 * Reads the vendor's own release page. The search index keeps returning the
 * vendor's homepage, which says what the product is and not which version is
 * current, so the page that carries the number is fetched and reduced to a
 * plain statement the model can quote.
 */
const fetchVendorPage = async (url, signal) => {
  try {
    const { data } = await axios.get(url, {
      timeout: 8000,
      responseType: 'text',
      signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OmnexaAI/1.0)' },
    });
    const text = String(data)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    const facts = versionFacts(text);
    if (!facts) return null;
    const headline = facts.labeled
      ? `The vendor's own page at ${url} names ${facts.version} as the current version.`
      : `The highest version number on the vendor's own page at ${url} is ${facts.version}.`;
    const dateLine = facts.date
      ? ` That page gives the date as ${facts.date}.`
      : ' That page states no release date, so do not give one.';
    const start = Math.max(0, text.search(/\b\d+\.\d+(?:\.\d+)?\b/) - 200);
    return {
      content: `${headline}${dateLine}\n\n${text.slice(start, start + MAX_CHARS)}`,
      version: facts.version,
    };
  } catch {
    return null;
  }
};

/**
 * Looks the question up on the web, then hands the results to the chat agent.
 * The same results are sent to the client as `sources` so answers can show
 * where they came from.
 */
export const searchAgent = async (state, config) => {
  const { emit, signal } = getRuntime(config);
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
      const vendor = vendorFor(state.rawPrompt);
      if (vendor) {
        try {
          // Aim at the page that states the current version when the table knows
          // one; otherwise fall back to asking the domain for release notes.
          const own = await getVendorSearchTool(vendor.domain).invoke({
            query: `${state.rawPrompt} release notes`,
          });
          vendorUrls = new Set((own.results || []).map((result) => result.url));
          rawResults = [...(own.results || []), ...rawResults];
          // The page the table points at carries the version itself, so it beats
          // whatever the index returned for the same site.
          if (vendor.page) {
            const page = await fetchVendorPage(vendor.page, signal);
            if (page) {
              vendorUrls.add(vendor.page);
              // Drop the vendor's own search hits: for nodejs.org those are
              // per-release blog posts ("Node.js 26.13.0 (LTS)"), which read as
              // the newest LTS and pull the answer to an older patch. The version
              // goes in the title too, because a result titled with a number wins
              // the model's attention over one that carries it only in the body.
              rawResults = [
                {
                  title: `${vendor.domain} release page (current version ${page.version})`,
                  url: vendor.page,
                  content: page.content,
                },
                ...rawResults.filter((result) => hostOf(result.url) !== vendor.domain),
              ];
            }
          }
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
    const evidence = results.map(({ title, content }) => `${title}\n${content}`).join('\n\n');
    return { searchResults: { results }, sources, images: response.images || [], evidence };
  } catch (error) {
    console.error('Search failed:', error.message); // eslint-disable-line no-console
    emit('status', { message: 'Search is unavailable, answering from general knowledge…' });
    return { searchResults: { results: [] }, sources: [], images: [] };
  }
};
