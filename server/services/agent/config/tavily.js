import { createHash } from 'node:crypto';
import { TavilySearch } from '@langchain/tavily';

let tool;
let recentTool;
/** Test seam: when set, every search below uses this instead of a real tool. */
let injected = null;
const vendorTools = new Map();
/** Optional result cache (see utils/cache.js). Repeated questions then cost no search credits. */
let searchCache = null;

export const setSearchCache = (cache) => {
  searchCache = cache ?? null;
};

/**
 * Wraps a search tool so identical queries inside the cache window reuse the
 * earlier answer. Only non-empty results are stored, so a failed or empty search
 * is retried next time instead of being remembered.
 */
export const withSearchCache = (kind, tool, cache = searchCache) => {
  if (!cache) return tool;
  return {
    invoke: async (input, ...rest) => {
      const query = String(input?.query ?? '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      if (!query) return tool.invoke(input, ...rest);
      const key = `searchcache:${kind}:${createHash('sha1').update(query).digest('hex')}`;
      const hit = await cache.get(key);
      if (hit) return hit;
      const fresh = await tool.invoke(input, ...rest);
      if (Array.isArray(fresh?.results) && fresh.results.length > 0) await cache.set(key, fresh);
      return fresh;
    },
  };
};

/**
 * Products whose current version is only written down on the vendor's own site.
 * A "latest version" question is otherwise answered from whatever generic pages
 * the index happens to rank, which is how a release from two years ago gets
 * cited as current. Order matters: the first match wins.
 */
const VENDOR_DOMAINS = [
  {
    pattern: /\breact native\b/i,
    domain: 'reactnative.dev',
    page: 'https://reactnative.dev/versions',
  },
  { pattern: /\bnext\.?js\b/i, domain: 'nextjs.org' },
  {
    pattern: /\bnode(?:\.?js)?\b/i,
    domain: 'nodejs.org',
    page: 'https://nodejs.org/en/about/previous-releases',
  },
  { pattern: /\bpython\b/i, domain: 'python.org', page: 'https://www.python.org/downloads/' },
  {
    pattern: /\btypescript\b/i,
    domain: 'typescriptlang.org',
    page: 'https://www.typescriptlang.org/download',
  },
  { pattern: /\btailwind(?:css)?\b/i, domain: 'tailwindcss.com' },
  { pattern: /\breact\b/i, domain: 'react.dev', page: 'https://react.dev/versions' },
  { pattern: /\bvue(?:\.?js)?\b/i, domain: 'vuejs.org' },
  {
    pattern: /\bangular\b/i,
    domain: 'angular.dev',
    page: 'https://angular.dev/reference/releases',
  },
  { pattern: /\bsvelte(?:kit)?\b/i, domain: 'svelte.dev' },
  {
    pattern: /\bdjango\b/i,
    domain: 'djangoproject.com',
    page: 'https://www.djangoproject.com/download/',
  },
  {
    pattern: /\bflask\b/i,
    domain: 'flask.palletsprojects.com',
    page: 'https://flask.palletsprojects.com/en/stable/changes/',
  },
  {
    pattern: /\bpostgres(?:ql)?\b/i,
    domain: 'postgresql.org',
    page: 'https://www.postgresql.org/download/',
  },
  {
    pattern: /\bmongodb\b/i,
    domain: 'mongodb.com',
    page: 'https://www.mongodb.com/docs/manual/release-notes/',
  },
  { pattern: /\bredis\b/i, domain: 'redis.io', page: 'https://redis.io/downloads/' },
  {
    pattern: /\bdocker\b/i,
    domain: 'docker.com',
    page: 'https://docs.docker.com/engine/release-notes/',
  },
  { pattern: /\bkubernetes\b/i, domain: 'kubernetes.io', page: 'https://kubernetes.io/releases/' },
  { pattern: /\bgolang\b/i, domain: 'go.dev', page: 'https://go.dev/dl/' },
  { pattern: /\brust\b/i, domain: 'rust-lang.org' },
  {
    pattern: /\bjava\b(?!script)/i,
    domain: 'oracle.com',
    page: 'https://www.oracle.com/java/technologies/downloads/',
  },
  {
    pattern: /\bflutter\b/i,
    domain: 'flutter.dev',
    page: 'https://docs.flutter.dev/release/release-notes',
  },
  {
    pattern: /\bfirebase\b/i,
    domain: 'firebase.google.com',
    page: 'https://firebase.google.com/support/release-notes',
  },
  { pattern: /\bnginx\b/i, domain: 'nginx.org', page: 'https://nginx.org/en/download.html' },
];

/**
 * The vendor entry for a question, or null when it names no known product.
 * `page` is the vendor's own page that states the current version, when there is
 * one; the search query points at it so the number is in the results instead of
 * a homepage that only says what the product is.
 */
export const vendorFor = (text = '') =>
  VENDOR_DOMAINS.find(({ pattern }) => pattern.test(text)) ?? null;

/** Built lazily: the constructor throws when TAVILY_API_KEY is missing. */
export const getSearchTool = () => {
  if (injected) return injected;
  tool ??= withSearchCache(
    'general',
    new TavilySearch({ maxResults: 5, topic: 'general', includeImages: true }),
  );
  return tool;
};

/**
 * A second tool for questions about the current state of something ("latest",
 * "newest", "this week"). Tavily's default index happily returns a page from two
 * years ago; restricting it to a recent window is the only way to ask it for
 * fresh pages instead.
 */
export const getRecentSearchTool = () => {
  if (injected) return injected;
  recentTool ??= withSearchCache(
    'recent',
    new TavilySearch({
      maxResults: 5,
      topic: 'general',
      days: 90,
      includeImages: false,
    }),
  );
  return recentTool;
};

/**
 * A search restricted to one site. Used when a question names a product whose
 * current version is only trustworthy on the vendor's own pages, so the answer
 * cannot come from a blog post that repeated an old number.
 */
export const getVendorSearchTool = (domain) => {
  if (injected) return injected;
  if (!vendorTools.has(domain)) {
    vendorTools.set(
      domain,
      withSearchCache(
        `vendor:${domain}`,
        new TavilySearch({
          maxResults: 4,
          topic: 'general',
          includeDomains: [domain],
          includeImages: false,
        }),
      ),
    );
  }
  return vendorTools.get(domain);
};

/** Test seam: inject a stand-in search tool (null restores the real ones). */
export const setSearchTool = (replacement) => {
  injected = replacement ?? null;
  tool = undefined;
  recentTool = undefined;
  vendorTools.clear();
};
