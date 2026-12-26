# Cap capd 完整版管理台

VPS 上以 Docker 运行官方 `capd`（`tiago2/cap:4.1.5`）+ `valkey/valkey:9-alpine`，部署目录 `/opt/capd/`：

- `docker-compose.yml`：本目录同名文件（cap 映射到 `127.0.0.1:3100`，Valkey 仅容器网络内可见）
- `.env`：`ADMIN_KEY`（管理台密码，也是加密存储站点密钥的密钥）、`CAP_IMAGE`、`CAP_PORT`、`CAP_UPDATE_CHECK=0`
- `data/`：DuckDB 统计与 IP 库（容器内 UID 1000 可写）
- `valkey-data/`：Valkey AOF/RDB 持久化

## 公网入口

Caddy 反代 `38.76.201.84.nip.io` → `127.0.0.1:3100`，自动签发 Let's Encrypt 证书。
该域名由 nip.io 直接解析到本机公网 IP，因此无需修改 DNS。

管理台：<https://38.76.201.84.nip.io/>（用 `ADMIN_KEY` 登录）。

如果之后在 Cloudflare 添加了 `cap.zenithliteaura.site` 的 A 记录（指向 `38.76.201.84`，仅 DNS 不代理），
把 `deploy/ubuntu/Caddyfile` 中 `38.76.201.84.nip.io` 站点块换成该域名并重载 Caddy 即可。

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

`zenithliteaura.site` 后台登录与公开验证页目前仍用站点内置的 `capjs-core` + `cap-widget`（核心库模式，无控制台）。
本 capd 管理台是独立实例；若要改用 capd 托管站点密钥，需要把前端 `data-cap-api-endpoint` 指向
`https://38.76.201.84.nip.io/38c926a54b/`，并把服务端 `validateChallenge` 改为调用该 key 的 `/siteverify`。
