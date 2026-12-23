#!/usr/bin/env bash
# Ubuntu 24.04 一键部署：把当前仓库跑成「Caddy + Node + SQLite」站点。
#
# 用法（在 VPS 上，仓库已 clone 到 /srv/zenithliteaura/app 之后）：
#   sudo bash deploy/ubuntu/setup.sh
#
# 已存在的数据与环境变量不会被覆盖：
#   - /var/lib/zenithliteaura/kv.sqlite 存在则跳过导入（只建表）
#   - /etc/zenithliteaura/env 存在则保留，只提示你补全
#
# 依赖：Ubuntu 24.04、root 权限、域名已解析到本机（大陆地域需先完成 ICP 备案）。

set -Eeuo pipefail

APP_DIR="${APP_DIR:-/srv/zenithliteaura/app}"
DATA_DIR="${DATA_DIR:-/var/lib/zenithliteaura}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/zenithliteaura}"
ENV_DIR="${ENV_DIR:-/etc/zenithliteaura}"
SERVICE_USER="${SERVICE_USER:-zenithliteaura}"
NODE_MAJOR="${NODE_MAJOR:-24}"
IMPORT_FILE="${IMPORT_FILE:-}"   # 可选：export-kv.mjs 导出的 JSON 路径

log() { printf '\n\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die '请用 sudo 运行'
[ -f "$APP_DIR/package.json" ] || die "未找到 $APP_DIR/package.json，请先把仓库放到 $APP_DIR"

# ---------------------------------------------------------------- 1. 系统包
log '安装系统依赖（curl / gnupg / sqlite3 / caddy）'
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl gnupg sqlite3 git rsync

if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  chmod 644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

# ---------------------------------------------------------------- 2. Node
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  log "安装 Node.js ${NODE_MAJOR}.x（NodeSource）"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
log "Node $(node -v) / npm $(npm -v)"

# ---------------------------------------------------------------- 3. 账号与目录
if ! id -u "$SERVICE_USER" >/dev/null; then
  log "创建服务账号 $SERVICE_USER"
  useradd --system --create-home --home-dir "/home/$SERVICE_USER" --shell /usr/sbin/nologin "$SERVICE_USER"
fi

log '创建目录并授权'
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0755 "$DATA_DIR" "$BACKUP_DIR"
install -d -o root -g "$SERVICE_USER" -m 0750 "$ENV_DIR"
install -d -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0755 "$APP_DIR"
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

# ---------------------------------------------------------------- 4. 环境变量
if [ -f "$ENV_DIR/env" ]; then
  warn "$ENV_DIR/env 已存在，保留不覆盖"
else
  log "生成 $ENV_DIR/env（请务必填入 CAP_SECRET 与 ADMIN_PASSWORD）"
  install -o "$SERVICE_USER" -g "$SERVICE_USER" -m 0600 "$APP_DIR/deploy/ubuntu/env.example" "$ENV_DIR/env"
fi

# ---------------------------------------------------------------- 5. 构建
log '安装依赖并构建前端'
sudo -u "$SERVICE_USER" bash -lc "cd '$APP_DIR' && npm ci && npm run build"
[ -f "$APP_DIR/dist/index.html" ] || die '构建失败：dist/index.html 不存在'

# ---------------------------------------------------------------- 6. 数据
DB_PATH="$DATA_DIR/kv.sqlite"
if [ -n "$IMPORT_FILE" ]; then
  [ -f "$IMPORT_FILE" ] || die "IMPORT_FILE 不存在：$IMPORT_FILE"
  log "导入 KV 快照：$IMPORT_FILE"
  sudo -u "$SERVICE_USER" node "$APP_DIR/deploy/ubuntu/import-kv.mjs" --in="$IMPORT_FILE" --db="$DB_PATH" --replace
elif [ -f "$DB_PATH" ]; then
  warn "$DB_PATH 已存在，跳过导入（要重新导入请加 IMPORT_FILE=...）"
else
  log '初始化空库（稍后可用 import-kv.mjs 导入线上快照）'
  sudo -u "$SERVICE_USER" node -e "import('$APP_DIR/deploy/ubuntu/sqlite-kv.mjs').then(({SqliteKv})=>{new SqliteKv('$DB_PATH').close();console.log('empty db ready')})"
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"

# ---------------------------------------------------------------- 7. 服务
log '安装 systemd 单元'
install -m 0644 "$APP_DIR/deploy/ubuntu/zenithliteaura.service" /etc/systemd/system/zenithliteaura.service
install -m 0644 "$APP_DIR/deploy/ubuntu/backup.service" /etc/systemd/system/zenithliteaura-backup.service
install -m 0644 "$APP_DIR/deploy/ubuntu/backup.timer" /etc/systemd/system/zenithliteaura-backup.timer
install -m 0755 "$APP_DIR/deploy/ubuntu/backup.sh" /usr/local/bin/zenithliteaura-backup.sh

log '校验 Caddy 配置'
install -m 0644 "$APP_DIR/deploy/ubuntu/Caddyfile" /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile

systemctl daemon-reload
systemctl enable --now zenithliteaura
systemctl enable --now zenithliteaura-backup.timer
systemctl reload caddy || systemctl restart caddy

log '部署完成'
cat <<EOF

检查：
  systemctl status zenithliteaura
  journalctl -u zenithliteaura -n 50 --no-pager
  curl -sS http://127.0.0.1:8787/healthz

别忘了：
  1. 编辑 $ENV_DIR/env 填入 CAP_SECRET 与 ADMIN_PASSWORD，然后 systemctl restart zenithliteaura
  2. 域名 A 记录指向本机公网 IP
  3. ufw allow 80,443/tcp && ufw allow OpenSSH && ufw enable
  4. 自检：BASE_URL=http://127.0.0.1:8787 CAP_SECRET=... ADMIN_PASSWORD=... node $APP_DIR/deploy/ubuntu/selftest.mjs
EOF
