import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listenStaticServer } from './server.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const host = process.env.KOTOBA_HOST?.trim() || '127.0.0.1';
const rawPort = process.env.KOTOBA_PORT ?? '4173';

function parsePort(value) {
  if (!/^\d+$/.test(value)) throw new RangeError('KOTOBA_PORT must be an integer from 0 to 65535');
  const port = Number(value);
  if (!Number.isInteger(port) || port > 65_535) throw new RangeError('KOTOBA_PORT must be an integer from 0 to 65535');
  return port;
}

function formatHost(value) {
  return value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
}

async function main() {
  const port = parsePort(rawPort);
  const server = await listenStaticServer({ root, host, port });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://${formatHost(host)}:${actualPort}`;
  process.stdout.write(`Static server listening at ${url}\n`);
  if (host === '0.0.0.0' || host === '::') {
    process.stdout.write('This server is reachable on network interfaces; use HTTPS through a trusted reverse proxy for public deployment.\n');
  }

  let shuttingDown = false;
  const shutdown = signal => {
    if (shuttingDown) return;
    shuttingDown = true;
    process.stdout.write(`\nReceived ${signal}; shutting down.\n`);
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
    deadline.unref();
    server.close(error => {
      clearTimeout(deadline);
      if (error) {
        process.stderr.write(`Shutdown failed: ${error.message}\n`);
        process.exitCode = 1;
      }
    });
    server.closeIdleConnections();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  server.on('error', error => {
    process.stderr.write(`HTTP server error: ${error.message}\n`);
    process.exitCode = 1;
    shutdown('server error');
  });
}

const invokedPath = process.argv[1] && path.resolve(process.argv[1]);
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Unable to start static server: ${error.message}\n`);
    process.exitCode = 1;
  });
}
