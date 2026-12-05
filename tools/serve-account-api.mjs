import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccountService } from './account-service.mjs';

export async function startAccountAPI({ port = 4181, dbPath, publicOrigin } = {}) {
  if (!dbPath || !publicOrigin) throw new Error('生产账号服务需要 KOTOBA_ACCOUNT_DB 与 KOTOBA_ACCOUNT_ORIGIN。');
  const service = createAccountService({ dbPath, publicOrigin, preview: false });
  const server = http.createServer((request, response) => {
    service.handler(request, response).catch(() => {
      if (!response.headersSent && !response.destroyed) {
        response.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify({ error: '账号服务暂时不可用，本机记录仍然保留。' }));
      }
    });
  });
  server.headersTimeout = 15_000; server.requestTimeout = 30_000; server.keepAliveTimeout = 5_000;
  server.on('close', service.close);
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); }); }
  catch (error) { service.close(); throw error; }
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const port = Number(process.env.KOTOBA_ACCOUNT_PORT ?? 4181);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('无效的账号服务端口。');
  const server = await startAccountAPI({ port, dbPath: process.env.KOTOBA_ACCOUNT_DB, publicOrigin: process.env.KOTOBA_ACCOUNT_ORIGIN });
  process.stdout.write(`Account API listening on loopback port ${port}\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); server.closeAllConnections(); });
}
