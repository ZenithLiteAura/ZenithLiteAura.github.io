/**
 * Ubuntu 24.04 上的 Node 宿主：把 Cloudflare Worker（worker/index.ts）换成常驻进程。
 *
 * 路由顺序与 worker/index.ts 完全一致：
 *   1. /admin/api/*        → handleAdminApi（后台登录、内容覆盖、Nexio 管理端）
 *   2. /content.json       → handlePublicContent（公开内容覆盖）
 *   3. /verify/api/beacon  → handleBeacon
 *   4. /verify/cap/*       → handleCapApi（Cap 验证码）
 *   5. /Nexio-Next/api/*   → handleNexioApi（分享 / 反馈 / 公告 / 统计 / receivetext / 教务脚本）
 *   6. /api/stats/beacon   → handleStatsBeacon（Nezo 匿名统计上报）
 *   7. /api/stats/summary  → handleStatsSummary（Nezo 匿名统计汇总）
 *   8. 其余                → dist/ 静态资源
 *   9. 都不命中            → 404 text/plain
 *
 * 关键点：src/ 下的 handler **一行都不用改**。它们只依赖
 * `env.ADMIN_KV`（get/put/delete/list）与 `env.CAP_SECRET` 等环境变量，
 * 这里用 SqliteKv 顶替 Cloudflare KV、用 process.env 顶替 wrangler secret。
 *
 * 运行要求：Node ≥ 24（原生剥离 .ts 类型，无需 tsx / 编译步骤）。
 */

import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { SqliteKv } from './sqlite-kv.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..', '..')

/* ------------------------------ 配置 ------------------------------ */

const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '127.0.0.1'
const DIST_DIR = resolve(process.env.DIST_DIR || join(REPO_ROOT, 'dist'))
const APK_DIR = resolve(process.env.APK_DIR || '/srv/zenithliteaura/apk')
const DB_PATH = resolve(process.env.DB_PATH || '/var/lib/zenithliteaura/kv.sqlite')

/**
 * 是否信任反向代理（Caddy）写入的 X-Forwarded-For / X-Forwarded-Proto。
 * 显式设置 TRUST_PROXY=1/0 时按设置走；否则只有绑定回环地址（127.0.0.1 / ::1 / localhost）
 * 时才信任——这种情况下只有本机的 Caddy 能连上来，伪造不了转发头。
 */
const TRUST_PROXY = (() => {
  const raw = process.env.TRUST_PROXY
  if (raw === '1' || raw === 'true') return true
  if (raw === '0' || raw === 'false') return false
  return HOST === '127.0.0.1' || HOST === '::1' || HOST === 'localhost'
})()

/** 传输层硬上限：超过直接 413，避免把超大请求体读进内存。业务自己的更严上限仍由 handler 判断。 */
const HARD_BODY_LIMIT = 8 * 1024 * 1024
/** APK 上传专用上限：base64 后的请求体不超过 152 MiB（原文件约 100 MB 以内），其余接口仍保持 8 MiB。 */
const APK_UPLOAD_PATH = '/admin/api/nexio/update/upload-apk'
const APK_BODY_LIMIT = 152 * 1024 * 1024
/** 反馈附件上传专用上限：base64 后的请求体不超过 30 MiB（可装下 20 MB 附件）。 */
const FEEDBACK_UPLOAD_PATH = '/Nexio-Next/api/feedback/upload'
const ADMIN_FEEDBACK_UPLOAD_PATH = '/admin/api/nexio/feedback/upload'
const FEEDBACK_UPLOAD_BODY_LIMIT = 30 * 1024 * 1024
const FEEDBACK_RAW_UPLOAD_PATH = '/Nexio-Next/api/feedback/upload-raw'
const FEEDBACK_PART_UPLOAD_PATH = '/Nexio-Next/api/feedback/upload-part'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
}

/* ------------------------------ 载入 handler ------------------------------ */

const load = (relative) => import(pathToFileURL(join(REPO_ROOT, relative)).href)

// API 路由与 Cloudflare Worker、本地 dev 共用同一份 src/router.ts
const { handleApiRequest } = await load('src/router.ts')

const kv = new SqliteKv(DB_PATH)

const env = {
  ADMIN_KV: kv,
  CAP_SECRET: process.env.CAP_SECRET,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ADMIN_USERNAME: process.env.ADMIN_USERNAME,
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
  GITHUB_TOKEN: process.env.GITHUB_TOKEN,
  CAP_E2E_TEST: process.env.CAP_E2E_TEST,
  CAPD_ENDPOINT: process.env.CAPD_ENDPOINT,
  CAPD_SECRET: process.env.CAPD_SECRET,
}

// Node 宿主启动即运行孤儿分片清理（每 10 分钟一次）与孤儿附件清理（每小时一次）
const { initNexioMaintenance } = await load('src/nexionext/nexio-api.ts')
initNexioMaintenance(env)

/* ------------------------------ 静态资源 ------------------------------ */

/**
 * 按资源类型给 Cache-Control。
 *
 * - /assets/ 下带内容哈希的构建产物：文件名随内容变，可以永久缓存（immutable）。
 * - 图片/图标：文件名不带哈希，但内容基本不变，缓存 7 天；过期后浏览器会用 ETag
 *   发一次 IF-NONE-MATCH，命中就只回 304。要立刻更新某张图，改文件名或加 ?v= 查询串。
 * - HTML / JSON / txt：内容可能随发布变化（HTML 里引用的哈希文件名每次构建都会变），
 *   保持 max-age=0 + must-revalidate，每次用 ETag 协商，避免旧 HTML 指向已不存在的旧资源。
 */
function cacheControl(pathname) {
  if (/^\/assets\/.+-[A-Za-z0-9_-]{8,}\.(js|css|woff2?|png|jpe?g|webp|gif|svg)$/.test(pathname)) {
    return 'public, max-age=31536000, immutable'
  }
  if (/\.(png|jpe?g|webp|gif|svg|ico)$/i.test(pathname)) {
    return 'public, max-age=604800, must-revalidate'
  }
  return 'public, max-age=0, must-revalidate'
}

/** 把 URL 路径解析成 dist 内的真实文件；越界或不存在返回 null。 */
async function resolveStatic(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null

  const candidate = normalize(join(DIST_DIR, decoded))
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + sep)) return null

  const tryFile = async (path) => {
    try {
      const info = await stat(path)
      return info.isFile() ? { path, info } : null
    } catch {
      return null
    }
  }

  const direct = await tryFile(candidate)
  if (direct) return direct

  // 目录形式：/projects/stats/ → dist/projects/stats/index.html
  if (decoded.endsWith('/')) return tryFile(join(candidate, 'index.html'))
  return tryFile(join(candidate, 'index.html'))
}

async function serveStatic(req, res, pathname) {
  const found = await resolveStatic(pathname)
  if (!found) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Not found')
    return
  }

  const etag = `W/"${found.info.size.toString(16)}-${Math.trunc(found.info.mtimeMs).toString(16)}"`
  const headers = {
    'content-type': MIME[extname(found.path).toLowerCase()] || 'application/octet-stream',
    'content-length': String(found.info.size),
    'last-modified': found.info.mtime.toUTCString(),
    etag,
    'cache-control': cacheControl(pathname),
    'x-content-type-options': 'nosniff',
  }

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers)
    res.end()
    return
  }

  const method = (req.method || 'GET').toUpperCase()
  if (method === 'HEAD') {
    res.writeHead(200, headers)
    res.end()
    return
  }

  res.writeHead(200, headers)
  createReadStream(found.path).on('error', () => res.destroy()).pipe(res)
}

/** 托管 VPS 本机 APK 文件：/Nexio-Next/releases/<tag>/<file>.apk -> APK_DIR/<tag>/<file>.apk */
async function serveApk(req, res, pathname) {
  const prefix = '/Nexio-Next/releases/'
  if (!pathname.startsWith(prefix)) return false
  let rel
  try {
    rel = decodeURIComponent(pathname.slice(prefix.length))
  } catch {
    res.writeHead(400)
    res.end('Bad request')
    return true
  }
  if (!rel.toLowerCase().endsWith('.apk') || rel.includes('..') || rel.startsWith('/')) {
    res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: '仅支持下载 .apk 文件' }))
    return true
  }
  const filePath = resolve(APK_DIR, rel)
  if (!filePath.startsWith(APK_DIR + sep)) {
    res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: '禁止访问' }))
    return true
  }

  let info
  try {
    info = await stat(filePath)
    if (!info.isFile()) throw new Error('not file')
  } catch {
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: '安装包不存在' }))
    return true
  }

  const baseHeaders = {
    'content-type': 'application/vnd.android.package-archive',
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=3600',
    'last-modified': info.mtime.toUTCString(),
    'content-disposition': `attachment; filename="${filePath.split('/').pop()}"`,
  }

  // 支持 HTTP Range 断点续传
  const rangeHeader = req.headers.range
  let start = 0
  let end = info.size - 1
  let status = 200
  if (rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader))
    if (m) {
      if (m[1] !== '') {
        start = Number(m[1])
        if (m[2] !== '') end = Math.min(Number(m[2]), end)
      } else if (m[2] !== '') {
        start = Math.max(0, info.size - Number(m[2]))
      }
      if (start <= end && start < info.size) {
        status = 206
        baseHeaders['content-range'] = `bytes ${start}-${end}/${info.size}`
      } else {
        res.writeHead(416, { ...baseHeaders, 'content-range': `bytes */${info.size}` })
        res.end()
        return true
      }
    }
  }
  baseHeaders['content-length'] = String(end - start + 1)

  const method = (req.method || 'GET').toUpperCase()
  res.writeHead(status, baseHeaders)
  if (method === 'HEAD') {
    res.end()
    return true
  }
  createReadStream(filePath, { start, end }).on('error', () => res.destroy()).pipe(res)
  return true
}

/* ------------------------------ 请求适配 ------------------------------ */

/** 读取请求体，超过硬上限返回 null（由调用方回 413）。 */
function readBody(req, limit = HARD_BODY_LIMIT) {
  return new Promise((resolveBody) => {
    const chunks = []
    let size = 0
    let done = false
    let overflow = false
    const finish = (value) => {
      if (done) return
      done = true
      resolveBody(value)
    }
    req.on('data', (chunk) => {
      if (overflow) return
      size += chunk.length
      if (size > limit) {
        overflow = true
        // 超限后丢弃剩余数据但不立即断开 socket，让上层能正常返回 413 JSON
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => finish(overflow ? null : Buffer.concat(chunks)))
    req.on('error', () => finish(null))
    req.on('aborted', () => finish(null))
  })
}

/** 还原真实客户端 IP 与协议，供 handler 的限流和同源校验使用。 */
function buildRequest(req, pathname, search, body) {
  const method = (req.method || 'GET').toUpperCase()
  const headers = new Headers()

  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(key, item)
    else headers.set(key, value)
  }

  const socketIp = req.socket.remoteAddress || 'unknown'
  if (TRUST_PROXY) {
    if (!headers.get('x-forwarded-for')) headers.set('x-forwarded-for', socketIp)
  } else {
    // 不信任代理：丢掉一切可伪造的转发头，只用 socket 地址
    headers.delete('x-forwarded-for')
    headers.delete('cf-connecting-ip')
    headers.delete('x-real-ip')
    headers.set('x-forwarded-for', socketIp)
  }

  const forwardedProto = TRUST_PROXY ? req.headers['x-forwarded-proto'] : undefined
  const proto = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() || 'http'
  const host = req.headers.host || `${HOST}:${PORT}`

  const init = { method, headers }
  if (method !== 'GET' && method !== 'HEAD' && body && typeof body.pipe === 'function') {
    // 流式请求体（如 upload-raw 二进制直传）：直接把 req 流转成 Web ReadableStream，不全量读进内存
    init.body = body
    init.duplex = 'half'
  } else if (method !== 'GET' && method !== 'HEAD' && body && body.length > 0) {
    init.body = new Uint8Array(body)
  }
  return new Request(new URL(`${proto}://${host}${pathname}${search}`), init)
}

async function writeResponse(res, response) {
  const headers = {}
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return
    headers[key] = value
  })
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  if (cookies.length) headers['set-cookie'] = cookies

  res.writeHead(response.status, headers)
  if (!response.body) {
    res.end()
    return
  }
  // 支持流式响应（如大附件下载流）：边下边写，不一次性读入内存
  if (typeof response.body.getReader === 'function') {
    Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res)
    return
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  res.end(buffer)
}

/* ------------------------------ 路由 ------------------------------ */

async function route(req, res, pathname, search, body) {
  const request = buildRequest(req, pathname, search, body)
  return handleApiRequest(request, env)
}

const server = createServer((req, res) => {
  void (async () => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const pathname = url.pathname
      const method = (req.method || 'GET').toUpperCase()

      // 健康检查：Cloudflare 上没有这个路径，属于迁移后的新增运维端点
      if (pathname === '/healthz' && (method === 'GET' || method === 'HEAD')) {
        // 只回 ok：反向代理会把 /healthz 也暴露到公网，不回内部路径、库位置与键数
        const payload = JSON.stringify({ ok: true })
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(method === 'HEAD' ? undefined : payload)
        return
      }

      const needsBody = method !== 'GET' && method !== 'HEAD'
      const isRawFeedbackUpload =
        method === 'POST' && (pathname === FEEDBACK_RAW_UPLOAD_PATH || pathname === FEEDBACK_PART_UPLOAD_PATH)
      if (isRawFeedbackUpload) {
        // upload-raw / upload-part 走流式，直接传原始 req 给 handler（由 handler 边读边写盘并限制大小），不在这里缓冲
        const response = await route(req, res, pathname, url.search, req)
        if (response) {
          await writeResponse(res, response)
          return
        }
      }
      const bodyLimit =
        method === 'POST' && pathname === APK_UPLOAD_PATH
          ? APK_BODY_LIMIT
          : method === 'POST' && (pathname === FEEDBACK_UPLOAD_PATH || pathname === ADMIN_FEEDBACK_UPLOAD_PATH)
            ? FEEDBACK_UPLOAD_BODY_LIMIT
            : HARD_BODY_LIMIT
      const body = needsBody ? await readBody(req, bodyLimit) : Buffer.alloc(0)
      if (needsBody && body === null) {
        res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: '请求体过大' }))
        return
      }

      const response = await route(req, res, pathname, url.search, body)
      if (response) {
        await writeResponse(res, response)
        return
      }

      if (await serveApk(req, res, pathname)) return

      await serveStatic(req, res, pathname)
    } catch (error) {
      console.error('[server] unhandled error', error)
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: 'internal_error' }))
      } else {
        res.destroy()
      }
    }
  })()
})

/* ------------------------------ 生命周期 ------------------------------ */

/*
 * keep-alive 空闲超时：Node 默认只有 5 秒，这对这个站点太短。
 *
 * 后台登录要过一次 Cap 工作量证明：客户端拿到 challenge 后要在浏览器里算十几到几十秒
 * （移动设备更久），期间连接是空闲的。5 秒一到服务端就主动 FIN，浏览器随后把 redeem
 * 请求发到一条已被关闭的连接上，表现为「网络错误 / 连接被重置」而不是任何业务报错。
 *
 * Caddy 在前面做反代时，upstream 侧连接同样受这个超时影响，所以调长是必要的。
 * 65 秒高于常见反向代理与客户端的空闲上限（通常 60 秒），既不会让服务端去关
 * 客户端还想复用的连接，也配合下面的 headersTimeout / requestTimeout 形成完整超时链。
 */
const KEEP_ALIVE_TIMEOUT_MS = 65_000
const HEADERS_TIMEOUT_MS = 70_000
// APK 上传走同一 TCP 请求，100 MB 安装包经 base64 后约 133 MB；给足 10 分钟，
// 避免移动网络/家宽上行较慢时被 120 秒的总请求超时截断。普通接口仍受 8 MiB 请求体上限约束。
const REQUEST_TIMEOUT_MS = 600_000

server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS
server.headersTimeout = HEADERS_TIMEOUT_MS
server.requestTimeout = REQUEST_TIMEOUT_MS

/*
 * 过期键清理。
 *
 * Cloudflare KV 自己会回收过期键，SQLite 不会 —— 所以这里自己收。原来只在启动后
 * 每小时跑一次，导致两个问题：重启会重置计时（本服务重启较频繁时永远等不到）、
 * 而且过期键会一直占着空间（实测积压了 31 个 cap:nonce / captoken / 限流键）。
 *
 * 现在改为：
 *   1) 进程启动后立即清理一次；
 *   2) 每 10 分钟清理一次（成本极低：一条带索引的 DELETE）；
 *   3) 失败时打日志，不让异常把定时器带崩。
 */
const PURGE_INTERVAL_MS = 10 * 60 * 1000

function purgeExpiredKeys() {
  try {
    const removed = kv.purgeExpired()
    if (removed > 0) console.log(`[kv] purged ${removed} expired keys`)
    return removed
  } catch (error) {
    console.error('[kv] purge failed', error)
    return 0
  }
}

// 启动即清一次（把停机/重启期间积压的过期键收掉）
const bootPurged = purgeExpiredKeys()
if (bootPurged > 0) console.log(`[kv] boot purge removed ${bootPurged} expired keys`)

const purgeTimer = setInterval(purgeExpiredKeys, PURGE_INTERVAL_MS)
purgeTimer.unref()

server.listen(PORT, HOST, () => {
  console.log(`[server] listening on http://${HOST}:${PORT}`)
  console.log(`[server] dist=${DIST_DIR}`)
  console.log(`[server] db=${DB_PATH}`)
  console.log(`[server] trustProxy=${TRUST_PROXY}`)
  console.log(`[server] keepAliveTimeout=${KEEP_ALIVE_TIMEOUT_MS}ms headersTimeout=${HEADERS_TIMEOUT_MS}ms requestTimeout=${REQUEST_TIMEOUT_MS}ms`)
  if (!env.CAP_SECRET || env.CAP_SECRET.length < 16) console.warn('[server] CAP_SECRET 未配置或短于 16 字节，后台登录会返回 503')
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 8) console.warn('[server] ADMIN_PASSWORD 未配置或短于 8 字节，后台登录会返回 503')
})

let closing = false
const shutdown = (signal) => {
  if (closing) return
  closing = true
  console.log(`[server] ${signal} received, shutting down`)
  clearInterval(purgeTimer)
  server.close(() => {
    try {
      kv.close()
    } catch {
      /* ignore */
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(0), 8000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
