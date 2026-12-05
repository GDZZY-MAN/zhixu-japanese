知序日语 · 线上部署配置

当前地址：https://8.148.214.232/
版本：v1.1.3
后端：Nginx 静态文件，无账号服务、无生产 npm 依赖。
当前发布：/var/www/kotoba/current/site
归档目录：/var/www/kotoba/releases/

此目录包含实际使用的 Nginx 配置和 IP HTTPS 证书续期 systemd 单元。
证书与 SSH 私钥仅保存在服务器/部署电脑，未提交到仓库。
HTTPS 配置依赖 /etc/letsencrypt/live/kotoba-ip/ 的现有证书。
证书通过 Certbot 5.4+ webroot 和 shortlived profile 签发；ACME webroot 为 /var/www/kotoba-acme。
证书续期钩子：nginx -t && systemctl reload nginx。
续期定时器：kotoba-certbot.timer；安装时需将 ExecStart 对应的 Certbot 虚拟环境准备好。

发布时先运行 npm ci、npm test、npm run build，以及浏览器检查。
将完整 dist 内容上传到独立 release 的 site/，校验文件后原子切换 current 链接。
保留上一版完整 release 便于回滚，保持网址与 IndexedDB 名称不变。
GitHub 推送只保存版本，不会自动覆盖线上网站。
学习记录保存在访问者浏览器中；仓库不包含用户学习备份。
