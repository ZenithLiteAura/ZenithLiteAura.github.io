import type { KvStore, ServerEnv } from '../server-shared.ts'

/**
 * Nexio Next 自建后端（/Nexio-Next/api/*）。
 *
 * 直接复用站点的 ADMIN_KV；键空间全部以 `nexio-next:` 开头，
 * 不会碰到站点内容覆盖（content:*）和验证码/统计键。
 *
 * 范围：课表分享口令、应用内反馈/开发进度、启动公告、匿名统计、AI 教务脚本上传、管理端读写。
 * 不实现赞赏名单、旧版加密 AI 代理，也不代理原服务器。
 */

export const NEXIO_BASE = '/Nexio-Next'

const MAX_BODY_BYTES = 1024 * 1024
const DEFAULT_SHARE_TTL_SECONDS = 30 * 60
const SHARE_NOTE_LIMIT = 50
const MAX_SHARE_NAME = 80
const MAX_FEEDBACK_TITLE = 80
const MAX_FEEDBACK_CONTENT = 2000
const MAX_EMAIL = 120
const MAX_SCHOOL = 64
const MAX_SCRIPT = 512 * 1024
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/
const STATS_DEVICE_RE = /^[A-Za-z0-9_-]{1,128}$/
const STATS_PLATFORMS = ['android', 'ios', 'harmony', 'desktop'] as const
type StatsPlatform = (typeof STATS_PLATFORMS)[number]
const STATS_PLATFORM_SET = new Set<string>(STATS_PLATFORMS)
const STATS_BODY_LIMIT = 16 * 1024
const STATS_INSTALL_PREFIX = 'nexio-next:stats:install:'
const STATS_ACTIVE_PREFIX = 'nexio-next:stats:active:'
const STATS_RATE_LIMIT = 120
const STATS_RATE_WINDOW_SECONDS = 600
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const NOTICE_KEY = 'nexio-next:notice'
const NOTICE_TITLE_MAX = 100
const NOTICE_CONTENT_MAX = 4000
const TEXT_PREFIX = 'nexio-next:text:'
const TEXT_BODY_LIMIT = 64 * 1024
const TEXT_USERNAME_MAX = 128
const TEXT_PASSWORD_MAX = 256
const TEXT_PACK_ID_MAX = 100
const TEXT_SOURCE_MAX = 200
const TEXT_RATE_LIMIT = 60
const TEXT_RATE_WINDOW_SECONDS = 600
const SHARE_CODE_RE = /^[A-Za-z0-9_-]{8,32}$/
const APPROVED_TYPES = new Set(['bug', 'feature'])
// 原版 Nexio 客户端状态词表（10 个）。自建云端首版曾用 open/reviewing/in_progress/fixed/released/closed 六态，
// 现已切回原版；旧记录在读取/后台展示时按 LEGACY_STATUS_MAP 归一化，客户端无需知道旧值。
const APPROVED_STATUSES = new Set([
  'pending', 'received', 'reviewing', 'planned', 'in_progress',
  'done', 'pending_release', 'released', 'rejected', 'duplicate',
])

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  received: '已收到',
  reviewing: '评估中',
  planned: '已排期',
  in_progress: '修复中',
  done: '开发完成',
  pending_release: '开发完成待发版',
  released: '已发版',
  rejected: '暂不采纳',
  duplicate: '重复提交',
}

// 自建云端首版六态 → 原版十态（只影响已有旧记录/旧管理端请求的兼容归一化）
const LEGACY_STATUS_MAP: Record<string, string> = {
  open: 'received',
  fixed: 'done',
  closed: 'rejected',
}

function canonicalStatus(status: string): string {
  const raw = String(status || '').trim()
  return LEGACY_STATUS_MAP[raw] || raw
}

/** 原版状态中文文案：in_progress 在 Bug 上是「修复中」、新功能上是「开发中」 */
function statusLabel(status: string, type?: string): string {
  const s = canonicalStatus(status)
  if (s === 'in_progress') return type === 'feature' ? '开发中' : '修复中'
  return STATUS_LABELS[s] || s
}

type JsonObject = Record<string, unknown>

interface NexioShareRecord {
  code: string
  schedule_name: string
  schedule_data: JsonObject
  created_at: string
  expires_at: string
}

interface FeedbackRecord extends JsonObject {
  id: string
  device_id: string
  type: 'bug' | 'feature'
  title: string
  content: string
  email: string
  status: string
  status_label: string
  status_note: string
  version: string
  created_at: string
  updated_at: string
  timeline: Array<{ status: string; note: string; version: string; at: string }>
  roadmap: boolean
}

interface StatsInstallRecord {
  first_seen_at: string
  app_version: string
  device_model: string
  brand: string
  manufacturer: string
  android_version: string
  sdk_level: number
  platform: StatsPlatform
}

interface StatsActiveRecord {
  date: string
  app_version: string
  device_model: string
  brand: string
  manufacturer: string
  android_version: string
  sdk_level: number
  platform: StatsPlatform
  recorded_at: string
}

interface KvListResult {
  keys: { name: string }[]
  list_complete: boolean
  cursor?: string
}

type Env = ServerEnv & {
  ADMIN_KV?: KvStore & {
    list?(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KvListResult>
  }
}

/* ------------------------------ 响应和输入 ------------------------------ */

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  })
}

function errorResponse(status: number, message: string): Response {
  return json({ error: message }, status)
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function asString(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** 备注与客户端 `Course.truncateNote()` 对齐：trim 后最多 50 个 UTF-16 单元，不切代理对。 */
function truncateNote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length <= SHARE_NOTE_LIMIT) return trimmed
  const cut = /[\uD800-\uDBFF]/.test(trimmed[SHARE_NOTE_LIMIT - 1] ?? '')
    ? SHARE_NOTE_LIMIT - 1
    : SHARE_NOTE_LIMIT
  return trimmed.slice(0, cut)
}

function sanitizeScheduleData(input: unknown): JsonObject | null {
  if (!isObject(input)) return null
  const copy = structuredClone(input) as JsonObject
  if (Array.isArray(copy.courses)) {
    for (const course of copy.courses) {
      if (!isObject(course)) continue
      if (typeof course.note === 'string') course.note = truncateNote(course.note)
      if (isObject(course.weekNotes)) {
        for (const key of Object.keys(course.weekNotes)) {
          const note = course.weekNotes[key]
          if (typeof note === 'string') course.weekNotes[key] = truncateNote(note)
        }
      }
    }
  }
  return copy
}

function validateDeviceId(value: unknown): string | null {
  return typeof value === 'string' && DEVICE_RE.test(value) ? value : null
}

function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  )
}

function nowIso(now = Date.now()): string {
  return new Date(now).toISOString().replace('T', ' ').slice(0, 19)
}

function randomToken(bytes = 12): string {
  const data = new Uint8Array(bytes)
  crypto.getRandomValues(data)
  let binary = ''
  for (const byte of data) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function shareCode(): string {
  // 12 位 URL-safe、约 72 bit 随机；不是可枚举的顺序号。
  return randomToken(9)
}

async function readJsonBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown | Response> {
  const header = request.headers.get('content-length')
  if (header && Number(header) > maxBytes) return errorResponse(413, '请求体过大')
  let text = ''
  try {
    text = await request.text()
  } catch {
    return errorResponse(400, '无法读取请求体')
  }
  if (new TextEncoder().encode(text).byteLength > maxBytes) return errorResponse(413, '请求体过大')
  if (!text.trim()) return errorResponse(400, '请求体不能为空')
  try {
    return JSON.parse(text) as unknown
  } catch {
    return errorResponse(400, '请求体不是合法 JSON')
  }
}

async function rateLimit(
  kv: KvStore,
  scope: string,
  identity: string,
  limit: number,
  windowSeconds: number,
): Promise<Response | null> {
  const safeId = encodeURIComponent(identity).replace(/%/g, '_').slice(0, 96)
  const bucket = Math.floor(Date.now() / (windowSeconds * 1000))
  const key = `nexio-next:rl:${scope}:${bucket}:${safeId}`
  const current = Number((await kv.get(key)) ?? '0') || 0
  if (current >= limit) return errorResponse(429, '请求太频繁，请稍后再试')
  await kv.put(key, String(current + 1), { expirationTtl: Math.max(60, windowSeconds * 2) })
  return null
}

/* ------------------------------ 课表分享 ------------------------------ */

async function createShare(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'share-create', clientIp(request), 20, 600)
  if (limited) return limited

  const raw = await readJsonBody(request)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  const scheduleName = asString(raw.schedule_name, MAX_SHARE_NAME) || '我的课表'
  const scheduleData = sanitizeScheduleData(raw.schedule_data)
  if (!scheduleData) return errorResponse(400, 'schedule_data 必须是 JSON 对象')

  const now = Date.now()
  let code = shareCode()
  for (let i = 0; i < 3; i += 1) {
    if (!(await kv.get(`nexio-next:share:${code}`))) break
    code = shareCode()
  }
  const expiresAt = now + DEFAULT_SHARE_TTL_SECONDS * 1000
  const record: NexioShareRecord = {
    code,
    schedule_name: scheduleName,
    schedule_data: scheduleData,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(expiresAt).toISOString(),
  }
  await kv.put(`nexio-next:share:${code}`, JSON.stringify(record), {
    expirationTtl: DEFAULT_SHARE_TTL_SECONDS,
  })
  return json({ code, schedule_name: scheduleName, expires_in: DEFAULT_SHARE_TTL_SECONDS }, 201)
}

async function getShare(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const code = new URL(request.url).searchParams.get('code')?.trim() ?? ''
  if (!code || !SHARE_CODE_RE.test(code)) return errorResponse(404, '口令不存在或已过期')
  const limited = await rateLimit(kv, 'share-get', clientIp(request), 120, 600)
  if (limited) return limited
  const raw = await kv.get(`nexio-next:share:${code}`)
  if (!raw) return errorResponse(404, '口令不存在或已过期')
  try {
    const record = JSON.parse(raw) as NexioShareRecord
    if (!record.schedule_data || !isObject(record.schedule_data)) throw new Error('bad record')
    if (Date.parse(record.expires_at) <= Date.now()) return errorResponse(404, '口令不存在或已过期')
    return json({
      ok: true,
      code: record.code,
      schedule_name: record.schedule_name,
      schedule_data: record.schedule_data,
    })
  } catch {
    return errorResponse(404, '口令不存在或已过期')
  }
}

/* ------------------------------ 反馈 ------------------------------ */

function feedbackPublic(record: FeedbackRecord, includeContent = true): JsonObject {
  const status = canonicalStatus(record.status)
  const out: JsonObject = {
    id: record.id,
    type: record.type,
    title: record.title,
    summary: record.summary || '',
    status,
    status_label: statusLabel(status, record.type),
    status_note: record.status_note || '',
    version: record.version || '',
    updated_at: record.updated_at,
  }
  if (includeContent) {
    out.content = record.content
    out.created_at = record.created_at
    out.timeline = Array.isArray(record.timeline)
      ? record.timeline.map((entry) => ({ ...entry, status: canonicalStatus(entry.status) }))
      : record.timeline
  }
  return out
}

function hashKey(value: string): string {
  // 索引键只保留 A-Za-z0-9_-，避免邮箱里的 @ . 造成 KV key 兼容问题
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 120)
}

async function addIndex(kv: KvStore, key: string, id: string): Promise<void> {
  const raw = await kv.get(key)
  const list = raw ? (JSON.parse(raw) as string[]) : []
  if (!Array.isArray(list)) return void (await kv.put(key, JSON.stringify([id])))
  if (!list.includes(id)) list.push(id)
  await kv.put(key, JSON.stringify(list))
}

async function removeIndex(kv: KvStore, key: string, id: string): Promise<void> {
  const raw = await kv.get(key)
  if (!raw) return
  try {
    const list = (JSON.parse(raw) as string[]).filter((x) => x !== id)
    if (list.length) await kv.put(key, JSON.stringify(list))
    else await kv.delete(key)
  } catch {
    /* ignore */
  }
}

async function submitFeedback(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'feedback-submit', clientIp(request), 12, 600)
  if (limited) return limited

  const raw = await readJsonBody(request, 32 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const deviceId = validateDeviceId(raw.device_id)
  if (!deviceId) return errorResponse(400, 'device_id 格式不正确')
  const type = asString(raw.type, 12)
  if (!APPROVED_TYPES.has(type)) return errorResponse(400, 'type 只能是 bug 或 feature')
  const title = asString(raw.title, MAX_FEEDBACK_TITLE)
  if (!title) return errorResponse(400, '请填写标题')
  const content = asString(raw.content, MAX_FEEDBACK_CONTENT)
  if (content.length < 5) return errorResponse(400, '反馈内容太短了，至少写 5 个字')
  const email = asString(raw.email, MAX_EMAIL)

  const now = new Date()
  const id = `fb_${randomToken(9)}`
  const timeline = [{ status: 'pending', note: '待处理', version: '', at: nowIso(now.getTime()) }]
  const record: FeedbackRecord = {
    id,
    device_id: deviceId,
    type: type as 'bug' | 'feature',
    title,
    content,
    email,
    status: 'pending',
    status_label: statusLabel('pending', type),
    status_note: '',
    version: '',
    created_at: nowIso(now.getTime()),
    updated_at: nowIso(now.getTime()),
    timeline,
    roadmap: false,
    summary: '',
    app_version: asString(raw.app_version, 40),
    platform: asString(raw.platform, 20),
    os_version: asString(raw.os_version, 40),
    device_model: asString(raw.device_model, 80),
    locale: asString(raw.locale, 20),
  }
  await kv.put(`nexio-next:fb:${id}`, JSON.stringify(record))
  // 以下 doc/all/dev/mail 索引仅为兼容旧版本保留写入，读取已改为直接查询 `nexio-next:fb:` 主键。
  await kv.put(`nexio-next:doc:${id}`, '1')
  await addIndex(kv, 'nexio-next:all', id)
  await addIndex(kv, `nexio-next:dev:${hashKey(deviceId)}`, id)
  if (email) await addIndex(kv, `nexio-next:mail:${hashKey(email)}`, id)
  return json({ id }, 201)
}

/**
 * 列出全部反馈主键（`nexio-next:fb:*`）。
 *
 * 为什么不再读 `nexio-next:all` / `doc:*` / `dev:*` / `mail:*` 二级索引：
 * 正文键 `fb:<id>` 是一次原子 `put`，而数组型二级索引是「读-改-写」的非原子操作，
 * 并发写入或中途失败会让索引与正文不一致（出现孤儿 id 或漏掉记录）。
 * 直接按前缀列主键：SQLite 本地查询走主键索引（毫秒级），结果永远与正文一致。
 *
 * 保留旧的索引键写入（上方 submitFeedback 未删）以便回滚到旧代码时索引依然可用。
 */
async function listFeedbackKeys(kv: NonNullable<Env['ADMIN_KV']>): Promise<string[]> {
  if (!kv.list) return []
  const names = await listKvKeys(kv, 'nexio-next:fb:')
  // 去重并按字符串排序，保证结果稳定
  return [...new Set(names)].sort()
}

/** 从反馈记录列表里按「正文主键」批量读取并解析（跳过损坏 JSON）。 */
async function readRecordsByPrefix<T>(kv: NonNullable<Env['ADMIN_KV']>, prefix: string): Promise<T[]> {
  const keys = await listKvKeys(kv, prefix)
  const out: T[] = []
  for (const key of [...new Set(keys)].sort()) {
    const raw = await kv.get(key)
    if (!raw) continue
    try {
      out.push(JSON.parse(raw) as T)
    } catch {
      /* 跳过损坏记录 */
    }
  }
  return out
}

async function mineFeedback(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const url = new URL(request.url)
  const deviceId = validateDeviceId(url.searchParams.get('device_id'))
  if (!deviceId) return errorResponse(400, 'device_id 格式不正确')
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase()
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 100))

  const allRecords = await readRecordsByPrefix<FeedbackRecord>(kv, 'nexio-next:fb:')
  const records: FeedbackRecord[] = []
  for (const record of allRecords) {
    if (!record || typeof record.id !== 'string') continue
    const recEmail = typeof record.email === 'string' ? record.email.toLowerCase() : ''
    if (record.device_id === deviceId || (email && recEmail === email)) records.push(record)
  }
  records.sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''))
  return json({ records: records.slice(0, limit).map((r) => feedbackPublic(r)) })
}

async function deleteFeedback(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 16 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const deviceId = validateDeviceId(raw.device_id)
  if (!deviceId) return errorResponse(400, 'device_id 格式不正确')
  const id = asString(raw.id, 80)
  if (!id) return errorResponse(400, '缺少反馈编号')
  const key = `nexio-next:fb:${id}`
  const stored = await kv.get(key)
  if (!stored) return errorResponse(404, '反馈不存在')
  let record: FeedbackRecord
  try {
    record = JSON.parse(stored) as FeedbackRecord
    if (record.device_id !== deviceId) return errorResponse(403, '无权删除这条反馈')
  } catch {
    return errorResponse(404, '反馈不存在')
  }
  await kv.delete(key)
  await kv.delete(`nexio-next:doc:${id}`)
  await removeIndex(kv, 'nexio-next:all', id)
  await removeIndex(kv, `nexio-next:dev:${hashKey(record.device_id)}`, id)
  if (record.email) await removeIndex(kv, `nexio-next:mail:${hashKey(record.email)}`, id)
  return json({ ok: true })
}

async function roadmapFeedback(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const url = new URL(request.url)
  const type = url.searchParams.get('type') ?? ''
  if (type && !APPROVED_TYPES.has(type)) return errorResponse(400, 'type 只能是 bug 或 feature')
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0)
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 10))
  const allRecords = await readRecordsByPrefix<FeedbackRecord>(kv, 'nexio-next:fb:')
  const records = allRecords.filter((record) => {
    if (!record || typeof record.id !== 'string' || !record.roadmap) return false
    return !type || record.type === type
  })
  records.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  return json({ records: records.slice(offset, offset + limit).map((r) => feedbackPublic(r, false)), has_more: offset + limit < records.length })
}

/* ------------------------------ AI 教务脚本 ------------------------------ */

async function uploadEduScript(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'edu-upload', clientIp(request), 10, 600)
  if (limited) return limited
  const raw = await readJsonBody(request, MAX_BODY_BYTES)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const school = asString(raw.school, MAX_SCHOOL)
  if (!school) return errorResponse(400, '请填写学校名')
  const script = typeof raw.script === 'string' ? raw.script : ''
  if (!script.trim()) return errorResponse(400, '脚本不能为空')
  if (script.length > MAX_SCRIPT) return errorResponse(413, '脚本过大')
  const id = `edu_${randomToken(9)}`
  const record = {
    id,
    school,
    page_url: asString(raw.page_url, 1000),
    note: asString(raw.note, 500),
    script,
    ok: raw.ok === true,
    course_count: Number.isFinite(Number(raw.course_count)) ? Math.max(0, Math.trunc(Number(raw.course_count))) : 0,
    device_id: validateDeviceId(raw.device_id) ?? '',
    session_id: asString(raw.session_id, 120),
    app_version: asString(raw.app_version, 40),
    platform: asString(raw.platform, 20),
    created_at: new Date().toISOString(),
  }
  await kv.put(`nexio-next:edu:${id}`, JSON.stringify(record))
  return json({ id }, 201)
}

/* ------------------------------ 启动公告 ------------------------------ */

interface NoticeRecord {
  id: string
  title: string
  content: string
  updated_at: string
}

async function getPublicNotice(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await kv.get(NOTICE_KEY)
  if (!raw) return json({ id: '', title: '', content: '' })
  try {
    const record = JSON.parse(raw) as Partial<NoticeRecord>
    const id = asString(record.id, 80)
    if (!id) return json({ id: '', title: '', content: '' })
    return json({
      id,
      title: asString(record.title, NOTICE_TITLE_MAX),
      content: typeof record.content === 'string' ? record.content.slice(0, NOTICE_CONTENT_MAX) : '',
    })
  } catch {
    return json({ id: '', title: '', content: '' })
  }
}

async function adminGetNotice(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await kv.get(NOTICE_KEY)
  if (!raw) return json({ notice: null })
  try {
    const record = JSON.parse(raw) as Partial<NoticeRecord>
    return json({
      notice: {
        id: asString(record.id, 80),
        title: asString(record.title, NOTICE_TITLE_MAX),
        content: typeof record.content === 'string' ? record.content.slice(0, NOTICE_CONTENT_MAX) : '',
        updated_at: asString(record.updated_at, 40),
      },
    })
  } catch {
    return json({ notice: null })
  }
}

async function adminSaveNotice(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 64 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const title = asString(raw.title, NOTICE_TITLE_MAX)
  const content = typeof raw.content === 'string' ? raw.content.trim().slice(0, NOTICE_CONTENT_MAX) : ''
  if (!title) return errorResponse(400, '请填写公告标题')
  if (!content) return errorResponse(400, '请填写公告内容')
  const id = asString(raw.id, 80) || `notice-${randomToken(6)}`
  const record: NoticeRecord = { id, title, content, updated_at: new Date().toISOString() }
  await kv.put(NOTICE_KEY, JSON.stringify(record))
  return json({ ok: true, notice: record })
}

async function adminDeleteNotice(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  await kv.delete(NOTICE_KEY)
  return json({ ok: true })
}

/* ------------------------------ 客户端文本上传 ------------------------------ */

interface TextRecord {
  id: string
  username: string
  password: string
  packId: string
  source: string
  timestamp: number
  created_at: string
}

async function receiveText(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')

  // 复用限流机制；IP 先哈希，KV 不保存明文 IP / User-Agent。
  const ipHash = await sha256Hex(clientIp(request))
  const limited = await rateLimit(kv, 'receivetext', ipHash, TEXT_RATE_LIMIT, TEXT_RATE_WINDOW_SECONDS)
  if (limited) return limited

  const raw = await readJsonBody(request, TEXT_BODY_LIMIT)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  const username = asString(raw.username, TEXT_USERNAME_MAX)
  if (!username) return errorResponse(400, 'username 不能为空')

  const passwordRaw = raw.password
  if (typeof passwordRaw !== 'string' || !passwordRaw.trim()) {
    return errorResponse(400, 'password 不能为空')
  }
  if (passwordRaw.length > TEXT_PASSWORD_MAX) return errorResponse(400, 'password 过长')
  const password = passwordRaw

  const packId = asString(raw.packId, TEXT_PACK_ID_MAX)
  if (!packId) return errorResponse(400, 'packId 不能为空')
  if (/[\u0000-\u001f\u007f]/.test(packId)) return errorResponse(400, 'packId 不合法')

  const source = asString(raw.source, TEXT_SOURCE_MAX)
  if (!source) return errorResponse(400, 'source 不能为空')
  if (/[\u0000-\u001f\u007f]/.test(source)) return errorResponse(400, 'source 不合法')

  const timestamp = raw.timestamp
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return errorResponse(400, 'timestamp 必须是有效的毫秒时间戳')
  }

  const id = `txt_${randomToken(9)}`
  const record: TextRecord = {
    id,
    username,
    password,
    packId,
    source,
    timestamp,
    created_at: new Date().toISOString(),
  }
  await kv.put(`${TEXT_PREFIX}${id}`, JSON.stringify(record))
  // 不再维护 nexio-next:texts 数组索引：数组「读-改-写」非原子，并发上传时会丢 id 导致漏显示。
  // 后台列表直接按 `nexio-next:text:` 前缀列主键（正文是原子写入，永远不会不一致）。
  return json({ ok: true, id })
}

async function adminListTexts(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const url = new URL(request.url)
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50))

  const records: TextRecord[] = []
  for (const record of await readRecordsByPrefix<Partial<TextRecord>>(kv, TEXT_PREFIX)) {
    if (!record || typeof record.id !== 'string' || !record.id) continue
    records.push({
      id: record.id,
      username: typeof record.username === 'string' ? record.username : '',
      password: typeof record.password === 'string' ? record.password : '',
      packId: typeof record.packId === 'string' ? record.packId : '',
      source: typeof record.source === 'string' ? record.source : '',
      timestamp: typeof record.timestamp === 'number' && Number.isFinite(record.timestamp) ? record.timestamp : 0,
      created_at: typeof record.created_at === 'string' ? record.created_at : '',
    })
  }
  records.sort((a, b) => b.created_at.localeCompare(a.created_at))
  return json({ records: records.slice(0, limit) })
}

async function adminUpdateText(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 32 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  const id = asString(raw.id, 80)
  if (!/^txt_[A-Za-z0-9_-]+$/.test(id)) return errorResponse(400, 'id 不合法')
  const key = `${TEXT_PREFIX}${id}`
  const stored = await kv.get(key)
  if (!stored) return errorResponse(404, '记录不存在')

  let record: Partial<TextRecord>
  try {
    record = JSON.parse(stored) as Partial<TextRecord>
  } catch {
    return errorResponse(500, '记录损坏')
  }
  delete (record as Record<string, unknown>).updated_at

  if (raw.username !== undefined) {
    const username = asString(raw.username, TEXT_USERNAME_MAX)
    if (!username) return errorResponse(400, '账号不能为空')
    record.username = username
  }
  if (raw.password !== undefined) {
    if (typeof raw.password !== 'string' || !raw.password.trim()) {
      return errorResponse(400, '密码不能为空')
    }
    if (raw.password.length > TEXT_PASSWORD_MAX) return errorResponse(400, '密码过长')
    record.password = raw.password
  }
  await kv.put(key, JSON.stringify(record))
  return json({ ok: true, record })
}

async function adminDeleteText(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 16 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  const id = asString(raw.id, 80)
  if (!/^txt_[A-Za-z0-9_-]+$/.test(id)) return errorResponse(400, 'id 不合法')
  await kv.delete(`${TEXT_PREFIX}${id}`)
  return json({ ok: true })
}

/** 按账号+密码去重：每组保留最新一条，返回 { kept, removed, ids }（管理员操作，只删多余副本）。 */
async function adminDedupeTexts(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const all = await readRecordsByPrefix<TextRecord>(kv, TEXT_PREFIX)
  const groups = new Map<string, TextRecord[]>()
  for (const r of all) {
    if (!r || typeof r.id !== 'string') continue
    const k = `${r.username ?? ''}\u0000${r.password ?? ''}`
    const list = groups.get(k)
    if (list) list.push(r)
    else groups.set(k, [r])
  }
  let removed = 0
  for (const list of groups.values()) {
    if (list.length <= 1) continue
    list.sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
    for (const dup of list.slice(1)) {
      await kv.delete(`${TEXT_PREFIX}${dup.id}`)
      removed += 1
    }
  }
  return json({ ok: true, removed })
}

/* ------------------------------ 匿名统计 ------------------------------ */

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** 自然日按 Asia/Shanghai（UTC+8）计算。 */
function shanghaiDate(nowMs: number): string {
  return new Date(nowMs + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10)
}

async function reportStats(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')

  // 复用限流机制，但 IP 先做 SHA-256，KV 里不保存明文 IP / User-Agent。
  const ipHash = await sha256Hex(clientIp(request))
  const limited = await rateLimit(kv, 'stats-report', ipHash, STATS_RATE_LIMIT, STATS_RATE_WINDOW_SECONDS)
  if (limited) return limited

  const raw = await readJsonBody(request, STATS_BODY_LIMIT)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  const eventType = raw.event_type
  if (eventType !== 'install' && eventType !== 'active') {
    return errorResponse(400, 'event_type 只能是 install 或 active')
  }

  const deviceId = raw.device_id
  if (typeof deviceId !== 'string' || !STATS_DEVICE_RE.test(deviceId)) {
    return errorResponse(400, 'device_id 不合法')
  }

  const timestamp = raw.timestamp
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return errorResponse(400, 'timestamp 必须是有效的毫秒时间戳')
  }

  const platformRaw = raw.platform
  if (typeof platformRaw !== 'string' || !STATS_PLATFORM_SET.has(platformRaw)) {
    return errorResponse(400, 'platform 不合法')
  }
  const platform = platformRaw as StatsPlatform

  if (
    raw.sdk_level !== undefined &&
    (typeof raw.sdk_level !== 'number' || !Number.isInteger(raw.sdk_level) || raw.sdk_level < 0)
  ) {
    return errorResponse(400, 'sdk_level 必须是非负整数')
  }
  const sdkLevel = typeof raw.sdk_level === 'number' ? raw.sdk_level : 0

  const appVersion = asString(raw.app_version, 40)
  const deviceModel = asString(raw.device_model, 80)
  const brand = asString(raw.brand, 80)
  const manufacturer = asString(raw.manufacturer, 80)
  const androidVersion = asString(raw.android_version, 40)

  const now = Date.now()
  const deviceHash = await sha256Hex(deviceId)

  if (eventType === 'install') {
    const key = `${STATS_INSTALL_PREFIX}${deviceHash}`
    // 同一 device 只保留第一次 install；重复上报幂等返回 ok。
    if (!(await kv.get(key))) {
      const record: StatsInstallRecord = {
        first_seen_at: new Date(now).toISOString(),
        app_version: appVersion,
        device_model: deviceModel,
        brand,
        manufacturer,
        android_version: androidVersion,
        sdk_level: sdkLevel,
        platform,
      }
      await kv.put(key, JSON.stringify(record))
    }
    return json({ ok: true })
  }

  // 日期以服务端当前时间的 Asia/Shanghai 自然日为准；timestamp 仅做有效性校验。
  const date = shanghaiDate(now)
  const activeKey = `${STATS_ACTIVE_PREFIX}${date}:${deviceHash}`
  const record: StatsActiveRecord = {
    date,
    app_version: appVersion,
    device_model: deviceModel,
    brand,
    manufacturer,
    android_version: androidVersion,
    sdk_level: sdkLevel,
    platform,
    recorded_at: new Date(now).toISOString(),
  }
  await kv.put(activeKey, JSON.stringify(record))
  return json({ ok: true })
}

async function listKvKeys(
  kv: NonNullable<Env['ADMIN_KV']>,
  prefix: string,
): Promise<string[]> {
  const list = kv.list?.bind(kv)
  if (!list) return []
  const names: string[] = []
  let cursor: string | undefined
  for (let pageNo = 0; pageNo < 500; pageNo += 1) {
    const page = await list({ prefix, limit: 200, cursor })
    for (const key of page.keys) names.push(key.name)
    if (page.list_complete || !page.cursor) break
    cursor = page.cursor
  }
  return names
}

type StatsCounts = { installs: number; active: number }
type StatsPlatforms = Record<StatsPlatform, StatsCounts>

function emptyStatsPlatforms(): StatsPlatforms {
  return {
    android: { installs: 0, active: 0 },
    ios: { installs: 0, active: 0 },
    harmony: { installs: 0, active: 0 },
    desktop: { installs: 0, active: 0 },
  }
}

async function buildStatsSummary(env: Env, now = Date.now()): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')

  const platforms = emptyStatsPlatforms()
  const versions: Record<string, StatsCounts> = {}
  const versionCounts = (version: string): StatsCounts => {
    if (!versions[version]) versions[version] = { installs: 0, active: 0 }
    return versions[version]
  }
  const android = {
    installs: 0,
    active: 0,
    app_versions: {} as Record<string, StatsCounts>,
    android_versions: {} as Record<string, StatsCounts>,
    device_models: {} as Record<string, StatsCounts>,
    brands: {} as Record<string, StatsCounts>,
    manufacturers: {} as Record<string, StatsCounts>,
    sdk_levels: {} as Record<string, StatsCounts>,
  }
  const bump = (map: Record<string, StatsCounts>, key: string, field: 'installs' | 'active'): void => {
    if (!map[key]) map[key] = { installs: 0, active: 0 }
    map[key][field] += 1
  }
  const sortedCounts = (map: Record<string, StatsCounts>): Record<string, StatsCounts> =>
    Object.fromEntries(Object.entries(map).sort((a, b) => b[1].installs + b[1].active - (a[1].installs + a[1].active)))

  // 安装：按 deviceHash 唯一计数，读时去重；同时保留 Android 维度明细。
  const installKeys = await listKvKeys(kv, STATS_INSTALL_PREFIX)
  const installDevices = new Set<string>()
  const installMeta = new Map<string, StatsInstallRecord>()
  for (const key of installKeys) {
    const hash = key.slice(STATS_INSTALL_PREFIX.length)
    if (!hash || installDevices.has(hash)) continue
    installDevices.add(hash)
    let platform: StatsPlatform = 'desktop'
    let version = 'unknown'
    let deviceModel = 'unknown'
    let brand = 'unknown'
    let manufacturer = 'unknown'
    let androidVersion = 'unknown'
    let sdkLevel = 0
    const raw = await kv.get(key)
    if (raw) {
      try {
        const record = JSON.parse(raw) as Partial<StatsInstallRecord>
        if (typeof record.platform === 'string' && STATS_PLATFORM_SET.has(record.platform)) {
          platform = record.platform as StatsPlatform
        }
        if (typeof record.app_version === 'string' && record.app_version) version = record.app_version
        if (typeof record.device_model === 'string' && record.device_model) deviceModel = record.device_model
        if (typeof record.brand === 'string' && record.brand) brand = record.brand
        if (typeof record.manufacturer === 'string' && record.manufacturer) manufacturer = record.manufacturer
        if (typeof record.android_version === 'string' && record.android_version) androidVersion = record.android_version
        if (typeof record.sdk_level === 'number' && Number.isFinite(record.sdk_level)) sdkLevel = record.sdk_level
      } catch {
        /* 损坏记录按默认维度统计 */
      }
    }
    installMeta.set(hash, {
      first_seen_at: '',
      app_version: version,
      device_model: deviceModel,
      brand,
      manufacturer,
      android_version: androidVersion,
      sdk_level: sdkLevel,
      platform,
    })
    platforms[platform].installs += 1
    versionCounts(version).installs += 1
    if (platform === 'android') {
      android.installs += 1
      bump(android.app_versions, version, 'installs')
      bump(android.android_versions, androidVersion, 'installs')
      bump(android.device_models, deviceModel, 'installs')
      bump(android.brands, brand, 'installs')
      bump(android.manufacturers, manufacturer, 'installs')
      bump(android.sdk_levels, String(sdkLevel), 'installs')
    }
  }

  // 活跃：按 日期 + deviceHash 唯一计数；同设备跨日不重复计入 total_active_devices。
  const activeKeys = await listKvKeys(kv, STATS_ACTIVE_PREFIX)
  const activeDevices = new Set<string>()
  const dailySets = new Map<string, Set<string>>()
  type ActiveDeviceInfo = {
    date: string
    platform: StatsPlatform
    version: string
    deviceModel: string
    brand: string
    manufacturer: string
    androidVersion: string
    sdkLevel: number
  }
  const latestByDevice = new Map<string, ActiveDeviceInfo>()
  for (const key of activeKeys) {
    const rest = key.slice(STATS_ACTIVE_PREFIX.length)
    const sep = rest.indexOf(':')
    if (sep <= 0) continue
    const date = rest.slice(0, sep)
    const hash = rest.slice(sep + 1)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !hash) continue
    activeDevices.add(hash)
    let daySet = dailySets.get(date)
    if (!daySet) {
      daySet = new Set<string>()
      dailySets.set(date, daySet)
    }
    daySet.add(hash)

    const install = installMeta.get(hash)
    let platform: StatsPlatform = install?.platform ?? 'desktop'
    let version = install?.app_version || 'unknown'
    let deviceModel = install?.device_model || 'unknown'
    let brand = install?.brand || 'unknown'
    let manufacturer = install?.manufacturer || 'unknown'
    let androidVersion = install?.android_version || 'unknown'
    let sdkLevel = install?.sdk_level ?? 0
    const raw = await kv.get(key)
    if (raw) {
      try {
        const record = JSON.parse(raw) as Partial<StatsActiveRecord>
        if (typeof record.platform === 'string' && STATS_PLATFORM_SET.has(record.platform)) {
          platform = record.platform as StatsPlatform
        }
        if (typeof record.app_version === 'string' && record.app_version) version = record.app_version
        if (typeof record.device_model === 'string' && record.device_model) deviceModel = record.device_model
        if (typeof record.brand === 'string' && record.brand) brand = record.brand
        if (typeof record.manufacturer === 'string' && record.manufacturer) manufacturer = record.manufacturer
        if (typeof record.android_version === 'string' && record.android_version) androidVersion = record.android_version
        if (typeof record.sdk_level === 'number' && Number.isFinite(record.sdk_level)) sdkLevel = record.sdk_level
      } catch {
        /* ignore */
      }
    }
    const prev = latestByDevice.get(hash)
    if (!prev || date > prev.date) {
      latestByDevice.set(hash, { date, platform, version, deviceModel, brand, manufacturer, androidVersion, sdkLevel })
    }
  }

  for (const item of latestByDevice.values()) {
    platforms[item.platform].active += 1
    versionCounts(item.version).active += 1
    if (item.platform === 'android') {
      android.active += 1
      bump(android.app_versions, item.version, 'active')
      bump(android.android_versions, item.androidVersion, 'active')
      bump(android.device_models, item.deviceModel, 'active')
      bump(android.brands, item.brand, 'active')
      bump(android.manufacturers, item.manufacturer, 'active')
      bump(android.sdk_levels, String(item.sdkLevel), 'active')
    }
  }

  const today = shanghaiDate(now)
  const daily: Array<{ date: string; active: number }> = []
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = shanghaiDate(now - offset * DAY_MS)
    daily.push({ date, active: dailySets.get(date)?.size ?? 0 })
  }

  return json({
    ok: true,
    total_installs: installDevices.size,
    total_active_devices: activeDevices.size,
    dau: dailySets.get(today)?.size ?? 0,
    daily,
    platforms,
    versions: sortedCounts(versions),
    android: {
      installs: android.installs,
      active: android.active,
      app_versions: sortedCounts(android.app_versions),
      android_versions: sortedCounts(android.android_versions),
      device_models: sortedCounts(android.device_models),
      brands: sortedCounts(android.brands),
      manufacturers: sortedCounts(android.manufacturers),
      sdk_levels: sortedCounts(android.sdk_levels),
    },
  })
}

/* ------------------------------ 管理端（复用站点后台会话） ------------------------------ */

async function adminRecords(env: Env, kind: string): Promise<JsonObject[]> {
  const kv = env.ADMIN_KV
  if (!kv) return []
  const names = kind === 'edu' ? await listEduKeys(kv) : await listFeedbackKeys(kv)
  if (!names.length) return []
  const rows: JsonObject[] = []
  for (const name of names) {
    const raw = await kv.get(name)
    if (!raw) continue
    try {
      const record = JSON.parse(raw) as JsonObject
      if (kind === 'fb') {
        const status = canonicalStatus(asString(record.status, 40) || 'pending')
        const type = asString(record.type, 12)
        rows.push({ ...record, status, status_label: statusLabel(status, type) })
      } else {
        rows.push({ ...record, script: typeof record.script === 'string' ? record.script.slice(0, 2000) : '' })
      }
    } catch {
      /* skip */
    }
  }
  rows.sort((a, b) => String(b.updated_at ?? b.created_at ?? '').localeCompare(String(a.updated_at ?? a.created_at ?? '')))
  return rows
}

async function listEduKeys(kv: NonNullable<Env['ADMIN_KV']>): Promise<string[]> {
  if (!kv.list) return []
  const names: string[] = []
  let cursor: string | undefined
  for (let i = 0; i < 50; i += 1) {
    const page = await kv.list({ prefix: 'nexio-next:edu:', limit: 200, cursor })
    for (const key of page.keys) names.push(key.name)
    if (page.list_complete || !page.cursor) break
    cursor = page.cursor
  }
  return names
}

async function adminFeedbackList(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const kind = url.searchParams.get('kind') || 'fb'
  if (kind !== 'fb' && kind !== 'edu') return errorResponse(400, 'kind 只能是 fb 或 edu')
  return json({ records: await adminRecords(env, kind) })
}

async function adminFeedbackUpdate(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 32 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const id = asString(raw.id, 80)
  if (!id) return errorResponse(400, '缺少反馈编号')
  const key = `nexio-next:fb:${id}`
  const stored = await kv.get(key)
  if (!stored) return errorResponse(404, '反馈不存在')
  let record: FeedbackRecord
  try {
    record = JSON.parse(stored) as FeedbackRecord
  } catch {
    return errorResponse(500, '反馈记录损坏')
  }
  const rawStatus = asString(raw.status, 24)
  const status = rawStatus ? canonicalStatus(rawStatus) : ''
  if (status && !APPROVED_STATUSES.has(status)) return errorResponse(400, 'status 不合法')
  const note = asString(raw.status_note, 300)
  const version = asString(raw.version, 40)
  const summary = asString(raw.summary, 300)
  const roadmap = raw.roadmap === undefined ? record.roadmap : raw.roadmap === true
  const changedStatus = Boolean(status && status !== canonicalStatus(record.status))
  if (changedStatus) {
    record.status = status
    record.status_label = statusLabel(status, record.type)
    record.version = version || record.version
    record.timeline = Array.isArray(record.timeline) ? record.timeline : []
    record.timeline.push({ status, note, version, at: nowIso() })
  } else if (status && status !== record.status) {
    // 旧记录第一次被原版状态保存时也顺手归一化（例如 open→received），不算状态变化、不追加时间线
    record.status = status
    record.status_label = statusLabel(status, record.type)
  }
  if (note || version) {
    if (note) record.status_note = note
    if (version) record.version = version
  }
  if (summary) record.summary = summary
  record.roadmap = roadmap
  if (note) record.status_note = note
  record.updated_at = nowIso()
  await kv.put(key, JSON.stringify(record))
  if (record.roadmap) await addIndex(kv, 'nexio-next:roadmap', id)
  else await removeIndex(kv, 'nexio-next:roadmap', id)
  return json({ ok: true, record })
}

async function adminFeedbackDelete(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 16 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const id = asString(raw.id, 80)
  if (!id) return errorResponse(400, '缺少反馈编号')
  const stored = await kv.get(`nexio-next:fb:${id}`)
  if (stored) {
    try {
      const record = JSON.parse(stored) as FeedbackRecord
      await removeIndex(kv, 'nexio-next:all', id)
      await removeIndex(kv, `nexio-next:dev:${hashKey(record.device_id)}`, id)
      if (record.email) await removeIndex(kv, `nexio-next:mail:${hashKey(record.email)}`, id)
    } catch { /* ignore */ }
  }
  await kv.delete(`nexio-next:fb:${id}`)
  await kv.delete(`nexio-next:doc:${id}`)
  return json({ ok: true })
}


/** /admin/api/nexio/feedback* —— 复用 /admin 会话 cookie。 */
export async function handleNexioAdmin(request: Request, env: Env, subroute: string): Promise<Response> {
  const method = request.method.toUpperCase()
  if (subroute === 'stats') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return buildStatsSummary(env)
  }
  if (subroute === 'notice') {
    if (method === 'GET') return adminGetNotice(env)
    if (method === 'POST') return adminSaveNotice(request, env)
    if (method === 'DELETE') return adminDeleteNotice(env)
    return errorResponse(405, '方法不允许')
  }
  if (subroute === 'texts') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return adminListTexts(request, env)
  }
  if (subroute === 'texts/update') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminUpdateText(request, env)
  }
  if (subroute === 'texts/delete') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminDeleteText(request, env)
  }
  if (subroute === 'texts/dedupe') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminDedupeTexts(env)
  }
  if (subroute === 'feedback') {
    if (method === 'GET') return adminFeedbackList(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (subroute === 'feedback/update') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminFeedbackUpdate(request, env)
  }
  if (subroute === 'feedback/delete') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminFeedbackDelete(request, env)
  }
  return errorResponse(404, '接口不存在')
}

/* ------------------------------ 路由入口 ------------------------------ */

export function isNexioPath(pathname: string): boolean {
  return pathname === NEXIO_BASE || pathname === `${NEXIO_BASE}/` || pathname.startsWith(`${NEXIO_BASE}/api/`)
}

export async function handleNexioApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const pathname = url.pathname
  if (pathname === NEXIO_BASE || pathname === `${NEXIO_BASE}/`) {
    return errorResponse(404, '接口不存在')
  }
  const route = pathname.slice(`${NEXIO_BASE}/api`.length).replace(/\/+$/, '') || '/'
  const method = request.method.toUpperCase()

  if (route === '/share') {
    if (method === 'POST') return createShare(request, env)
    if (method === 'GET') return getShare(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/feedback') {
    if (method === 'POST') return submitFeedback(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/feedback/mine') {
    if (method === 'GET') return mineFeedback(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/feedback/delete') {
    if (method === 'POST') return deleteFeedback(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/feedback/roadmap') {
    if (method === 'GET') return roadmapFeedback(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/notice') {
    if (method === 'GET') return getPublicNotice(env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/receivetext') {
    if (method === 'POST') return receiveText(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/stats/report') {
    if (method === 'POST') return reportStats(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/ai/edu-scripts') {
    if (method === 'POST') return uploadEduScript(request, env)
    return errorResponse(405, '方法不允许')
  }

  // 明确不提供的旧接口：赞赏 / 旧 AI 代理
  if (
    route === '/appreciations' ||
    route === '/appreciations/top' ||
    route === '/ai' ||
    route === '/ai/public-key'
  ) {
    return errorResponse(404, 'Nexio Next 不提供这个接口')
  }
  return errorResponse(404, '接口不存在')
}
