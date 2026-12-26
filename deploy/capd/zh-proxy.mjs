#!/usr/bin/env node
/**
 * capd 管理台中文化反向代理（运行时 DOM 翻译层）。
 *
 * 监听 127.0.0.1:3101，把请求原样转发给 127.0.0.1:3100 的 capd 容器；
 * 仅对 text/html 响应做一处注入：在 </body> 前加入同源脚本 /__zh/zh.js（capd 的 CSP 允许 'self' 脚本）。
 * /__zh/zh.js 由本进程直接提供（读取同目录 zh.js）。WebSocket（Events 实时模式）原样透传。
 *
 * 不改官方镜像、不改 capd 数据；移除本代理并把 Caddy 指回 3100 即可完全恢复原版英文界面。
 */
import http from 'node:http'
import net from 'node:net'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const UPSTREAM_HOST = process.env.ZH_UPSTREAM_HOST || '127.0.0.1'
const UPSTREAM_PORT = Number(process.env.ZH_UPSTREAM_PORT || 3100)
const HOST = process.env.ZH_PROXY_HOST || '127.0.0.1'
const PORT = Number(process.env.ZH_PROXY_PORT || 3101)
const SNIPPET = '<script src="/__zh/zh.js" defer></script>'
const ZH_PREFIX = '/__zh/'

async function sendZhScript(res) {
  try {
    const body = await readFile(path.join(HERE, 'zh.js'))
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    })
    res.end(body)
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('zh.js missing: ' + (error instanceof Error ? error.message : String(error)))
  }
}

function stripHopHeaders(headers) {
  const out = { ...headers }
  // 让上游返回未压缩内容，便于在 HTML 中注入脚本
  out['accept-encoding'] = 'identity'
  // 避免 304 空响应导致无法注入
  delete out['if-none-match']
  delete out['if-modified-since']
  delete out['if-range']
  return out
}

const server = http.createServer((req, res) => {
  const url = req.url || '/'
  if (url === ZH_PREFIX + 'zh.js' || url.startsWith(ZH_PREFIX + 'zh.js?')) {
    void sendZhScript(res)
    return
  }

  const headers = stripHopHeaders(req.headers)
  headers.host = req.headers.host || `127.0.0.1:${UPSTREAM_PORT}`

  const upstream = http.request(
    { host: UPSTREAM_HOST, port: UPSTREAM_PORT, method: req.method, path: url, headers },
    (upRes) => {
      const contentType = String(upRes.headers['content-type'] || '')
      const isHtml = contentType.includes('text/html')
      if (req.method === 'GET' && isHtml && upRes.statusCode === 200) {
        const chunks = []
        upRes.on('data', (chunk) => chunks.push(chunk))
        upRes.on('end', () => {
          let html = Buffer.concat(chunks).toString('utf8')
          if (html.includes('</body>') && !html.includes('/__zh/zh.js')) {
            html = html.replace('</body>', `${SNIPPET}</body>`)
          }
          const out = { ...upRes.headers }
          delete out['content-length']
          delete out['transfer-encoding']
          delete out['content-encoding']
          out['content-length'] = Buffer.byteLength(html)
          out['cache-control'] = 'no-cache'
          res.writeHead(upRes.statusCode || 200, out)
          res.end(html)
        })
        upRes.on('error', () => { try { res.destroy() } catch {} })
        return
      }
      res.writeHead(upRes.statusCode || 502, upRes.headers)
      upRes.pipe(res)
      upRes.on('error', () => { try { res.destroy() } catch {} })
    },
  )
  upstream.on('error', (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: 'zh_proxy_upstream_unavailable', message: error.message }))
    } else {
      res.destroy()
    }
  })
  req.on('aborted', () => upstream.destroy())
  req.pipe(upstream)
})

// WebSocket 透传（capd 的 Events Live 模式）
server.on('upgrade', (req, clientSocket, head) => {
  const headers = { ...req.headers }
  headers.host = req.headers.host || `127.0.0.1:${UPSTREAM_PORT}`
  const upstream = http.request({
    host: UPSTREAM_HOST, port: UPSTREAM_PORT, method: req.method, path: req.url || '/', headers,
  })
  upstream.on('upgrade', (upRes, upSocket, upHead) => {
    let raw = 'HTTP/1.1 101 Switching Protocols\r\n'
    for (let i = 0; i < upRes.rawHeaders.length; i += 2) raw += `${upRes.rawHeaders[i]}: ${upRes.rawHeaders[i + 1]}\r\n`
    raw += '\r\n'
    clientSocket.write(raw)
    if (upHead && upHead.length) clientSocket.write(upHead)
    if (head && head.length) upSocket.write(head)
    upSocket.pipe(clientSocket)
    clientSocket.pipe(upSocket)
    upSocket.on('error', () => clientSocket.destroy())
    clientSocket.on('error', () => upSocket.destroy())
  })
  upstream.on('response', (upRes) => {
    let raw = `HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}\r\n`
    for (let i = 0; i < upRes.rawHeaders.length; i += 2) raw += `${upRes.rawHeaders[i]}: ${upRes.rawHeaders[i + 1]}\r\n`
    raw += '\r\n'
    clientSocket.write(raw)
    upRes.pipe(clientSocket)
  })
  upstream.on('error', () => { try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') } catch {} })
  upstream.end()
})

server.keepAliveTimeout = 65_000
server.headersTimeout = 70_000
server.requestTimeout = 0

server.listen(PORT, HOST, () => {
  console.log(`[zh-proxy] listening http://${HOST}:${PORT} -> http://${UPSTREAM_HOST}:${UPSTREAM_PORT}`)
})

const shutdown = (signal) => {
  console.log(`[zh-proxy] ${signal} received, shutting down`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
