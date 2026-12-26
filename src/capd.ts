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
      headers: { 'content-type': 'application/json', 'x-real-ip': forwardClientIp(request) },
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
      headers: { 'content-type': 'application/json', 'x-real-ip': forwardClientIp(request) },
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
