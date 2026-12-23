/**
 * 从 Cloudflare KV 全量导出键值，供迁到 Ubuntu 的 SQLite。
 *
 * 用法（在你自己的机器上跑，需要 Cloudflare API Token 或 wrangler 的 OAuth token）：
 *   node deploy/ubuntu/export-kv.mjs --out=./kv-export.json
 *
 * 认证（按优先级）：
 *   1. 环境变量 CLOUDFLARE_API_TOKEN（推荐：给一个只读 KV 的 API Token）
 *   2. 读 ~/.wrangler/config/default.toml 里的 oauth_token（需要先 `wrangler login`）
 *
 * 可选环境变量：
 *   CF_ACCOUNT_ID   默认 8b4e2736161b0ec32873f4c3c657c078
 *   CF_KV_NAMESPACE 默认 5855d7f8c9444bb7a3f3957b68f0b98f
 *   KV_PREFIX       只导出某个前缀（默认导出全部）
 *
 * 导出格式：
 *   { exportedAt, account, namespace, total, keys: [{ name, value, expiration }] }
 *   - expiration 是 Unix 秒（来自 KV 元数据）；null 表示永不过期。
 *   - 值一律按字符串保存；JSON 值在导入端再解析。
 *
 * 说明：这是只读操作，不会修改线上任何数据。
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const argValue = (name, fallback) => {
  const hit = args.find((item) => item.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}

const OUT = resolve(argValue('out', './kv-export.json'))
const ACCOUNT = process.env.CF_ACCOUNT_ID || '8b4e2736161b0ec32873f4c3c657c078'
const NAMESPACE = process.env.CF_KV_NAMESPACE || '5855d7f8c9444bb7a3f3957b68f0b98f'
const PREFIX = process.env.KV_PREFIX || ''

function wranglerToken() {
  try {
    const file = resolve(homedir(), '.wrangler', 'config', 'default.toml')
    const line = readFileSync(file, 'utf8').split(/\r?\n/).find((item) => /^oauth_token\s*=/.test(item))
    return line ? line.replace(/^[^=]+=\s*"|"\s*$/g, '') : ''
  } catch {
    return ''
  }
}

const TOKEN = process.env.CLOUDFLARE_API_TOKEN || wranglerToken()
if (!TOKEN) {
  console.error('缺少 Cloudflare 凭证：请设置 CLOUDFLARE_API_TOKEN，或先执行 `wrangler login`。')
  process.exit(1)
}

const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/storage/kv/namespaces/${NAMESPACE}`
const headers = { Authorization: `Bearer ${TOKEN}` }

async function api(path, init) {
  const response = await fetch(BASE + path, { ...init, headers: { ...headers, ...(init?.headers || {}) } })
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* 非 JSON：按原样返回 */
  }
  if (!response.ok || (json && json.success === false)) {
    throw new Error(`${response.status} ${path} ${JSON.stringify(json?.errors ?? text).slice(0, 300)}`)
  }
  return json ?? text
}

async function listKeys() {
  const all = []
  let cursor = ''
  for (let page = 0; page < 500; page += 1) {
    const query = `?limit=1000${PREFIX ? `&prefix=${encodeURIComponent(PREFIX)}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const result = await api('/keys' + query)
    all.push(...(result.result ?? []))
    const next = result.result_info?.cursor
    if (!next || next === cursor) break
    cursor = next
  }
  return all
}

async function readValue(name) {
  const response = await fetch(`${BASE}/values/${encodeURIComponent(name)}`, { headers })
  if (!response.ok) throw new Error(`${response.status} value ${name}`)
  return response.text()
}

const started = Date.now()
const keys = await listKeys()
console.log(`[export] 列出 ${keys.length} 个键（前缀：${PREFIX || '全部'}）`)

const entries = []
let skipped = 0
for (const [index, key] of keys.entries()) {
  let value
  try {
    value = await readValue(key.name)
  } catch (error) {
    skipped += 1
    console.warn(`[export] 跳过 ${key.name}: ${error.message}`)
    continue
  }
  entries.push({ name: key.name, value, expiration: typeof key.expiration === 'number' ? key.expiration : null })
  if ((index + 1) % 50 === 0) console.log(`[export] 已读取 ${index + 1}/${keys.length}`)
}

const payload = {
  exportedAt: new Date().toISOString(),
  account: ACCOUNT,
  namespace: NAMESPACE,
  prefix: PREFIX,
  total: entries.length,
  skipped,
  keys: entries,
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify(payload, null, 2), 'utf8')
console.log(`[export] 完成：${entries.length} 条，跳过 ${skipped} 条，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`)
console.log(`[export] 文件：${pathToFileURL(OUT).pathname}`)
