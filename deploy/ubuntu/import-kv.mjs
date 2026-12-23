/**
 * 把 export-kv.mjs 导出的 JSON 导入 VPS 上的 SQLite（与 server.mjs 用的是同一张 kv 表）。
 *
 * 用法（在 VPS 上，或本机先试跑）：
 *   node deploy/ubuntu/import-kv.mjs --in=./kv-export.json --db=/var/lib/zenithliteaura/kv.sqlite
 *   加 --dry-run 只统计不写入
 *   加 --replace 清空目标库后再导入（默认是合并更新，不删已有键）
 *
 * 行为：
 * - 目标库不存在时会按 server.mjs 的建表语句创建（同一个 SqliteKv 类）；
 * - 导入的是「原样键值」：name / value 原样，expiration（Unix 秒）写成 expires_at；
 * - 已经过期的键会照实写入（与线上导出瞬间的状态一致），server.mjs 的 get/list 会自动忽略并清理；
 * - 全部写入放在一个事务里，中途失败会整体回滚。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SqliteKv } from './sqlite-kv.mjs'

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const hit = args.find((item) => item.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const hasFlag = (name) => args.includes(`--${name}`)

const IN = resolve(argValue('in', './kv-export.json'))
const DB = resolve(argValue('db', '/var/lib/zenithliteaura/kv.sqlite'))
const DRY_RUN = hasFlag('dry-run')
const REPLACE = hasFlag('replace')

const payload = JSON.parse(readFileSync(IN, 'utf8'))
const entries = Array.isArray(payload.keys) ? payload.keys : []
if (entries.length === 0) {
  console.error(`[import] ${IN} 里没有可导入的键`)
  process.exit(1)
}

const nowSeconds = Math.floor(Date.now() / 1000)
const alreadyExpired = entries.filter((entry) => typeof entry.expiration === 'number' && entry.expiration <= nowSeconds).length

console.log(`[import] 来源：${payload.exportedAt ?? '未知'}（导出时 ${payload.total ?? entries.length} 条）`)
console.log(`[import] 目标库：${DB}`)
console.log(`[import] 待导入 ${entries.length} 条，其中已过期 ${alreadyExpired} 条`)
if (DRY_RUN) {
  const groups = {}
  for (const entry of entries) {
    const group = entry.name.split(':').slice(0, 2).join(':')
    groups[group] = (groups[group] || 0) + 1
  }
  console.log('[import] dry-run 分组统计：')
  console.log(JSON.stringify(groups, null, 1))
  process.exit(0)
}

const kv = new SqliteKv(DB)
const insert = kv.prepare(
  'INSERT INTO kv (name, value, expires_at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(name) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at',
)

let written = 0
kv.exec('BEGIN IMMEDIATE')
try {
  if (REPLACE) kv.exec('DELETE FROM kv')
  for (const entry of entries) {
    if (typeof entry.name !== 'string' || typeof entry.value !== 'string') continue
    const expiresAt = typeof entry.expiration === 'number' && Number.isFinite(entry.expiration) ? Math.trunc(entry.expiration) : null
    insert.run(entry.name, entry.value, expiresAt)
    written += 1
  }
  kv.exec('COMMIT')
} catch (error) {
  kv.exec('ROLLBACK')
  console.error('[import] 失败，已回滚：', error)
  kv.close()
  process.exit(1)
}

console.log(`[import] 写入 ${written} 条（${REPLACE ? '已先清空目标库' : '合并更新'}）`)
console.log(`[import] 库内未过期键数：${kv.count('')}`)
kv.close()
