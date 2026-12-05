import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 离线包需要在 Windows x64 上使用对应 Node.js 运行时构建。');
const {version}=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('离线包需要有效的正式版本号。');
const destination=path.resolve(root,`../知序日语-Windows离线使用包-v${version}`);
await fs.mkdir(destination,{recursive:true});
for(const name of ['dist','tools','runtime']) await fs.mkdir(path.join(destination,name),{recursive:true});
await fs.cp(path.join(root,'dist'),path.join(destination,'dist'),{recursive:true});
async function checksum(file) {
  const digest=createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}
const runtime=path.join(destination,'runtime','node.exe');
const installed=await checksum(runtime).catch(error=>{
  if(error.code==='ENOENT') return null;
  throw error;
});
if(installed!==await checksum(process.execPath)) await fs.copyFile(process.execPath,runtime);
const licenseCandidates = [path.join(path.dirname(process.execPath),'LICENSE'), path.resolve(path.dirname(process.execPath),'../LICENSE')];
let nodeLicense;
for (const candidate of licenseCandidates) if (await fs.stat(candidate).then(stat=>stat.isFile(),()=>false)) { nodeLicense=candidate; break; }
if (!nodeLicense) throw new Error('找不到当前 Node.js 运行时的 LICENSE，无法制作可分发使用包。');
await fs.copyFile(nodeLicense,path.join(destination,'runtime','Node-LICENSE.txt'));
await fs.copyFile(path.join(root,'LICENSE'),path.join(destination,'LICENSE.txt'));
await fs.copyFile(path.join(root,'tools','portable.mjs'),path.join(destination,'tools','serve.mjs'));
await fs.copyFile(path.join(root,'tools','server.mjs'),path.join(destination,'tools','server.mjs'));
await fs.writeFile(path.join(destination,'dist','__kotoba_portable__.json'),JSON.stringify({app:'kotoba-portable-v1'}));
await fs.writeFile(path.join(destination,'启动知序日语.cmd'),"@echo off\r\nchcp 65001 >nul\r\ntitle 知序日语 - 关闭此窗口即可停止\r\npushd \"%~dp0\"\r\nif errorlevel 1 goto patherror\r\nif not exist \"runtime\\node.exe\" goto missing\r\nif not exist \"tools\\serve.mjs\" goto missing\r\nif not exist \"dist\\data\\words.json\" goto missing\r\n\"%~dp0runtime\\node.exe\" \"%~dp0tools\\serve.mjs\"\r\nif errorlevel 1 pause\r\npopd\r\nexit /b\r\n:missing\r\necho.\r\necho 启动失败：使用包文件不完整。\r\necho 请先右键 ZIP 压缩包，选择“全部解压”，再打开解压后的文件夹。\r\necho 启动文件旁必须同时有 runtime、tools、dist 三个文件夹。\r\necho 不要在压缩软件里直接运行，也不要单独复制启动文件。\r\necho 如果完整解压后仍缺少 runtime\\node.exe，请检查安全软件的隔离记录。\r\necho 当前目录：%CD%\r\npause\r\npopd\r\nexit /b 1\r\n:patherror\r\necho 无法进入程序目录，请将整个使用包解压到本地普通文件夹后重试。\r\npause\r\nexit /b 1\r\n");
await fs.writeFile(path.join(destination,'使用说明.txt'),'知序日语 · Windows 离线使用包\r\n\r\n适用：Windows 10/11 x64，使用 Edge 或 Chrome 浏览器。无需安装 Node.js，无需上线。\r\n\r\n1. 将整个压缩包解压到普通文件夹，不要在压缩软件中直接运行。\r\n2. 双击「启动知序日语.cmd」，浏览器会自动打开。请保留启动窗口，关闭它即可停止。\r\n3. 如果没有自动打开，在浏览器输入 http://localhost:4175 。\r\n4. 词库与全部发音已在包内，没有互联网也可使用；不要单独移动或删除 dist、runtime、tools。\r\n\r\n学习记录：自动保存在当前电脑、当前浏览器的 localhost:4175 网站数据里，不会写回本文件夹，也不会随压缩包发送。请固定使用同一浏览器和这个地址。原开发版 localhost:4173 的记录请先导出备份，再在此版导入。\r\n备份：在「我的」→「导出备份」保存文件。换电脑、换浏览器、清理网站数据前先备份；恢复时用「导入恢复」。请不要使用无痕窗口保存长期记录。\r\n\r\n分享：把这个文件夹整体压缩发给对方即可，对方按上述步骤解压启动。此包适用于 Windows x64，手机和 Mac 不能直接运行此启动文件。\r\n如果提示端口占用，请关闭此前的启动窗口或占用 4175 端口的其他程序后重试。\r\n\r\nJLPT N5～N1 为社区分级参考，非官方固定考纲。词库与发音的来源、许可保留在 dist/data 和 dist/audio 中，应用内「词库来源与说明」可查看。\r\n');
console.log(destination);
