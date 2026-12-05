(() => {
  function showFailure(message) {
    if (!document.querySelector('.boot-screen')) return;
    const panel = document.createElement('div');
    panel.className = 'fatal';
    const title = document.createElement('h1');
    title.textContent = '页面加载失败';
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
  const timer = setTimeout(() => showFailure('加载时间较长，请检查网络后重试。首次使用需要联网，并允许浏览器保存网站数据。'), 20000);
  import('./app.js').catch(error => {
    clearTimeout(timer);
    showFailure(`页面加载失败，请检查网络后重新加载。`);
  });
})();
