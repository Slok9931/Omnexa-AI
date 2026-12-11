/**
 * Products whose current version is only written down on the vendor's own site.
 *
 * A "latest version" question is otherwise answered from whatever generic pages
 * the search index happens to rank, which is how a release from two years ago
 * gets cited as current. For these products the agent aims one extra query
 * straight at the vendor's own pages.
 *
 * Order matters: the first match wins, so the more specific entries come first.
 */
export const VENDOR_DOMAINS = [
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
