import { TavilySearch } from '@langchain/tavily';

let tool;
let recentTool;
/** Test seam: when set, every search below uses this instead of a real tool. */
let injected = null;
const vendorTools = new Map();

/**
 * Products whose current version is only written down on the vendor's own site.
 * A "latest version" question is otherwise answered from whatever generic pages
 * the index happens to rank, which is how a release from two years ago gets
 * cited as current. Order matters: the first match wins.
 */
const VENDOR_DOMAINS = [
  { pattern: /\breact native\b/i, domain: 'reactnative.dev' },
  { pattern: /\bnext\.?js\b/i, domain: 'nextjs.org' },
  { pattern: /\bnode(?:\.?js)?\b/i, domain: 'nodejs.org' },
  { pattern: /\bpython\b/i, domain: 'python.org' },
  { pattern: /\btypescript\b/i, domain: 'typescriptlang.org' },
  { pattern: /\btailwind(?:css)?\b/i, domain: 'tailwindcss.com' },
  { pattern: /\breact\b/i, domain: 'react.dev' },
  { pattern: /\bvue(?:\.?js)?\b/i, domain: 'vuejs.org' },
  { pattern: /\bangular\b/i, domain: 'angular.dev' },
  { pattern: /\bsvelte(?:kit)?\b/i, domain: 'svelte.dev' },
  { pattern: /\bdjango\b/i, domain: 'djangoproject.com' },
  { pattern: /\bflask\b/i, domain: 'flask.palletsprojects.com' },
  { pattern: /\bpostgres(?:ql)?\b/i, domain: 'postgresql.org' },
  { pattern: /\bmongodb\b/i, domain: 'mongodb.com' },
  { pattern: /\bredis\b/i, domain: 'redis.io' },
  { pattern: /\bdocker\b/i, domain: 'docker.com' },
  { pattern: /\bkubernetes\b/i, domain: 'kubernetes.io' },
  { pattern: /\bgolang\b/i, domain: 'go.dev' },
  { pattern: /\brust\b/i, domain: 'rust-lang.org' },
  { pattern: /\bjava\b(?!script)/i, domain: 'oracle.com' },
  { pattern: /\bflutter\b/i, domain: 'flutter.dev' },
  { pattern: /\bfirebase\b/i, domain: 'firebase.google.com' },
  { pattern: /\bnginx\b/i, domain: 'nginx.org' },
];

/** The vendor domain for a question, or null when it names no known product. */
export const vendorDomainFor = (text = '') =>
  VENDOR_DOMAINS.find(({ pattern }) => pattern.test(text))?.domain ?? null;

/** Built lazily: the constructor throws when TAVILY_API_KEY is missing. */
export const getSearchTool = () => {
  if (injected) return injected;
  tool ??= new TavilySearch({ maxResults: 5, topic: 'general', includeImages: true });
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
  recentTool ??= new TavilySearch({ maxResults: 5, topic: 'general', days: 90, includeImages: false });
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
      new TavilySearch({ maxResults: 4, topic: 'general', includeDomains: [domain], includeImages: false }),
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
