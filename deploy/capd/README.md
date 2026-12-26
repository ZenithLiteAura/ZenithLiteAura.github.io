# Cap capd 完整版管理台

VPS 上以 Docker 运行官方 `capd`（`tiago2/cap:4.1.5`）+ `valkey/valkey:9-alpine`，部署目录 `/opt/capd/`：

- `docker-compose.yml`：本目录同名文件（cap 映射到 `127.0.0.1:3100`，Valkey 仅容器网络内可见）
- `.env`：`ADMIN_KEY`（管理台密码，也是加密存储站点密钥的密钥）、`CAP_IMAGE`、`CAP_PORT`、`CAP_UPDATE_CHECK=0`
- `data/`：DuckDB 统计与 IP 库（容器内 UID 1000 可写）
- `valkey-data/`：Valkey AOF/RDB 持久化

## 公网入口

Caddy 反代 `38.76.201.84.nip.io` → `127.0.0.1:3100`，自动签发 Let's Encrypt 证书。
该域名由 nip.io 直接解析到本机公网 IP，因此无需修改 DNS。

管理台：<https://cap.zenithliteaura.site/>（用 `ADMIN_KEY` 登录）；备用入口 `https://38.76.201.84.nip.io/`。

`cap.zenithliteaura.site` 的 A 记录指向 `38.76.201.84`（仅 DNS 不代理），Caddy 同时保留两个入口。

## 当前站点密钥

初始化时创建了站点密钥 `ZenithLiteAura`（`siteKey=38c926a54b`），配置：
`protocol=hashwx`、`instrumentation=true`、`behavior=report`、`blockAutomatedBrowsers=false`、`blockAgents=off`、
`corsOrigins=[https://zenithliteaura.site, https://www.zenithliteaura.site]`。
Secret 只在创建时显示一次，保存在本机 `99_other_file/vps-recon/Cap管理台账号密码.txt`，仓库中不保存。

公开 widget 端点：

- `POST https://38.76.201.84.nip.io/38c926a54b/challenge`
- `POST https://38.76.201.84.nip.io/38c926a54b/redeem`
- `POST https://38.76.201.84.nip.io/38c926a54b/siteverify`（`{"secret":"...","response":"..."}`）

## 代理头

capd 已通过 `/server/settings/headers` 把 `ipHeader` 设为 `X-Real-IP`，Caddy 用 `header_up X-Real-IP {remote_host}` 传入真实访客 IP。
若以后增加/更换反向代理，需要保持该头，否则所有访客会被当成同一个代理 IP 共享限流。

## 运维命令（VPS）

```bash
cd /opt/capd
sudo docker compose ps
sudo docker compose logs --tail 50 cap
sudo docker compose pull && sudo docker compose up -d   # 升级镜像
curl -s http://127.0.0.1:3100/health
```

## 与主站的关系

`zenithliteaura.site` 的后台登录（`/admin/api/cap/*`）与公开验证页（`/verify/cap/*`）已切换为 capd 托管：

- 站点 Node 服务读取环境变量 `CAPD_ENDPOINT=https://cap.zenithliteaura.site/38c926a54b` 与 `CAPD_SECRET=<站点密钥 secret>`
  （写在 `/etc/zenithliteaura/env`，不入库）。
- 浏览器仍请求站点同源的 `/admin/api/cap/challenge|redeem` 与 `/verify/cap/challenge|redeem`，由站点服务透传到 capd 的
  `/<siteKey>/challenge|redeem`；后台登录时再用 `CAPD_SECRET` 调 capd 的 `/<siteKey>/siteverify` 消耗一次性 token。
- 因此主站真实验证码流量（challenge / redeem / siteverify）都会出现在 capd 管理台的 Events / Overview 中。
- `CAPD_ENDPOINT` / `CAPD_SECRET` 未配置（或 `CAP_E2E_TEST=1` 的离线自检实例）时，站点自动回退到内置 `capjs-core` 核心库。

## 管理台中文化层

官方 capd 4.1.5 管理台只有英文。线上在 Caddy 与 capd 之间加了一层本机 Node 反代 `capd-zh-proxy`（仅监听 127.0.0.1:3101）：

- `zh-proxy.mjs`：把请求转发给 `127.0.0.1:3100` 的 capd；只对 `text/html` 响应在 `</body>` 前注入同源脚本 `<script src="/__zh/zh.js" defer></script>`（capd 的 CSP 允许 `'self'` 脚本），并自行提供 `/__zh/zh.js`。WebSocket 原样透传。
- `zh.js`：运行时 DOM 翻译层（约 900 条词条 + 正则规则），把导航、概览、事件、防护、密钥设置、实例设置、API/MCP 等界面文本替换为中文；用 MutationObserver 跟随 SPA 渲染，跳过 `script/style/code/pre/textarea`，不改输入值与后端数据。
- `capd-zh-proxy.service`：systemd 单元（`/etc/systemd/system/capd-zh-proxy.service`），以 `zenithliteaura` 用户运行 `/opt/capd/zh/zh-proxy.mjs`。
- Caddy 的 `cap.zenithliteaura.site` 与 `38.76.201.84.nip.io` 两个站点块都反代到 `127.0.0.1:3101`。

**切回原版英文**：浏览器控制台执行 `localStorage.setItem('capd_lang','en')` 后刷新即可（仅对当前浏览器生效）；恢复中文执行 `localStorage.removeItem('capd_lang')`。全局回退则把 Caddy 两处 `3101` 改回 `3100` 并 reload。

**升级 capd 后**：若官方新增或改写了界面文案，未命中的英文词条会按原文显示；把新词条补进 `zh.js` 的 `DICT` 并 `install -m 0644` 到 `/opt/capd/zh/zh.js` 即可（无需重启代理，浏览器刷新生效）。
