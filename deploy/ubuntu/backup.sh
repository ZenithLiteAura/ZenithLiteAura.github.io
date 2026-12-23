#!/usr/bin/env bash
# SQLite 每日备份：热备 + 校验 + 保留 N 天
# 部署位置：/usr/local/bin/zenithliteaura-backup.sh
#
#   sudo install -m 0755 deploy/ubuntu/backup.sh /usr/local/bin/zenithliteaura-backup.sh
#   sudo systemctl enable --now zenithliteaura-backup.timer   # 见 backup.timer
#
# 单独试跑：sudo /usr/local/bin/zenithliteaura-backup.sh
#
# 用 sqlite3 的 .backup（在线热备）：不锁写、不需要停服务，
# 产物是单个一致性快照文件（不是直接拷贝 .sqlite，避免漏掉 WAL 里的事务）。

set -Eeuo pipefail

DB_PATH="${DB_PATH:-/var/lib/zenithliteaura/kv.sqlite}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/zenithliteaura}"
KEEP_DAYS="${KEEP_DAYS:-14}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

[ -f "$DB_PATH" ] || { log "数据库不存在：$DB_PATH"; exit 1; }
command -v sqlite3 >/dev/null || { log "缺少 sqlite3：apt install -y sqlite3"; exit 1; }

install -d -m 0750 "$BACKUP_DIR"
stamp="$(date -u +%Y%m%d-%H%M%S)"
target="$BACKUP_DIR/kv-$stamp.sqlite"

# 热备
sqlite3 "$DB_PATH" ".timeout 5000" ".backup '$target'"
log "备份完成：$target ($(du -h "$target" | cut -f1))"

# 校验：能打开、完整性检查通过、键数合理
keys="$(sqlite3 "$target" 'SELECT COUNT(*) FROM kv;')"
integrity="$(sqlite3 "$target" 'PRAGMA integrity_check;')"
if [ "$integrity" != "ok" ]; then
  log "完整性检查失败：$integrity"
  rm -f "$target"
  exit 1
fi
log "校验通过：integrity=ok，键数=$keys"

# 压缩
gzip -9 -f "$target"
log "已压缩：$target.gz"

# 清理过期备份
find "$BACKUP_DIR" -maxdepth 1 -name 'kv-*.sqlite.gz' -type f -mtime "+$KEEP_DAYS" -print -delete | while read -r old; do
  log "删除过期备份：$old"
done

log "当前备份数：$(find "$BACKUP_DIR" -maxdepth 1 -name 'kv-*.sqlite.gz' -type f | wc -l)"
