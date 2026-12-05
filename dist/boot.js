(() => {
  function showFailure(message) {
    if (!document.querySelector('.boot-screen')) return;
    const panel = document.createElement('div');
    panel.className = 'fatal';
    const title = document.createElement('h1');
    title.textContent = '学习空间还没打开';
    const text = document.createElement('p');
    text.textContent = message;
    const retry = document.createElement('button');
    retry.className = 'button';
    retry.textContent = '重新加载';
    retry.onclick = () => location.reload();
    panel.append(title, text, retry);
    if (location.protocol === 'file:') {
      const link = document.createElement('a');
      link.href = 'http://localhost:4173';
      link.textContent = '打开本地服务';
      link.className = 'button secondary';
      panel.append(link);
    }
    document.getElementById('app').replaceChildren(panel);
  }
  if (location.protocol === 'file:') {
    showFailure('直接双击 HTML 文件时，浏览器会限制模块脚本和词库读取。请先在项目目录运行 npm.cmd run dev，再打开 http://localhost:4173。');
    return;
  }
  const timer = setTimeout(() => showFailure('启动超过 20 秒。可能是词库请求未完成，或浏览器本地存储被阻止。请重新加载；首次打开需要联网。'), 20000);
  import('./app.js').catch(error => {
    clearTimeout(timer);
    showFailure(`启动脚本加载失败：${error.message}。请通过本地服务或正式 HTTPS 网址打开。`);
  });
})();
