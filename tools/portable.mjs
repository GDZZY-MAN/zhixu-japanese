import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { listenStaticServer } from './server.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const port = Number(process.env.KOTOBA_PORT ?? 4175);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('KOTOBA_PORT 必须是 1～65535 的整数。');
const address = `http://localhost:${port}`;
const openBrowser = () => {
  if (process.env.KOTOBA_NO_BROWSER) return;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Process '${address}'`], { stdio: 'ignore', windowsHide: true });
  child.once('error', () => console.log('请在浏览器打开 ' + address));
};

try {
  const server = await listenStaticServer({ root, host: '127.0.0.1', port });
  console.log(`知序日语已启动：${address}\n请保留此窗口，关闭窗口即可停止。\n学习记录保存在浏览器，请定期在「我的」导出备份。`);
  openBrowser();
  const stop = () => { server.close(); server.closeIdleConnections(); setTimeout(() => server.closeAllConnections(), 3000).unref(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  let alreadyRunning = false;
  if (error.code === 'EADDRINUSE') {
    try {
      const response = await fetch(`${address}/__kotoba_portable__.json`, { signal: AbortSignal.timeout(2500) });
      alreadyRunning = response.ok && (await response.json()).app === 'kotoba-portable-v1';
    } catch { /* A different service must not be treated as this app. */ }
  }
  if (alreadyRunning) {
    console.log('知序日语已经运行，正在打开。');
    openBrowser();
  } else {
    console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 被其他程序占用，请关闭占用程序后重试。` : `启动失败：${error.message}`);
    process.exitCode = 1;
  }
}
