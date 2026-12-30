import { generateChallenge, validateChallenge } from 'capjs-core'
import type { ValidateChallengeBody } from 'capjs-core'
import { jsonResponse } from '../verify/cap-api.ts'
import {
  handleAdminContent,
  handleSnapshotImport,
  handleSnapshotRefresh,
} from '../content/content-api.ts'
import { kvNonceConsumer } from '../server-shared.ts'
import type { KvStore, ServerEnv } from '../server-shared.ts'
import {
  ADMIN_API_BASE,
  ADMIN_CAP_SCOPE,
  CAP_TOKEN_TTL_MS,
  DEFAULT_ADMIN_USERNAME,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_SECONDS,
  SESSION_COOKIE,
  SESSION_COOKIE_PATH,
  SESSION_TTL_SECONDS,
} from './admin-shared.ts'
import {
  ADMIN_TOKEN_PREFIX,
  hashApiToken,
  isAdminRole,
  readAdminAccounts,
  readApiTokens,
  verifyAdminPassword,
  type AdminIdentity,
  type AdminRole,
} from './admin-accounts.ts'
import { capdChallenge, capdConfig, capdRedeem, capdSiteverify } from '../capd.ts'

/**
 * 管理后台 API。运行时无关：本地由 Vite dev 中间件挂载，线上由 Cloudflare Worker 挂载。
 *
 * 登录的强度构成（Cap 只是其中一层——上游自己把它定性为 speed bump）：
 *   密码（Worker secret，恒定时间比对）
 * + 一次性短时效验证码凭证（KV，2 分钟，用完即删）
 * + 按 IP 的尝试限流与失败锁定
 * + 7 天 HttpOnly / SameSite=Strict / Path=/admin 会话
 */

const encoder = new TextEncoder()

/* ------------------------------- 基础工具 ------------------------------- */

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  const normalised = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalised.padEnd(Math.ceil(normalised.length / 4) * 4, '='))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** 会话签名密钥：域分离后由 CAP_SECRET 派生，省得你再记一个 secret。 */
async function sessionKey(env: ServerEnv): Promise<Uint8Array> {
  const material = env.ADMIN_SESSION_SECRET || `admin-session|${env.CAP_SECRET ?? ''}`
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(material)))
}

async function hmac(keyBytes: Uint8Array, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)))
}

/* ------------------------------- 会话 ------------------------------- */

interface SessionClaims {
  iat: number
  exp: number
  /** 额外管理员账户的用户名；环境变量主管理员签发时也会写入。 */
  sub?: string
  /** full：完整后台；apk：仅版本分发 / APK 管理。旧会话缺省按 full 处理。 */
  role?: AdminRole
}

export async function signSession(
  env: ServerEnv,
  now = Date.now(),
  subject?: AdminIdentity,
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000
  const claims: SessionClaims = { iat: now, exp: expiresAt }
  if (subject) {
    claims.sub = subject.username
    claims.role = subject.role
  }
  const payload = toBase64Url(encoder.encode(JSON.stringify(claims)))
  const signature = toBase64Url(await hmac(await sessionKey(env), payload))
  return { token: `${payload}.${signature}`, expiresAt }
}

async function verifySession(env: ServerEnv, token: string): Promise<SessionClaims | null> {
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null
  const expected = toBase64Url(await hmac(await sessionKey(env), payload))
  if (!constantTimeEqual(expected, signature)) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as {
      iat?: unknown
      exp?: unknown
      sub?: unknown
      role?: unknown
    }
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null
    const role = data.role === undefined ? 'full' : data.role
    if (!isAdminRole(role)) return null
    const sub = typeof data.sub === 'string' ? data.sub : undefined
    return { iat: typeof data.iat === 'number' ? data.iat : 0, exp: data.exp, sub, role }
  } catch {
    return null
  }
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return null
}

/** 本机 http://localhost 下不加 Secure，否则 dev 里 cookie 会被丢掉。 */
export function sessionCookie(request: Request, value: string, maxAge: number, path = SESSION_COOKIE_PATH): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure}`
}

/** 供内容接口复用：只有带有效会话 cookie 才算登录。 */
export async function hasAdminSession(request: Request, env: ServerEnv): Promise<boolean> {
  return (await sessionIdentity(request, env)) !== null
}

async function sessionIdentity(request: Request, env: ServerEnv): Promise<AdminIdentity | null> {
  const token = readCookie(request, SESSION_COOKIE)
  if (!token) return null
  const payload = await verifySession(env, token)
  if (!payload) return null
  return {
    username: payload.sub || env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME,
    role: payload.role ?? 'full',
  }
}

async function bearerIdentity(request: Request, env: ServerEnv): Promise<AdminIdentity | null> {
  const header = request.headers.get('authorization')
  if (!header || !env.ADMIN_KV) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  if (!match || !match[1].startsWith(ADMIN_TOKEN_PREFIX)) return null
  const digest = await hashApiToken(match[1])
  const tokens = await readApiTokens(env.ADMIN_KV)
  for (const token of tokens) {
    if (constantTimeEqual(token.token_sha256, digest)) {
      return { username: token.name, role: token.role }
    }
  }
  return null
}

/** 请求身份：浏览器会话 cookie，或 `Authorization: Bearer zla_pat_...` API Token。 */
async function resolveAdminIdentity(request: Request, env: ServerEnv): Promise<AdminIdentity | null> {
  return (await sessionIdentity(request, env)) ?? (await bearerIdentity(request, env))
}

/* --------------------------- 凭据与限流 --------------------------- */

/**
 * 恒定时间比对：两边都过一遍 HMAC，得到等长摘要再比较，
 * 这样既不泄露长度，也不会有提前 return。
 *
 * 用户名和密码都要比对，而且**两边都算完再合并结果**——
 * 不能因为用户名不对就提前返回，否则时序上能区分出「用户名对了」。
 * 用户名没配就落在默认值 `admin` 上。
 */
async function legacyCredentialsMatch(
  env: ServerEnv,
  providedUser: string,
  providedPassword: string,
): Promise<boolean> {
  const expectedPassword = env.ADMIN_PASSWORD ?? ''
  if (!expectedPassword) return false
  const expectedUser = env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME

  const key = await sessionKey(env)
  const userOk = constantTimeEqual(
    toBase64Url(await hmac(key, `username|${providedUser}`)),
    toBase64Url(await hmac(key, `username|${expectedUser}`)),
  )
  const passwordOk = constantTimeEqual(
    toBase64Url(await hmac(key, `password|${providedPassword}`)),
    toBase64Url(await hmac(key, `password|${expectedPassword}`)),
  )
  return userOk && passwordOk
}

async function kvCredentialsMatch(
  env: ServerEnv,
  providedUser: string,
  providedPassword: string,
): Promise<AdminIdentity | null> {
  if (!env.ADMIN_KV || !providedUser || !providedPassword) return null
  const accounts = await readAdminAccounts(env.ADMIN_KV)
  const target = accounts.find((account) => account.username === providedUser)
  if (target) {
    const ok = await verifyAdminPassword(providedPassword, target.password_hash)
    return ok ? { username: target.username, role: target.role } : null
  }
  // 用户名不匹配时也跑一次同等强度的 PBKDF2，避免通过响应耗时判断账户是否存在
  if (accounts[0]) await verifyAdminPassword(providedPassword, accounts[0].password_hash)
  return null
}

async function authenticateAdmin(
  env: ServerEnv,
  providedUser: string,
  providedPassword: string,
): Promise<AdminIdentity | null> {
  if (await legacyCredentialsMatch(env, providedUser, providedPassword)) {
    return { username: env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME, role: 'full' }
  }
  return kvCredentialsMatch(env, providedUser, providedPassword)
}

function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  )
}

async function limitLogin(kv: KvStore, ip: string): Promise<{ limited: boolean; retryAfter: number }> {
  if (await kv.get(`lock:login:${ip}`)) {
    return { limited: true, retryAfter: LOGIN_WINDOW_SECONDS }
  }
  const count = Number((await kv.get(`rl:login:${ip}`)) ?? '0')
  if (count >= LOGIN_MAX_ATTEMPTS) {
    return { limited: true, retryAfter: LOGIN_WINDOW_SECONDS }
  }
  // 滑动窗口：每次尝试顺延 TTL
  await kv.put(`rl:login:${ip}`, String(count + 1), { expirationTtl: LOGIN_WINDOW_SECONDS })
  return { limited: false, retryAfter: 0 }
}

async function recordFailure(kv: KvStore, ip: string): Promise<void> {
  const key = `fail:login:${ip}`
  const failures = Number((await kv.get(key)) ?? '0') + 1
  await kv.put(key, String(failures), { expirationTtl: LOGIN_WINDOW_SECONDS })
  if (failures >= LOGIN_MAX_FAILURES) {
    await kv.put(`lock:login:${ip}`, '1', { expirationTtl: LOGIN_WINDOW_SECONDS })
  }
}

async function clearFailures(kv: KvStore, ip: string): Promise<void> {
  await kv.delete(`fail:login:${ip}`)
  await kv.delete(`rl:login:${ip}`)
}

/* ------------------------------- 配置检查 ------------------------------- */

/** 返回缺失项列表；空数组表示配置齐全。 */
export function missingConfig(env: ServerEnv): string[] {
  const missing: string[] = []
  if (!env.CAP_SECRET || env.CAP_SECRET.length < 16) missing.push('CAP_SECRET')
  if (!env.ADMIN_KV) missing.push('ADMIN_KV（KV 命名空间）')
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 8) missing.push('ADMIN_PASSWORD')
  return missing
}

/* ------------------------------- 各路由 ------------------------------- */

async function capChallenge(request: Request, env: ServerEnv): Promise<Response> {
  if (capdConfig(env)) {
    const result = await capdChallenge(env, request)
    return jsonResponse(result.data, result.status)
  }
  const options = env.CAP_E2E_TEST === '1'
    // 仅离线 selftest 实例：小参数 SHA-256 挑战，免去浏览器仪表化步骤
    ? { scope: ADMIN_CAP_SCOPE, challengeCount: 5, challengeSize: 16, challengeDifficulty: 2 }
    : { scope: ADMIN_CAP_SCOPE, instrumentation: true }
  return jsonResponse(
    await generateChallenge(env.CAP_SECRET as string, options),
  )
}

async function capRedeem(request: Request, env: ServerEnv): Promise<Response> {
  const kv = env.ADMIN_KV as KvStore
  if (capdConfig(env)) {
    const rawBody = await request.text().catch(() => '')
    const result = await capdRedeem(env, request, rawBody)
    if (result.status >= 200 && result.status < 300 && result.data.success === true && typeof result.data.token === 'string') {
      const expires = typeof result.data.expires === 'number' ? result.data.expires : Date.now() + CAP_TOKEN_TTL_MS
      // 与内置模式一致：整串 token 的 sha256 作为一次性键，登录时消耗
      await kv.put(`captoken:${await sha256Hex(result.data.token)}`, String(expires), {
        expirationTtl: Math.ceil(CAP_TOKEN_TTL_MS / 1000),
      })
    }
    return jsonResponse(result.data, result.status)
  }
  const body = (await request.json()) as ValidateChallengeBody
  const result = await validateChallenge(env.CAP_SECRET as string, body, {
    scope: ADMIN_CAP_SCOPE,
    tokenTtlMs: CAP_TOKEN_TTL_MS,
    consumeNonce: kvNonceConsumer(kv),
  })

  // 通过后把凭证记进 KV，登录时一次性消费。
  // 用「整串 token 的 sha256」作键，因此不依赖 capjs-core 的 token 格式。
  if (result.success) {
    await kv.put(`captoken:${await sha256Hex(result.token)}`, String(result.expires), {
      expirationTtl: Math.ceil(CAP_TOKEN_TTL_MS / 1000),
    })
  }

  return jsonResponse(result)
}

async function login(request: Request, env: ServerEnv): Promise<Response> {
  const kv = env.ADMIN_KV as KvStore
  const ip = clientIp(request)

  const limited = await limitLogin(kv, ip)
  if (limited.limited) {
    return jsonResponse({ error: 'rate_limited', retryAfter: limited.retryAfter }, 429, {
      'retry-after': String(limited.retryAfter),
    })
  }

  const body = (await request.json().catch(() => null)) as
    | { username?: string; password?: string; capToken?: string }
    | null
  const fail = async (): Promise<Response> => {
    await recordFailure(kv, ip)
    // 不区分「用户名错」「密码错」还是「验证码错」
    return jsonResponse({ error: 'invalid_credentials' }, 401)
  }

  if (!body?.capToken) return fail()

  // 先消耗验证码凭证：同一个凭证不能反复用来试密码
  if (capdConfig(env)) {
    // capd 模式下 KV 里只记录“已通过 redeem 的凭证哈希”；真正的一次性校验交给 capd /siteverify
    const tokenKey = `captoken:${await sha256Hex(body.capToken)}`
    if (!(await kv.get(tokenKey))) return fail()
    const verified = await capdSiteverify(env, body.capToken)
    await kv.delete(tokenKey)
    if (!verified) return fail()
  } else {
    const tokenKey = `captoken:${await sha256Hex(body.capToken)}`
    if (!(await kv.get(tokenKey))) return fail()
    await kv.delete(tokenKey)
  }

  // 用户名与密码都去掉首尾空白：复制粘贴时很容易带上尾随空格，
  // 而那看起来和没带一模一样（输入框里只显示一个圆点），排查起来很费劲。
  const providedUser = String(body.username ?? '').trim()
  const providedPassword = String(body.password ?? '').trim()

  const identity = await authenticateAdmin(env, providedUser, providedPassword)
  if (!identity) {
    return fail()
  }

  await clearFailures(kv, ip)
  const { token, expiresAt } = await signSession(env, Date.now(), identity)
  return jsonResponse({ ok: true, expiresAt, username: identity.username, role: identity.role }, 200, {
    'set-cookie': sessionCookie(request, token, SESSION_TTL_SECONDS),
  })
}

async function session(request: Request, env: ServerEnv): Promise<Response> {
  const missing = missingConfig(env)
  if (missing.length > 0) {
    // 配置不全时仍然回答，让页面能显示明确的提示而不是白屏
    return jsonResponse({ authenticated: false, configured: false, missing })
  }
  const token = readCookie(request, SESSION_COOKIE)
  const payload = token ? await verifySession(env, token) : null
  return jsonResponse({
    authenticated: Boolean(payload),
    configured: true,
    expiresAt: payload?.exp ?? null,
    username: payload ? (payload.sub || env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME) : null,
    role: payload ? (payload.role ?? 'full') : null,
  })
}

async function logout(request: Request): Promise<Response> {
  return jsonResponse({ ok: true }, 200, {
    'set-cookie': sessionCookie(request, '', 0),
  })
}

/* ------------------------------- 入口 ------------------------------- */

export async function handleAdminApi(request: Request, env: ServerEnv): Promise<Response> {
  const pathname = new URL(request.url).pathname
  const route = pathname.slice(ADMIN_API_BASE.length).replace(/\/+$/, '')
  const method = request.method

  // session 是只读的，允许在未配置时也回答
  if (route === 'session') {
    if (method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405)
    return session(request, env)
  }

  // Nexio Next 管理端专用会话（Path=/admin），用于后台页面读写反馈
  if (route === 'nexio/session') {
    if (method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405)
    const identity = await resolveAdminIdentity(request, env)
    if (!identity) return jsonResponse({ authenticated: false }, 200)
    return jsonResponse({
      authenticated: true,
      ok: true,
      username: identity.username,
      role: identity.role,
    }, 200)
  }

  // 需要登录的路由：内容读写 + 快照刷新/导入（必须有效会话，否则任何人都能改站点内容）
  const needsAuth =
    route === 'content' || route === 'github/snapshot' || route === 'github/import'
  if (needsAuth) {
    const allowed = route === 'content' ? ['GET', 'PUT', 'DELETE'] : ['POST']
    if (!allowed.includes(method)) {
      return jsonResponse({ error: 'method_not_allowed' }, 405)
    }
    const identity = await resolveAdminIdentity(request, env)
    if (!identity) {
      return jsonResponse({ error: 'unauthorized' }, 401)
    }
    const origin = request.headers.get('origin')
    if (method !== 'GET' && origin && origin !== new URL(request.url).origin) {
      return jsonResponse({ error: 'forbidden' }, 403)
    }
    if (identity.role !== 'full') return jsonResponse({ error: 'forbidden' }, 403)
    if (!env.ADMIN_KV) {
      const missingKv = missingConfig(env)
      return jsonResponse(
        { error: 'server_not_configured', missing: missingKv, message: '缺少 ADMIN_KV' },
        503,
      )
    }
    if (route === 'github/snapshot') return handleSnapshotRefresh(env)
    if (route === 'github/import') return handleSnapshotImport(request, env)
    return handleAdminContent(request, env)
  }

  // Nexio Next 管理端：反馈读写 + 公告管理 + 收到文本 + 匿名统计只读汇总（复用后台会话；Path=/admin）
  if (
    route === 'nexio/stats' ||
    route === 'nexio/notice' ||
    route === 'nexio/update' ||
    route === 'nexio/update/upload-apk' ||
    route === 'nexio/update/beta' ||
    route === 'nexio/update/beta/history' ||
    route === 'nexio/update/stable/history' ||
    route === 'nexio/feedback/upload' ||
    route === 'nexio/update/activate' ||
    route === 'nexio/update/history' ||
    route === 'nexio/update/history/delete' ||
    route === 'nexio/texts' ||
    route === 'nexio/texts/update' ||
    route === 'nexio/texts/delete' ||
    route === 'nexio/texts/dedupe' ||
    route.startsWith('nexio/feedback')
  ) {
    const { handleNexioAdmin } = await import('../nexionext/nexio-api.ts')
    const identity = await resolveAdminIdentity(request, env)
    if (!identity) return jsonResponse({ error: 'unauthorized' }, 401)
    if (identity.role !== 'full') {
      const apkRoutes = new Set([
        'nexio/update',
        'nexio/update/upload-apk',
        'nexio/update/beta',
        'nexio/update/beta/history',
        'nexio/update/stable/history',
        'nexio/update/activate',
        'nexio/update/history',
        'nexio/update/history/delete',
      ])
      if (!apkRoutes.has(route)) return jsonResponse({ error: 'forbidden' }, 403)
    }
    const allowed =
      route === 'nexio/stats'
        ? ['GET']
        : route === 'nexio/texts'
          ? ['GET']
        : route.startsWith('nexio/texts/')
          ? ['POST']
        : route === 'nexio/notice'
          ? ['GET', 'POST', 'DELETE']
        : route === 'nexio/update'
          ? ['GET', 'POST', 'DELETE']
        : route === 'nexio/update/history'
          ? ['GET']
        : route === 'nexio/update/beta' || route === 'nexio/update/beta/history' || route === 'nexio/update/stable/history'
          ? route === 'nexio/update/beta' ? ['GET', 'POST', 'DELETE'] : ['GET']
        : route === 'nexio/feedback'
          ? ['GET', 'POST', 'DELETE']
          : ['POST']
    if (!allowed.includes(method)) return jsonResponse({ error: 'method_not_allowed' }, 405)
    const origin = request.headers.get('origin')
    if (method !== 'GET' && origin && origin !== new URL(request.url).origin) return jsonResponse({ error: 'forbidden' }, 403)
    if (!env.ADMIN_KV) return jsonResponse({ error: 'server_not_configured', message: '缺少 ADMIN_KV' }, 503)
    return handleNexioAdmin(request, env, route.slice('nexio/'.length))
  }

  if (method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405)

  const missing = missingConfig(env)
  if (missing.length > 0) {
    return jsonResponse(
      { error: 'server_not_configured', missing, message: `后端缺少：${missing.join('、')}` },
      503,
    )
  }

  // 跨站提交直接拒绝（登录是未认证端点，这仍能挡掉被第三方页面驱动的提交）
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) {
    return jsonResponse({ error: 'forbidden' }, 403)
  }

  try {
    switch (route) {
      case 'cap/challenge':
        return await capChallenge(request, env)
      case 'cap/redeem':
        return await capRedeem(request, env)
      case 'login':
        return await login(request, env)
      case 'logout':
        return await logout(request)
      default:
        return jsonResponse({ error: 'not_found' }, 404)
    }
  } catch (error) {
    return jsonResponse(
      { error: 'internal_error', message: error instanceof Error ? error.message : String(error) },
      500,
    )
  }
}
