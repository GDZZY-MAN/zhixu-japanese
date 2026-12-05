import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from './server.mjs';
import { createAccountService } from './account-service.mjs';

export async function startAccountPreview({ port = 4180, dbPath = fileURLToPath(new URL('../.local/accounts.sqlite', import.meta.url)) } = {}) {
  const service = createAccountService({ dbPath });
  const server = createStaticServer({ root: fileURLToPath(new URL('../dist/', import.meta.url)), apiHandler: service.handler });
  server.on('close', service.close);
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  } catch (error) { service.close(); throw error; }
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.KOTOBA_ACCOUNT_PORT ?? 4180);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('KOTOBA_ACCOUNT_PORT 必须是有效端口。');
  const server = await startAccountPreview({ port });
  process.stdout.write(`账号功能本地预览：http://localhost:${server.address().port}/#mine\n仅监听本机，账号数据库保存在 .local/accounts.sqlite，未连接线上服务。\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); server.closeAllConnections(); });
}
