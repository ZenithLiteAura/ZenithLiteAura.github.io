# Ubuntu 24.04 迁移部署包

把当前 Cloudflare Worker + KV 的站点迁到 VPS：**Caddy（HTTPS）+ Node 24（API）+ SQLite（数据）**。

**好消息：`src/` 下的业务代码一行都不用改。** 现有 handler 只依赖
`env.ADMIN_KV`（get / put / delete / list）和 `env.CAP_SECRET` 等环境变量，
这里用 `SqliteKv` 顶替 Cloudflare KV、用 `process.env` 顶替 wrangler secret，
路由顺序与 `worker/index.ts` 完全一致。

---

## 文件清单

| 文件 | 作用 |
| --- | --- |
| `server.mjs` | Node 宿主：把 `worker/index.ts` 的路由搬到常驻进程，静态资源走 `dist/` |
| `sqlite-kv.mjs` | SQLite 版 KV，实现 Cloudflare KV 的 get/put/delete/list 子集（含 TTL、游标分页） |
| `selftest.mjs` | 迁移自检：47 项业务闭环用例（Cap 求解、登录、反馈、统计、分享、静态资源…） |
| `export-kv.mjs` | 从线上 Cloudflare KV **只读**导出全部键值到 JSON |
| `import-kv.mjs` | 把导出的 JSON 导入 SQLite（事务写入、可 `--dry-run` / `--replace`） |
| `setup.sh` | 一键部署：系统包、Node、账号、目录、构建、导入数据、systemd、Caddy |
| `zenithliteaura.service` | 主服务 systemd 单元（安全加固、只监听回环） |
| `Caddyfile` | HTTPS 终止 + 反代，自动申请/续期 Let's Encrypt 证书 |
| `env.example` | 环境变量模板（`/etc/zenithliteaura/env`） |
| `backup.sh` / `backup.service` / `backup.timer` | 每日 SQLite 在线热备 + 完整性校验 + 保留 14 天 |

---

## 迁移步骤

### 1. 在你现在的机器上导出线上数据（只读）

```bash
node deploy/ubuntu/export-kv.mjs --out=./kv-export.json
```

需要 Cloudflare 凭证：优先用环境变量 `CLOUDFLARE_API_TOKEN`（给一个只读 KV 的 API Token），
否则读 `~/.wrangler/config/default.toml` 里的 OAuth token（先 `wrangler login`）。
**导出不会修改线上任何数据。**

### 2. VPS 准备

- Ubuntu 24.04，2 核 2G 起步（建议加 1–2G swap）
- 域名 A 记录指向 VPS 公网 IP
- 大陆地域：**必须先完成 ICP 备案**，否则 80/443 会被云厂商拦截

### 3. 放代码并部署

```bash
sudo mkdir -p /srv/zenithliteaura
sudo git clone https://github.com/ZenithLiteAura/ZenithLiteAura.github.io.git /srv/zenithliteaura/app
cd /srv/zenithliteaura/app
sudo IMPORT_FILE=/path/to/kv-export.json bash deploy/ubuntu/setup.sh
```

### 4. 填密钥并重启

```bash
sudo nano /etc/zenithliteaura/env     # CAP_SECRET / ADMIN_PASSWORD
sudo systemctl restart zenithliteaura
```

> `CAP_SECRET` 沿用线上 wrangler secret 的值，旧的登录态与验证码就不会失效；
> 换一个则所有旧会话立即失效。生成新值：`openssl rand -hex 32`。

### 5. 防火墙

```bash
sudo ufw allow 80,443/tcp
sudo ufw allow OpenSSH
sudo ufw enable
```

### 6. 自检

```bash
BASE_URL=http://127.0.0.1:8787 \
CAP_SECRET=... ADMIN_PASSWORD=... \
node /srv/zenithliteaura/app/deploy/ubuntu/selftest.mjs
```

只读环境加 `SKIP_WRITE=1` 跳过写入类用例。全部通过即与线上行为一致。

---

## 路由对照（与线上完全相同，客户端不用改）

| 路径 | 处理 |
| --- | --- |
| `/admin/api/*` | 后台登录、内容覆盖、Nexio 管理端 |
| `/content.json` | 公开内容覆盖 |
| `/verify/api/beacon`、`/verify/cap/*` | 验证页信标、Cap 验证码 |
| `/Nexio-Next/api/*` | 分享、反馈、公告、统计、`receivetext`、教务脚本 |
| `/api/stats/beacon`、`/api/stats/summary` | Nezo 匿名统计 |
| 其余 | `dist/` 静态资源（带哈希资源长缓存、ETag/304、目录索引） |
| `/healthz` | **新增**的运维端点（Cloudflare 上没有） |

---

## 数据对照

线上 KV 键空间（223 个键）全部原样迁入 SQLite 的单表 `kv(name, value, expires_at)`：

| 前缀 | 内容 |
| --- | --- |
| `content:*` | 站点内容覆盖（profile / i18n / links） |
| `nexio-next:fb:*`、`nexio-next:doc:*`、`nexio-next:all`、`nexio-next:roadmap`、`nexio-next:dev:*`、`nexio-next:mail:*` | 反馈与索引 |
| `nexio-next:stats:install:*`、`nexio-next:stats:active:*` | Nexio 匿名统计 |
| `nexio-next:text:*`、`nexio-next:texts` | 客户端上传文本与索引 |
| `nexio-next:notice` | 启动公告 |
| `nexio-next:share:*` | 分享口令（TTL 30 分钟） |
| `stats:install:*`、`stats:dau:*`、`stats:ver:*`、`stats:model:*`、`stats:android:*`、`stats:appver:*`、`stats:abi:*`、`stats:counter:*` | Nezo 匿名统计 |
| `nexio-next:rl:*`、`cap:nonce:*`、`captoken:*`、`rl:login:*`、`lock:login:*`、`fail:login:*` | 限流与验证码 nonce（带 TTL，会自然过期） |

TTL 语义对齐：`expirationTtl` = 从现在起多少秒过期；`get` 读到过期键会删掉并返回 `null`；
`list` 过滤过期键、按键名升序、返回 `list_complete` + 游标。

---

## 已验证

本机用线上真实快照完整演练通过：

- 导出 223 个键 → 导入 SQLite → 逐条比对 **0 处不一致**
- Nezo 汇总、`content.json` 与线上接口 **逐字段一致**
- Nexio 统计汇总结构完整（安装 6 台 / 活跃 6 台设备 / DAU 4）
- `selftest.mjs` **47/47 通过**（含 Cap 工作量证明求解、一次性凭证、限流、鉴权、静态缓存）
- 过期键 `get`/`list` 语义、游标分页无重复无遗漏

## 迁移后速度

- 反馈列表、统计汇总从「KV list + 逐条串行 get」变成 SQLite 本机查询，
  单次请求的存储开销从几十次网络往返降到亚毫秒级
- 真实提速幅度取决于 VPS 线路：大陆 + 备案通常最明显（RTT 20–50ms），
  香港/新加坡次之，海外普通线路仍有跨境延迟
- 想再快可以把后台列表从「索引键 + 逐条 get」重构成纯 SQL 聚合（当前 handler 未改，属后续优化）
