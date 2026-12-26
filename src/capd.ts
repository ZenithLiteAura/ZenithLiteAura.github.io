import type { ServerEnv } from './server-shared.ts'

/**
 * Cap capd 完整版（Docker 服务）的后端适配层。
 *
 * 生产环境通过环境变量 CAPD_ENDPOINT（形如 https://cap.zenithliteaura.site/<siteKey>）
 * 与 CAPD_SECRET 接入 capd；两者都不设置时继续使用内置 capjs-core（本地开发 / 旧部署）。
 * CAP_E2E_TEST=1 的离线自检实例始终走内置核心库，不依赖外部 capd。
 */

export interface CapdConfig {
  endpoint: string
  secret: string
}

export function capdConfig(env: ServerEnv): CapdConfig | null {
  // 离线自检实例固定走内置核心库（selftest 只实现了旧格式挑战的求解）
  if (env.CAP_E2E_TEST === '1') return null
  const endpoint = (env.CAPD_ENDPOINT ?? '').trim().replace(/\/+$/, '')
  const secret = (env.CAPD_SECRET ?? '').trim()
  if (!endpoint || !secret) return null
  return { endpoint, secret }
}

/** 把真实访客 IP 传给 capd（capd 的 ipHeader 已配置为 X-Real-IP），避免所有访客共享代理 IP 的限流。 */
function forwardClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first
  }
  return request.headers.get('x-real-ip')?.trim() || '127.0.0.1'
}

/**
 * 透传给 capd 的请求头：IP、浏览器 User-Agent、客户端提示与语言等。
 * 实例防护开启「拦截非浏览器 UA / 缺少浏览器请求头」后，capd 会直接检查这些头；
 * 透传后 capd 看到的就是真实访客浏览器原本带来的头，而不是 Node 的 fetch 头。
 * 注意：不强行补写浏览器没发的头（不伪造 UA 或 client hints），避免绕过防护初衷。
 */
function capdForwardHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  headers['x-real-ip'] = forwardClientIp(request)
  // 透传的头：原请求有才写；没有时不写。
  // 注意 undici（Node fetch）在未指定 accept-language 时会自动补 `*`，导致下游误以为有语言头；
  // 因此 accept-language / user-agent 缺失时显式传空字符串，让下游 capd 的「缺头拦截」按原请求判定。
  const optionalPass = [
    'accept',
    'accept-encoding',
    'cache-control',
    'referer',
    'sec-ch-ua',
    'sec-ch-ua-mobile',
    'sec-ch-ua-platform',
  ]
  headers['user-agent'] = request.headers.get('user-agent') ?? ''
  headers['accept-language'] = request.headers.get('accept-language') ?? ''
  for (const name of optionalPass) {
    const value = request.headers.get(name)
    if (value) headers[name] = value
  }
  return headers
}

async function readJsonObject(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const data = (await response.json()) as unknown
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export interface CapdProxyResult {
  status: number
  data: Record<string, unknown>
}

export async function capdChallenge(env: ServerEnv, request: Request): Promise<CapdProxyResult> {
  const cfg = capdConfig(env)
  if (!cfg) return { status: 503, data: { error: 'capd_not_configured' } }
  try {
    const response = await fetch(`${cfg.endpoint}/challenge`, {
      method: 'POST',
      headers: capdForwardHeaders(request),
      body: '{}',
      cache: 'no-store',
    })
    const data = await readJsonObject(response)
    return { status: response.status, data: data ?? { error: 'capd_bad_response' } }
  } catch {
    return { status: 502, data: { error: 'capd_unavailable' } }
  }
}

export async function capdRedeem(env: ServerEnv, request: Request, rawBody: string): Promise<CapdProxyResult> {
  const cfg = capdConfig(env)
  if (!cfg) return { status: 503, data: { error: 'capd_not_configured' } }
  try {
    const response = await fetch(`${cfg.endpoint}/redeem`, {
      method: 'POST',
      headers: capdForwardHeaders(request),
      body: rawBody,
      cache: 'no-store',
    })
    const data = await readJsonObject(response)
    return { status: response.status, data: data ?? { error: 'capd_bad_response' } }
  } catch {
    return { status: 502, data: { error: 'capd_unavailable' } }
  }
}

/** 用站点密钥的 secret 向 capd 的 /siteverify 校验并消耗一次性 token。 */
export async function capdSiteverify(env: ServerEnv, token: string): Promise<boolean> {
  const cfg = capdConfig(env)
  if (!cfg) return false
  try {
    const response = await fetch(`${cfg.endpoint}/siteverify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: cfg.secret, response: token }),
      cache: 'no-store',
    })
    const data = await readJsonObject(response)
    return response.ok && data?.success === true
  } catch {
    return false
  }
}
