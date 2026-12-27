/**
 * SQLite 版 KV：实现 Cloudflare KV 的 get / put / delete / list 子集，
 * 行为与线上 ADMIN_KV 对齐，让 src/ 下现有的 handler 一行代码都不用改。
 *
 * 为什么能直接替换：
 * - src/server-shared.ts 的 KvStore 只要求 get / put / delete；
 * - src/nexionext/nexio-api.ts 与 src/stats/stats-api.ts 额外用可选的 list；
 * - 所有调用方都是 `await kv.xxx()`，本实现用 async 包一层保持 Promise 语义。
 *
 * 语义对齐要点：
 * - put 的 expirationTtl 是「从现在起多少秒后过期」，不传则永不过期；
 * - get 读到已过期的键会顺手删掉并返回 null（Cloudflare KV 读不到过期键）；
 * - list 按键名升序、过滤已过期键、返回 list_complete + cursor，
 *   cursor 是「上一页最后一个键名」，下一页从它之后继续。
 *
 * @typedef {{ name: string, value: string, expires_at: number | null }} KvRow
 */

import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const nowSeconds = () => Math.floor(Date.now() / 1000)
/** 统计事件存储上限（1 GiB）：超出后拒绝写入，避免撑爆整块系统盘。 */
const MAX_STORAGE_BYTES = 1024 * 1024 * 1024

export class SqliteKv {
  /** @type {DatabaseSync} */
  #db
  #stmtGet
  #stmtPut
  #stmtDelete
  #stmtList
  #stmtPurge
  #stmtCount
  #stmtStorageBytes

  /** @param {string} dbPath SQLite 文件路径（父目录会自动创建） */
  constructor(dbPath) {
    const path = resolve(dbPath)
    mkdirSync(dirname(path), { recursive: true })

    this.#db = new DatabaseSync(path)
    // WAL：读写并发不互相阻塞；synchronous=NORMAL 在 WAL 下足够安全且快得多。
    this.#db.exec('PRAGMA journal_mode = WAL')
    this.#db.exec('PRAGMA synchronous = NORMAL')
    this.#db.exec('PRAGMA busy_timeout = 5000')
    this.#db.exec('PRAGMA foreign_keys = ON')
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        name       TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        expires_at INTEGER
      )
    `)
    this.#db.exec('CREATE INDEX IF NOT EXISTS kv_expires_at ON kv (expires_at)')

    this.#stmtGet = this.#db.prepare('SELECT value, expires_at FROM kv WHERE name = ?')
    this.#stmtPut = this.#db.prepare(
      'INSERT INTO kv (name, value, expires_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(name) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at',
    )
    this.#stmtDelete = this.#db.prepare('DELETE FROM kv WHERE name = ?')
    // substr 前缀匹配：不依赖 LIKE 的通配符转义，行为确定。
    this.#stmtList = this.#db.prepare(`
      SELECT name FROM kv
      WHERE substr(name, 1, ?) = ?
        AND (? IS NULL OR name > ?)
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY name
      LIMIT ?
    `)
    this.#stmtPurge = this.#db.prepare('DELETE FROM kv WHERE expires_at IS NOT NULL AND expires_at <= ?')
    this.#stmtCount = this.#db.prepare(
      'SELECT COUNT(*) AS total FROM kv WHERE substr(name, 1, ?) = ? AND (expires_at IS NULL OR expires_at > ?)',
    )
    // 统计当前 KV 内容占用（不含 WAL / 索引），用于 1 GiB 上限检查
    this.#stmtStorageBytes = this.#db.prepare(
      'SELECT COALESCE(SUM(LENGTH(CAST(name AS BLOB)) + LENGTH(CAST(value AS BLOB))), 0) AS bytes FROM kv',
    )
  }

  /** @param {string} name @returns {Promise<string | null>} */
  async get(name) {
    const row = this.#stmtGet.get(String(name))
    if (!row) return null
    if (row.expires_at !== null && row.expires_at <= nowSeconds()) {
      this.#stmtDelete.run(String(name))
      return null
    }
    return row.value
  }

  /**
   * @param {string} name
   * @param {string} value
   * @param {{ expirationTtl?: number }} [options]
   */
  async put(name, value, options) {
    const ttl = options?.expirationTtl
    const expiresAt = typeof ttl === 'number' && Number.isFinite(ttl) && ttl > 0
      ? nowSeconds() + Math.ceil(ttl)
      : null
    const key = String(name)
    const val = String(value)
    const before = Number(this.#stmtStorageBytes.get().bytes ?? 0)
    const oldRow = this.#stmtGet.get(key)
    const oldBytes = oldRow ? Buffer.byteLength(key, 'utf8') + Buffer.byteLength(oldRow.value, 'utf8') : 0
    const newBytes = Buffer.byteLength(key, 'utf8') + Buffer.byteLength(val, 'utf8')
    // 仅在写入会超过 1 GiB 且确实增加了占用时拒绝；覆盖/缩小仍允许
    if (before - oldBytes + newBytes > MAX_STORAGE_BYTES && newBytes > oldBytes) {
      const error = new Error('KV_STORAGE_LIMIT_1GB')
      error.code = 'KV_STORAGE_LIMIT_1GB'
      throw error
    }
    this.#stmtPut.run(key, val, expiresAt)
  }

  /** @param {string} name */
  async delete(name) {
    this.#stmtDelete.run(String(name))
  }

  /**
   * @param {{ prefix?: string, limit?: number, cursor?: string }} [options]
   * @returns {Promise<{ keys: { name: string }[], list_complete: boolean, cursor?: string }>}
   */
  async list(options = {}) {
    const prefix = typeof options.prefix === 'string' ? options.prefix : ''
    const limit = Math.min(1000, Math.max(1, Math.trunc(Number(options.limit) || 1000)))
    const cursor = typeof options.cursor === 'string' && options.cursor ? options.cursor : null

    const rows = this.#stmtList.all(prefix.length, prefix, cursor, cursor, nowSeconds(), limit + 1)
    const more = rows.length > limit
    const keys = (more ? rows.slice(0, limit) : rows).map((row) => ({ name: row.name }))

    return more
      ? { keys, list_complete: false, cursor: keys[keys.length - 1].name }
      : { keys, list_complete: true }
  }

  /* --------------------------- 运维辅助（handler 不使用） --------------------------- */

  /** 清理已过期键，返回删除行数。 */
  purgeExpired() {
    return Number(this.#stmtPurge.run(nowSeconds()).changes ?? 0)
  }

  /** 统计某个前缀下未过期的键数。 */
  count(prefix = '') {
    return Number(this.#stmtCount.get(prefix.length, prefix, nowSeconds()).total ?? 0)
  }

  /** 直接执行 SQL（仅迁移/备份脚本使用）。 */
  exec(sql) {
    return this.#db.exec(sql)
  }

  prepare(sql) {
    return this.#db.prepare(sql)
  }

  close() {
    this.#db.close()
  }
}
