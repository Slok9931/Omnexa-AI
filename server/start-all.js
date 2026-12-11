import { startAll } from './shared/startAll.js';

// One stray rejection in one service must not take the other three down with it.
process.on('unhandledRejection', (reason) => {
  // eslint-disable-next-line no-console
  console.error('[start-all] unhandled rejection:', reason);
});

try {
  await startAll();
} catch (error) {
  // eslint-disable-next-line no-console
  console.error(`[start-all] ${error.message}`);
  process.exit(1);
}
