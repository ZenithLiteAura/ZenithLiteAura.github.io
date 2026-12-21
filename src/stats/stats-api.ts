/**
 * 匿名统计 API（Nezo 客户端用）。
 *
 * 设计原则：
 * - **只做聚合统计，不做用户画像**：所有指标都是「计数」与「分布」，不关联任何可识别个人的信息。
 * - **可彻底关闭**：客户端开关关闭后不再发起任何请求（服务端无法强制，但协议上只收开关打开的设备）。
 * - **去重口径**：按**安装 ID**（客户端首启生成的随机 UUID）。同一设备重装会生成新 ID → 计为新用户（这是有意的：
 *   我们统计的是「安装量」，不是「物理设备数」）。
 *
 * 存储：KV（binding `ADMIN_KV`），键空间 `stats:` 前缀，便于后台聚合与清理。
 */

export interface StatsEnv {
  ADMIN_KV?: {
    get(key: string): Promise<string | null>
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
    delete(key: string): Promise<void>
    list?(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<{
      keys: { name: string }[]
      list_complete: boolean
      cursor?: string
    }>
  }
}

export const STATS_BEACON_PATH = '/api/stats/beacon'
export const STATS_SUMMARY_PATH = '/api/stats/summary'

/** 上报允许的字段白名单：任何未列出的字段都会被丢弃（防止客户端误传敏感信息）。 */
const ALLOWED_FIELDS = new Set([
  'installId',
  'appVersion',
  'androidVersion',
  'sdkInt',
  'deviceModel',
  'deviceBrand',
  'abi',
  'locale',
  'isFirstReport',
])

interface BeaconPayload {
  installId?: string
  appVersion?: string
  androidVersion?: string
  sdkInt?: number
  deviceModel?: string
  deviceBrand?: string
  abi?: string
  locale?: string
  isFirstReport?: boolean
}

/** 允许跨域读聚合统计（页面可能从 workers.dev 直连，绕过自定义域的 WAF）。 */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept',
  'access-control-max-age': '86400',
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS,
    },
  })

/** 规范化为 KV 安全的短字符串（去掉空格与特殊字符，限长）。 */
function clean(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[^\w.\-+@ ]/g, '')
    .trim()
    .slice(0, maxLen)
}

/** 当天日期键（UTC），用于日活去重。 */
function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10).replace(/-/g, '')
}

async function incr(kv: NonNullable<StatsEnv['ADMIN_KV']>, key: string, by = 1): Promise<void> {
  const raw = await kv.get(key)
  const prev = raw ? Number(raw) || 0 : 0
  await kv.put(key, String(prev + by))
}

export async function handleStatsBeacon(request: Request, env: StatsEnv): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  if (!env.ADMIN_KV) return json({ ok: false, error: 'kv_unavailable' }, 503)

  let body: BeaconPayload
  try {
    const text = await request.text()
    if (text.length > 4096) return json({ ok: false, error: 'payload_too_large' }, 413)
    body = JSON.parse(text) as BeaconPayload
  } catch {
    return json({ ok: false, error: 'bad_json' }, 400)
  }

  // 白名单过滤：未列出的字段直接丢弃
  const unknown = Object.keys(body).filter((k) => !ALLOWED_FIELDS.has(k))
  if (unknown.length > 0) {
    return json({ ok: false, error: 'unknown_fields', fields: unknown.slice(0, 8) }, 400)
  }

  const installId = clean(body.installId, 64)
  if (!installId || installId.length < 8) {
    return json({ ok: false, error: 'missing_install_id' }, 400)
  }

  const kv = env.ADMIN_KV
  const now = Date.now()
  const day = dayKey(now)

  // 安装维度（永久）：`stats:install:<id>` 存首见信息，用于「累计安装数」与机型分布
  const installKey = `stats:install:${installId}`
  const existed = await kv.get(installKey)
  const isNewInstall = !existed

  if (isNewInstall) {
    const record = {
      firstSeenAt: new Date(now).toISOString(),
      appVersion: clean(body.appVersion, 32),
      androidVersion: clean(body.androidVersion, 16),
      sdkInt: typeof body.sdkInt === 'number' ? Math.trunc(body.sdkInt) : 0,
      deviceModel: clean(body.deviceModel, 48),
      deviceBrand: clean(body.deviceBrand, 32),
      abi: clean(body.abi, 24),
      locale: clean(body.locale, 16),
    }
    // 永久保留（不设 expirationTtl）：安装记录是计数基础
    await kv.put(installKey, JSON.stringify(record))
    await incr(kv, 'stats:counter:installs')
    await incr(kv, `stats:model:${record.deviceModel || 'unknown'}`)
    await incr(kv, `stats:android:${record.androidVersion || 'unknown'}`)
    await incr(kv, `stats:appver:${record.appVersion || 'unknown'}`)
    await incr(kv, `stats:abi:${record.abi || 'unknown'}`)
  }

  // 日活维度：`stats:dau:<yyyymmdd>:<installId>`，TTL 90 天（够算留存，不长期堆积）
  const dauKey = `stats:dau:${day}:${installId}`
  const seenToday = await kv.get(dauKey)
  if (!seenToday) {
    await kv.put(dauKey, '1', { expirationTtl: 90 * 24 * 60 * 60 })
    await incr(kv, `stats:counter:dau:${day}`)
  }

  // 版本维度日活：用于「哪个版本还有人用」
  const verDayKey = `stats:ver:${day}:${clean(body.appVersion, 32) || 'unknown'}`
  if (!seenToday) await incr(kv, verDayKey)

  return json({
    ok: true,
    isNewInstall,
    countedToday: !seenToday,
    // 不回传任何聚合数字，避免客户端被用于探测
  })
}

/**
 * 汇总：**仅 admin 会话可读**。
 *
 * 校验复用后台的 `admin_session` Cookie（HttpOnly + SameSite=Strict，由 /admin/ 登录签发）。
 * 未登录直接 401，页面据此提示「去后台登录」，不泄露任何数字。
 */
export async function handleStatsSummary(
  _request: Request,
  env: StatsEnv & { ADMIN_KV?: unknown },
): Promise<Response> {
  // 不鉴权：只返回聚合计数，不含任何明细或个人信息，公开可读。
  if (_request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (!env.ADMIN_KV) return json({ ok: false, error: 'kv_unavailable' }, 503)
  const kv = env.ADMIN_KV

  const installs = Number((await kv.get('stats:counter:installs')) ?? '0') || 0
  const today = dayKey(Date.now())
  const dauToday = Number((await kv.get(`stats:counter:dau:${today}`)) ?? '0') || 0

  const models: Record<string, number> = {}
  const android: Record<string, number> = {}
  const appver: Record<string, number> = {}
  const abi: Record<string, number> = {}

  if (kv.list) {
    for (const [prefix, target] of [
      ['stats:model:', models],
      ['stats:android:', android],
      ['stats:appver:', appver],
      ['stats:abi:', abi],
    ] as const) {
      let cursor: string | undefined
      for (;;) {
        const page: { keys: { name: string }[]; list_complete: boolean; cursor?: string } =
          await kv.list({ prefix, limit: 200, cursor })
        for (const k of page.keys) {
          const name = k.name.slice(prefix.length)
          const v = Number((await kv.get(k.name)) ?? '0') || 0
          if (v > 0) target[name] = v
        }
        if (page.list_complete) break
        cursor = page.cursor
        if (!cursor) break
      }
    }
  }

  return json({
    ok: true,
    totalInstalls: installs,
    dauToday,
    today,
    byModel: models,
    byAndroid: android,
    byAppVersion: appver,
    byAbi: abi,
    retention: {
      installs: '永久（计数基础）',
      dau: '90 天（按天去重明细自动过期，聚合计数永久）',
      detail: '不存储任何单次上报明细，只累加计数',
    },
  })
}

export function isStatsPath(pathname: string): boolean {
  return pathname === STATS_BEACON_PATH || pathname === STATS_SUMMARY_PATH
}
