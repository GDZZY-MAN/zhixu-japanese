import { fileURLToPath } from 'node:url';
import { listenStaticServer } from './server.mjs';

// A supplied URL can target staging. Otherwise every run gets an isolated local server.
let server;
try {
  if (!process.env.KOTOBA_TEST_URL) {
    server = await listenStaticServer({ root: fileURLToPath(new URL('../dist/', import.meta.url)), host: '127.0.0.1', port: 0 });
    process.env.KOTOBA_TEST_URL = `http://127.0.0.1:${server.address().port}/`;
  }
  await import('../test/browser.mjs');
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
