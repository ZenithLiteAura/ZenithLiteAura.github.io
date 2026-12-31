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
const FB_FILE_MAX_BYTES = 20 * 1024 * 1024
const FB_TOTAL_MAX_BYTES = 100 * 1024 * 1024
const FB_UPLOAD_BODY_LIMIT = 30 * 1024 * 1024
const FB_FILE_META_PREFIX = 'nexio-next:fbfile:'
const FB_UPLOAD_DONE_PREFIX = 'nexio-next:fbupldone:'
const FB_UPLOAD_DONE_TTL_SECONDS = 24 * 60 * 60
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
const NOTICE_ID_MAX = 80
const NOTICE_TITLE_MAX = 100
const NOTICE_CONTENT_MAX = 4000
const NOTICE_LEVELS = new Set(['info', 'warning', 'critical'])
const UPDATE_KEY = 'nexio-next:update'
const UPDATE_HISTORY_KEY = 'nexio-next:update-history'
const UPDATE_STABLE_KEY = 'nexio-next:update:stable'
const UPDATE_STABLE_HISTORY_KEY = 'nexio-next:update:history:stable'
const UPDATE_BETA_KEY = 'nexio-next:update:beta'
const UPDATE_HISTORY_BETA_KEY = 'nexio-next:update:history:beta'
const UPDATE_HISTORY_MAX = 10
const UPDATE_NOTES_MAX = 4000
const UPDATE_CHANNELS = ['vps', 'gitee', 'github', 'lanzou'] as const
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
  messages?: FeedbackMessage[]
  files?: FeedbackFileMeta[]
  pending_user_reply?: boolean
}

interface FeedbackFileMeta {
  id: string
  name: string
  size: number
  mime: string
  url: string
}

interface FeedbackFileRecord {
  id: string
  device_id: string
  filename: string
  safe_name: string
  mime: string
  size: number
  feedback_id: string
  created_at: string
}

interface FeedbackMessage {
  id: string
  role: 'user' | 'official'
  text: string
  files: FeedbackFileMeta[]
  created_at: string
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

function fbUploadRoot(): string {
  // 默认放在 systemd ReadWritePaths 已放行的 /var/lib/zenithliteaura 下（ProtectSystem=strict 不拦这里）
  return (typeof process !== 'undefined' && process.env?.FB_UPLOAD_DIR) || '/var/lib/zenithliteaura/fb-uploads'
}

/** 清洗文件名：只保留 basename、去控制字符和路径分隔符，限长，避免路径穿越。 */
function sanitizeFbFilename(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : ''
  const base = s.replace(/\\/g, '/').split('/').pop() || ''
  const cleaned = base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim().replace(/^\.+/, '_')
  return cleaned.slice(0, 120) || 'file'
}

function requestPublicOrigin(request: Request): string {
  const proto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim()
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim()
  if (host) return `${proto || new URL(request.url).protocol.replace(':', '')}://${host}`
  return new URL(request.url).origin
}

function fbFilePublicMeta(rec: FeedbackFileRecord, origin: string): FeedbackFileMeta {
  return {
    id: rec.id,
    name: rec.filename || rec.safe_name || 'file',
    size: rec.size,
    mime: rec.mime || 'application/octet-stream',
    url: `${origin}/Nexio-Next/api/feedback/file/${rec.id}`,
  }
}

/** 把消息里的文件对象重建为公网 URL（以当前请求 host 为准）。 */
function normalizeMessagesForOutput(record: FeedbackRecord, origin: string): FeedbackMessage[] {
  const synthIdBase = `legacy_${record.id}`
  const toOutFiles = (list: unknown): FeedbackFileMeta[] => {
    if (!Array.isArray(list)) return []
    const out: FeedbackFileMeta[] = []
    for (const f of list) {
      if (!isObject(f)) continue
      const id = asString(f.id, 80)
      if (!id) continue
      out.push({
        id,
        name: asString(f.name, 200) || 'file',
        size: Number(f.size) > 0 ? Number(f.size) : 0,
        mime: asString(f.mime, 100) || 'application/octet-stream',
        url: `${origin}/Nexio-Next/api/feedback/file/${id}`,
      })
    }
    return out
  }
  if (Array.isArray(record.messages) && record.messages.length > 0) {
    return record.messages
      .filter((m): m is FeedbackMessage => isObject(m) && typeof m.id === 'string')
      .map((m) => ({
        id: m.id,
        role: (m.role === 'official' ? 'official' : 'user') as 'official' | 'user',
        text: typeof m.text === 'string' ? m.text : '',
        files: toOutFiles(m.files),
        created_at: String(m.created_at || record.created_at || ''),
      }))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
  }
  // 老记录兼容：原始正文合成 user 消息，非空 status_note 合成 official 消息
  const out: FeedbackMessage[] = []
  const baseTime = record.created_at || nowIso()
  out.push({
    id: `${synthIdBase}_u`,
    role: 'user',
    text: record.content || '',
    files: toOutFiles(record.files),
    created_at: baseTime,
  })
  if (record.status_note && String(record.status_note).trim()) {
    out.push({
      id: `${synthIdBase}_o`,
      role: 'official',
      text: String(record.status_note),
      files: [],
      created_at: record.updated_at || baseTime,
    })
  }
  return out
}

/** 汇总一条反馈下所有消息引用的附件（按 id 去重）。 */
function collectFeedbackFiles(messages: FeedbackMessage[]): FeedbackFileMeta[] {
  const map = new Map<string, FeedbackFileMeta>()
  for (const m of messages) {
    for (const f of m.files || []) {
      if (f?.id && !map.has(f.id)) map.set(f.id, f)
    }
  }
  return [...map.values()]
}

function sumFileBytes(files: Array<{ size: number }>): number {
  return files.reduce((acc, f) => acc + (Number(f.size) || 0), 0)
}

/** 校验并绑定附件 id 列表：只能挂自己上传的、未被别的反馈占用的文件；累计大小不超过 100MB。 */
async function attachFilesForFeedback(
  kv: NonNullable<Env['ADMIN_KV']>,
  rawFiles: unknown,
  ownerDeviceId: string,
  feedbackId: string,
  existingFiles: FeedbackFileMeta[],
  origin: string,
): Promise<{ files: FeedbackFileMeta[] } | Response> {
  if (rawFiles === undefined || rawFiles === null) return { files: [] }
  if (!Array.isArray(rawFiles)) return errorResponse(400, 'files 必须是数组')
  if (rawFiles.length > 20) return errorResponse(400, '单次最多上传 20 个附件')
  const resolved: FeedbackFileMeta[] = []
  const resolvedIds = new Set<string>()
  for (const item of rawFiles) {
    const fid = typeof item === 'string' ? item : isObject(item) ? asString(item.id, 80) : ''
    if (!fid || !/^ff_[A-Za-z0-9_-]+$/.test(fid)) return errorResponse(400, '附件 id 格式不正确')
    const stored = await kv.get(`${FB_FILE_META_PREFIX}${fid}`)
    if (!stored) return errorResponse(404, '附件不存在或已被清理')
    let rec: FeedbackFileRecord
    try {
      rec = JSON.parse(stored) as FeedbackFileRecord
    } catch {
      return errorResponse(500, '附件元数据损坏')
    }
    // 后台用固定设备标识 "admin" 上传官方回复附件
    if (rec.device_id !== ownerDeviceId) {
      return errorResponse(403, '无权使用该附件')
    }
    if (rec.feedback_id && rec.feedback_id !== feedbackId) {
      return errorResponse(409, '该附件已属于其它反馈，不能重复挂载')
    }
    if (rec.size > FB_FILE_MAX_BYTES) {
      return errorResponse(413, '单个附件不能超过 20 MB')
    }
    // 若文件还在磁盘上，按实际文件大小为准
    if (!resolvedIds.has(rec.id)) {
      resolvedIds.add(rec.id)
      resolved.push(fbFilePublicMeta(rec, origin))
    }
  }
  const allCurrent = [...existingFiles]
  const currentIds = new Set(existingFiles.map((f) => f.id))
  for (const f of resolved) {
    if (!currentIds.has(f.id)) {
      currentIds.add(f.id)
      allCurrent.push(f)
    }
  }
  if (sumFileBytes(allCurrent) > FB_TOTAL_MAX_BYTES) {
    return errorResponse(413, '附件总大小不能超过 100 MB')
  }
  // 标记归属到该反馈
  for (const recItem of rawFiles) {
    const fid = typeof recItem === 'string' ? recItem : isObject(recItem) ? asString(recItem.id, 80) : ''
    if (!fid) continue
    const key = `${FB_FILE_META_PREFIX}${fid}`
    const stored = await kv.get(key)
    if (!stored) continue
    try {
      const rec = JSON.parse(stored) as FeedbackFileRecord
      if (rec.feedback_id !== feedbackId) {
        rec.feedback_id = feedbackId
        await kv.put(key, JSON.stringify(rec))
      }
    } catch { /* ignore */ }
  }
  return { files: resolved }
}

/** 删除反馈时清理名下附件：只删没有被其它反馈引用的文件。 */
async function cleanupFeedbackFiles(kv: NonNullable<Env['ADMIN_KV']>, feedbackId: string): Promise<void> {
  if (typeof process === 'undefined' || !process.versions?.node) return
  try {
    const fs = await import('node:fs/promises')
    // 找出所有反馈（含将删掉的这条之外的）正在引用的 file id 集合
    const allRaw = await readRecordsByPrefix<FeedbackRecord>(kv, 'nexio-next:fb:')
    const referencedElsewhere = new Set<string>()
    for (const rec of allRaw) {
      if (!rec || rec.id === feedbackId) continue
      for (const m of rec.messages || []) {
        for (const f of m.files || []) if (f?.id) referencedElsewhere.add(f.id)
      }
      for (const f of rec.files || []) if (f?.id) referencedElsewhere.add(f.id)
    }
    // 找出挂在该反馈名下或曾由该反馈拥有的文件记录
    const metaKeys = await listKvKeys(kv, FB_FILE_META_PREFIX)
    for (const key of metaKeys) {
      const raw = await kv.get(key)
      if (!raw) continue
      try {
        const meta = JSON.parse(raw) as FeedbackFileRecord
        if (meta.feedback_id !== feedbackId) continue
        await kv.delete(key)
        if (referencedElsewhere.has(meta.id)) continue
        const dir = `${fbUploadRoot()}/${meta.id}`
        await fs.unlink(`${dir}/${meta.safe_name}`).catch(() => {})
        await fs.rmdir(dir).catch(() => {})
      } catch { /* ignore */ }
    }
    // 顺带清理超过 24 小时仍未挂载到任何反馈的孤儿附件（用户传了附件但没点提交）
    try {
      const entries = await fs.readdir(fbUploadRoot())
      for (const name of entries) {
        if (name === '.parts') continue
        if (referencedElsewhere.has(name)) continue
        if (await kv.get(`${FB_FILE_META_PREFIX}${name}`)) continue
        const dir = `${fbUploadRoot()}/${name}`
        const st = await fs.stat(dir).catch(() => null)
        if (st && Date.now() - st.mtimeMs > 24 * 3600 * 1000) {
          const files = await fs.readdir(dir).catch(() => [])
          for (const f of files) await fs.unlink(`${dir}/${f}`).catch(() => {})
          await fs.rmdir(dir).catch(() => {})
        }
      }
    } catch { /* ignore */ }
  } catch { /* 非 Node 环境忽略 */ }
}

/** 公开上传单个反馈附件（支持任意文件类型，单文件 ≤20 MB）。 */
/** 实时上传进度（内存态，按 upload_id 跟踪，10 分钟未更新自动清理）。 */
interface UploadProgressEntry {
  received: number
  total: number
  done: boolean
  updatedAt: number
}
const uploadProgressMap = new Map<string, UploadProgressEntry>()
const UPLOAD_PROGRESS_RE = /^upl_[A-Za-z0-9_]{6,64}$/
let uploadProgressTimerStarted = false
function ensureUploadProgressCleanup(): void {
  if (uploadProgressTimerStarted || typeof setInterval !== 'function') return
  uploadProgressTimerStarted = true
  const timer = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of uploadProgressMap) {
      if (now - v.updatedAt > 10 * 60 * 1000) uploadProgressMap.delete(k)
    }
  }, 60_000)
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref: () => void }).unref()
  }
}

function getUploadProgress(id: string): Response {
  const entry = UPLOAD_PROGRESS_MAP_GET(id)
  return json(
    entry
      ? { ok: true, received: entry.received, total: entry.total, done: entry.done }
      : { ok: true, received: 0, total: 0, done: false },
    200,
    { 'cache-control': 'no-store' },
  )
}
function UPLOAD_PROGRESS_MAP_GET(id: string): UploadProgressEntry | undefined {
  return UPLOAD_PROGRESS_RE.test(id) ? uploadProgressMap.get(id) : undefined
}

/* ---------------- 分片上传（upload-part / upload-complete） ---------------- */

const PART_MAX_BYTES = 2 * 1024 * 1024
const UPLOAD_ID_RE = /^upl_[A-Za-z0-9_]{6,64}$/

function partsRoot(): string {
  return `${fbUploadRoot()}/.parts`
}

/** 计算某 upload_id 下所有已完成 .part 文件的总字节数。 */
async function sumUploadedPartsBytes(uploadId: string): Promise<number> {
  const fs = await import('node:fs/promises')
  const dir = `${partsRoot()}/${uploadId}`
  let sum = 0
  try {
    const names = await fs.readdir(dir)
    for (const n of names) {
      if (!/^\d{5}\.part$/.test(n)) continue
      const st = await fs.stat(`${dir}/${n}`).catch(() => null)
      if (st?.isFile()) sum += st.size
    }
  } catch { /* 目录不存在返回 0 */ }
  return sum
}

/** 只统计 0..totalParts-1 这些已完成分片的总字节数（目录里多余的 .part 不参与合并）。 */
async function sumPartsRange(uploadId: string, totalParts: number): Promise<number> {
  const fs = await import('node:fs/promises')
  const dir = `${partsRoot()}/${uploadId}`
  let sum = 0
  for (let i = 0; i < totalParts; i++) {
    const st = await fs.stat(`${dir}/${String(i).padStart(5, '0')}.part`).catch(() => null)
    if (st?.isFile()) sum += st.size
  }
  return sum
}

/** 分片目录名：正常上传目录或合并中的临时目录（upl_xxx.merging-xxxxxx）。 */
const PART_DIR_RE = /^upl_[A-Za-z0-9_]{6,64}(?:\.merging-[A-Za-z0-9_-]{4,24})?$/

/** 清理超过 30 分钟未合并的孤儿分片目录（启动时立即跑一次，之后每 10 分钟一次）。 */
async function cleanupStalePartDirs(): Promise<void> {
  if (typeof process === 'undefined' || !process.versions?.node) return
  try {
    const fs = await import('node:fs/promises')
    const root = partsRoot()
    const entries = await fs.readdir(root).catch(() => [] as string[])
    const now = Date.now()
    for (const name of entries) {
      if (!PART_DIR_RE.test(name)) continue
      const dir = `${root}/${name}`
      try {
        const names = await fs.readdir(dir)
        let latest = (await fs.stat(dir)).mtimeMs
        for (const f of names) {
          const st = await fs.stat(`${dir}/${f}`).catch(() => null)
          if (st && st.mtimeMs > latest) latest = st.mtimeMs
        }
        if (now - latest > 30 * 60 * 1000) {
          await fs.rm(dir, { recursive: true, force: true })
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

let partCleanupTimerStarted = false
function ensurePartCleanupTimer(): void {
  if (partCleanupTimerStarted || typeof process === 'undefined' || !process.versions?.node) return
  partCleanupTimerStarted = true
  void cleanupStalePartDirs()
  const timer = setInterval(() => { void cleanupStalePartDirs() }, 10 * 60 * 1000)
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref: () => void }).unref()
  }
}

/** 清理超过 24 小时仍未挂载到任何反馈的孤儿附件目录与元数据（避免用户传了附件不提交长期占磁盘）。 */
async function cleanupOrphanAttachments(kv: NonNullable<Env['ADMIN_KV']>): Promise<void> {
  if (typeof process === 'undefined' || !process.versions?.node) return
  try {
    const fs = await import('node:fs/promises')
    const root = fbUploadRoot()
    const entries = await fs.readdir(root).catch(() => [] as string[])
    const now = Date.now()
    const referenced = new Set<string>()
    const existingFeedbackIds = new Set<string>()
    const parseableFeedbackIds = new Set<string>()
    const fbKeys = await listKvKeys(kv, 'nexio-next:fb:')
    for (const key of [...new Set(fbKeys)]) {
      const fid = key.slice('nexio-next:fb:'.length)
      if (!fid) continue
      existingFeedbackIds.add(fid)
      const rawFb = await kv.get(key)
      if (!rawFb) continue
      try {
        const rec = JSON.parse(rawFb) as FeedbackRecord
        parseableFeedbackIds.add(fid)
        for (const m of rec.messages || []) {
          for (const f of m.files || []) if (f?.id) referenced.add(f.id)
        }
        for (const f of rec.files || []) if (f?.id) referenced.add(f.id)
      } catch {
        /* 反馈记录损坏：无法判断引用，下面保守保留其名下附件 */
      }
    }
    for (const name of entries) {
      if (name === '.parts' || !name.startsWith('ff_')) continue
      if (referenced.has(name)) continue
      const dir = `${root}/${name}`
      const st = await fs.stat(dir).catch(() => null)
      if (!st || !st.isDirectory()) continue
      if (now - st.mtimeMs <= 24 * 3600 * 1000) continue
      const metaKey = `${FB_FILE_META_PREFIX}${name}`
      const rawMeta = await kv.get(metaKey).catch(() => null)
      if (rawMeta) {
        try {
          const meta = JSON.parse(rawMeta) as FeedbackFileRecord
          // 反馈记录仍存在但 JSON 损坏无法判断引用时保守保留，避免误删；
          // 反馈记录存在且可解析但未引用该文件，或 feedback_id 指向的反馈已不存在 → 按孤儿回收
          if (meta.feedback_id && existingFeedbackIds.has(meta.feedback_id) && !parseableFeedbackIds.has(meta.feedback_id)) continue
        } catch { /* 元数据损坏按孤儿清理 */ }
      }
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
      if (rawMeta) await kv.delete(metaKey).catch(() => {})
    }
  } catch { /* ignore */ }
}

/** Node 宿主启动时调用：立即跑一次孤儿分片/附件清理，并启动周期清理定时器（Worker 环境为空操作）。 */
export function initNexioMaintenance(env?: Env): void {
  ensurePartCleanupTimer()
  ensureUploadProgressCleanup()
  const kv = env?.ADMIN_KV
  if (kv) {
    void cleanupOrphanAttachments(kv)
    const timer = setInterval(() => { void cleanupOrphanAttachments(kv) }, 60 * 60 * 1000)
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref: () => void }).unref()
    }
  }
}

/** POST /feedback/upload-part?upload_id=...&part_index=...&total_parts=...&device_id=... */
async function uploadFeedbackPart(request: Request, env: Env): Promise<Response> {
  ensurePartCleanupTimer()
  const kv = env.ADMIN_KV
  if (!kv) return json({ ok: false, error: '服务未配置' }, 503, { 'cache-control': 'no-store' })
  const limited = await rateLimit(kv, 'feedback-upload-part', clientIp(request), 1500, 600)
  if (limited) return limited
  const url = new URL(request.url)
  const uploadId = url.searchParams.get('upload_id') || ''
  if (!UPLOAD_ID_RE.test(uploadId)) return json({ ok: false, error: 'upload_id 格式不正确' }, 400, { 'cache-control': 'no-store' })
  const partIndexRaw = url.searchParams.get('part_index') || ''
  const totalPartsRaw = url.searchParams.get('total_parts') || ''
  if (!/^\d+$/.test(partIndexRaw) || !/^\d+$/.test(totalPartsRaw)) {
    return json({ ok: false, error: 'part_index / total_parts 必须是整数' }, 400, { 'cache-control': 'no-store' })
  }
  const partIndex = Number(partIndexRaw)
  const totalParts = Number(totalPartsRaw)
  if (totalParts < 1 || totalParts > 1000 || !Number.isInteger(totalParts)) {
    return json({ ok: false, error: 'total_parts 必须在 1..1000 之间' }, 400, { 'cache-control': 'no-store' })
  }
  if (partIndex < 0 || partIndex >= totalParts || !Number.isInteger(partIndex)) {
    return json({ ok: false, error: 'part_index 越界' }, 400, { 'cache-control': 'no-store' })
  }
  if (!request.body) return json({ ok: false, error: '请求体不能为空' }, 400, { 'cache-control': 'no-store' })

  if (typeof process === 'undefined' || !process.versions?.node) {
    return json({ ok: false, error: '当前环境不支持分片存储' }, 501)
  }
  const fs = await import('node:fs/promises')
  const { createWriteStream } = await import('node:fs')
  const { Readable } = await import('node:stream')

  const dir = `${partsRoot()}/${uploadId}`
  const idxStr = String(partIndex).padStart(5, '0')
  const finalPath = `${dir}/${idxStr}.part`
  const tmpPath = `${dir}/${idxStr}.part.tmp-${randomToken(4)}`
  await fs.mkdir(dir, { recursive: true, mode: 0o750 })

  return await new Promise<Response>((resolve) => {
    let size = 0
    let oversized = false
    let limitError = '分片过大'
    let settled = false
    const ws = createWriteStream(tmpPath, { mode: 0o640 })
    const nodeStream = Readable.fromWeb(request.body as unknown as Parameters<typeof Readable.fromWeb>[0])
    const cleanupTmp = async () => {
      await fs.unlink(tmpPath).catch(() => {})
    }
    nodeStream.on('data', (chunk: Buffer) => {
      if (oversized) return
      size += chunk.length
      if (size > PART_MAX_BYTES) {
        oversized = true
        limitError = '分片过大'
        ws.destroy()
        return
      }
      if (!ws.write(chunk)) {
        nodeStream.pause()
        ws.once('drain', () => nodeStream.resume())
      }
    })
    nodeStream.on('end', () => {
      if (oversized) {
        void (async () => {
          await cleanupTmp()
          settled = true
          resolve(json({ ok: false, error: limitError }, 413, { 'cache-control': 'no-store' }))
        })()
        return
      }
      ws.end(async () => {
        if (settled) return
        settled = true
        try {
          // 单个 upload_id 累计上限 20 MB：重传同一 part_index 时先扣除旧片，避免重复计数误伤
          const existingTotal = await sumUploadedPartsBytes(uploadId)
          const oldPartSize = await fs.stat(finalPath).then((st) => (st.isFile() ? st.size : 0)).catch(() => 0)
          const newTotal = existingTotal - oldPartSize + size
          if (newTotal > FB_FILE_MAX_BYTES) {
            await cleanupTmp()
            resolve(json({ ok: false, error: '分片累计大小超过 20 MB' }, 413, { 'cache-control': 'no-store' }))
            return
          }
          // 原子替换正式 .part：rename 直接覆盖旧文件（同 part_index 重传覆盖）
          await fs.rename(tmpPath, finalPath)
          resolve(json({ ok: true, part_index: partIndex, size, received_total: newTotal }, 200, { 'cache-control': 'no-store' }))
        } catch (err) {
          await cleanupTmp()
          resolve(json({ ok: false, error: `分片保存失败：${err instanceof Error ? err.message : String(err)}` }, 500, { 'cache-control': 'no-store' }))
        }
      })
    })
    nodeStream.on('error', () => {
      if (settled) return
      settled = true
      ws.destroy()
      void cleanupTmp().then(() => resolve(json({ ok: false, error: '分片读取中断' }, 400, { 'cache-control': 'no-store' })))
    })
    ws.on('error', () => {
      if (oversized || settled) return
      settled = true
      nodeStream.destroy()
      void cleanupTmp().then(() => resolve(json({ ok: false, error: '分片写入失败' }, 500, { 'cache-control': 'no-store' })))
    })
  })
}

/** POST /feedback/upload-complete：合并全部分片为正式附件 */
async function completeFeedbackParts(request: Request, env: Env): Promise<Response> {
  ensurePartCleanupTimer()
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 64 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const uploadId = typeof raw.upload_id === 'string' ? raw.upload_id : ''
  if (!UPLOAD_ID_RE.test(uploadId)) return errorResponse(400, 'upload_id 格式不正确')
  const deviceId = asString(raw.device_id, 80)
  if (!deviceId) return errorResponse(400, 'device_id 不能为空')
  const totalSize = Number(raw.total_size)
  // 幂等：同一 upload_id 在 24h 内已合并成功过，直接返回首次结果（分片目录已删也不报错）；参数不一致返回 400
  if (Number.isFinite(totalSize) && Number.isInteger(totalSize) && totalSize >= 1 && totalSize <= FB_FILE_MAX_BYTES) {
    const doneRaw = await kv.get(`${FB_UPLOAD_DONE_PREFIX}${uploadId}`)
    if (doneRaw) {
      let done: JsonObject | null = null
      try {
        const parsedDone = JSON.parse(doneRaw) as unknown
        if (isObject(parsedDone)) done = parsedDone
      } catch { /* 幂等记录损坏：忽略，走正常合并流程 */ }
      if (done) {
        if (done.device_id !== deviceId || Number(done.total_size) !== totalSize) {
          return errorResponse(400, 'upload_id 已被使用，device_id 或 total_size 与首次合并不一致')
        }
        if (isObject(done.file) && typeof done.file.id === 'string' && typeof done.file.url === 'string') {
          return json({ ok: true, file: done.file, idempotent: true }, 200, { 'cache-control': 'no-store' })
        }
      }
    }
  }
  const totalParts = Number(raw.total_parts)
  if (!Number.isInteger(totalParts) || totalParts < 1 || totalParts > 1000) return errorResponse(400, 'total_parts 必须在 1..1000 之间')
  if (!Number.isFinite(totalSize) || !Number.isInteger(totalSize) || totalSize < 1 || totalSize > FB_FILE_MAX_BYTES) {
    return errorResponse(400, 'total_size 必须在 1 到 20 MB 之间')
  }

  const fs = await import('node:fs/promises')
  const dir = `${partsRoot()}/${uploadId}`
  // 校验所有分片都存在（不删目录，方便客户端补传）
  for (let i = 0; i < totalParts; i++) {
    const p = `${dir}/${String(i).padStart(5, '0')}.part`
    const st = await fs.stat(p).catch(() => null)
    if (!st || !st.isFile()) {
      return errorResponse(400, `缺少分片 part_index=${i}，请补传后重试`)
    }
  }
  // 只统计 0..total_parts-1 的分片；目录里多余的分片不参与合并，避免大小校验被绕过。
  const actualTotal = await sumPartsRange(uploadId, totalParts)
  if (actualTotal !== totalSize) {
    return errorResponse(400, `分片总字节数（${actualTotal}）与 total_size（${totalSize}）不一致，请补传或重传分片`)
  }

  // 原子占用分片目录：并发或重复调用 upload-complete 时只有一个请求能 rename 成功。
  const mergingDir = `${dir}.merging-${randomToken(6)}`
  try {
    await fs.rename(dir, mergingDir)
  } catch {
    return errorResponse(400, '分片不存在或正在合并，请稍后重试或重新上传')
  }

  const filename = sanitizeFbFilename(raw.filename)
  const rawFilename = typeof raw.filename === 'string' && raw.filename.trim() ? raw.filename.trim().split(/[\\/]/).pop()!.slice(0, 120) : filename
  const mime = asString(raw.mime, 100) || 'application/octet-stream'
  const id = `ff_${randomToken(14)}`
  const outDir = `${fbUploadRoot()}/${id}`
  const outPath = `${outDir}/${filename}`

  const rollbackParts = async (): Promise<void> => {
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {})
    await fs.rename(mergingDir, dir).catch(() => {})
  }

  try {
    await fs.mkdir(outDir, { recursive: true, mode: 0o750 })
    // 用文件句柄 + 256KB 固定缓冲逐个分片顺序复制：流式不占内存，无 WriteStream 监听器堆积
    const outHandle = await fs.open(outPath, 'w', 0o640)
    let offset = 0
    try {
      const buf = Buffer.allocUnsafe(256 * 1024)
      for (let i = 0; i < totalParts; i++) {
        const p = `${mergingDir}/${String(i).padStart(5, '0')}.part`
        const inHandle = await fs.open(p, 'r')
        try {
          while (true) {
            const { bytesRead } = await inHandle.read(buf, 0, buf.length, null)
            if (bytesRead <= 0) break
            await outHandle.write(buf, 0, bytesRead, offset)
            offset += bytesRead
          }
        } finally {
          await inHandle.close()
        }
      }
    } finally {
      await outHandle.close()
    }
    if (offset !== totalSize) {
      // 合并出的字节数与声明不一致（极端情况下分片被并发改动）：回滚分片目录让客户端可重试
      await rollbackParts()
      return errorResponse(400, `分片合并结果（${offset}）与 total_size（${totalSize}）不一致，请重试`)
    }
  } catch (err) {
    await rollbackParts()
    return errorResponse(500, `合并分片失败：${err instanceof Error ? err.message : String(err)}`)
  }

  const meta: FeedbackFileRecord = {
    id,
    device_id: deviceId,
    filename: rawFilename,
    safe_name: filename,
    mime,
    size: totalSize,
    feedback_id: '',
    created_at: new Date().toISOString(),
  }
  try {
    await kv.put(`${FB_FILE_META_PREFIX}${id}`, JSON.stringify(meta))
  } catch (err) {
    await rollbackParts()
    return errorResponse(500, `保存附件元数据失败：${err instanceof Error ? err.message : String(err)}`)
  }
  const filePublic = fbFilePublicMeta(meta, requestPublicOrigin(request))
  try {
    await kv.put(
      `${FB_UPLOAD_DONE_PREFIX}${uploadId}`,
      JSON.stringify({ device_id: deviceId, file: filePublic, total_size: totalSize }),
      { expirationTtl: FB_UPLOAD_DONE_TTL_SECONDS },
    )
  } catch { /* 幂等记录写入失败不影响本次合并成功结果 */ }
  // 删除合并中的临时分片目录（失败不影响已合并结果，孤儿目录由定时清理兜底）
  await fs.rm(mergingDir, { recursive: true, force: true }).catch(() => {})
  return json({ ok: true, file: filePublic }, 200)
}

/** 二进制直传上传：直接流式写入磁盘，边读边计数，超 20 MB 立即中止并清理半成品文件。 */
async function uploadFeedbackFileRaw(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'feedback-upload', clientIp(request), 60, 600)
  if (limited) return limited

  const url = new URL(request.url)
  const deviceId = asString(url.searchParams.get('device_id'), 80)
  if (!deviceId) return errorResponse(400, 'device_id 不能为空')
  const rawUploadId = url.searchParams.get('upload_id') || ''
  const uploadId = UPLOAD_PROGRESS_RE.test(rawUploadId) ? rawUploadId : ''
  if (uploadId) {
    ensureUploadProgressCleanup()
    uploadProgressMap.set(uploadId, { received: 0, total: Math.max(0, Number(request.headers.get('content-length') || '0') || 0), done: false, updatedAt: Date.now() })
  }

  const rawFilename = url.searchParams.get('filename') || 'file'
  const filename = sanitizeFbFilename(rawFilename)
  const displayName = rawFilename.trim().split(/[\\/]/).pop()!.slice(0, 120) || filename
  const mime = asString(url.searchParams.get('mime'), 100) || 'application/octet-stream'

  // Content-Length 预先检查：超限直接拒绝
  const contentLength = Number(request.headers.get('content-length') || '0')
  if (contentLength > FB_FILE_MAX_BYTES) {
    // 先排空请求体再返回 413，避免 socket 内残留未读字节导致客户端收到 TCP RST 而拿不到 JSON
    if (request.body) {
      try {
        const reader = request.body.getReader()
        while (!(await reader.read()).done) { /* drain */ }
      } catch { /* ignore */ }
    }
    if (uploadId) uploadProgressMap.delete(uploadId)
    return json({ ok: false, error: '单个附件不能超过 20 MB' }, 413)
  }
  if (!request.body) return errorResponse(400, '请求体不能为空')

  if (typeof process === 'undefined' || !process.versions?.node) {
    return errorResponse(501, '当前运行环境不支持附件磁盘存储')
  }
  const fs = await import('node:fs/promises')
  const { createWriteStream } = await import('node:fs')
  const { Readable } = await import('node:stream')

  const id = `ff_${randomToken(14)}`
  const dir = `${fbUploadRoot()}/${id}`
  const filePath = `${dir}/${filename}`
  await fs.mkdir(dir, { recursive: true, mode: 0o750 })

  const cleanup = async (): Promise<void> => {
    await fs.unlink(filePath).catch(() => {})
    await fs.rmdir(dir).catch(() => {})
  }

  return await new Promise<Response>((resolve) => {
    let total = 0
    let settled = false
    const ws = createWriteStream(filePath, { mode: 0o640 })
    let oversized = false
    const nodeStream = Readable.fromWeb(request.body as unknown as Parameters<typeof Readable.fromWeb>[0])
    nodeStream.on('data', (chunk: Buffer) => {
      if (oversized) return
      total += chunk.length
      if (uploadId) {
        const cur = uploadProgressMap.get(uploadId) || { received: 0, total: contentLength || 0, done: false, updatedAt: Date.now() }
        cur.received = total
        cur.total = contentLength || cur.total
        cur.updatedAt = Date.now()
        uploadProgressMap.set(uploadId, cur)
      }
      if (total > FB_FILE_MAX_BYTES) {
        oversized = true
        ws.destroy()
        return
      }
      const canContinue = ws.write(chunk)
      if (!canContinue) {
        nodeStream.pause()
        ws.once('drain', () => nodeStream.resume())
      }
    })
    nodeStream.on('end', () => {
      if (oversized) {
        // 流已全部读完（不再触发 socket RST），返回干净的 413 JSON 并清理半成品文件
        void (async () => {
          await cleanup()
          settled = true
          if (uploadId) uploadProgressMap.delete(uploadId)
          resolve(json({ ok: false, error: '单个附件不能超过 20 MB' }, 413))
        })()
        return
      }
      ws.end(() => {
        void (async () => {
          if (settled) return
          settled = true
          try {
            const meta: FeedbackFileRecord = {
              id,
              device_id: deviceId,
              filename: displayName,
              safe_name: filename,
              mime,
              size: total,
              feedback_id: '',
              created_at: new Date().toISOString(),
            }
            await kv.put(`${FB_FILE_META_PREFIX}${id}`, JSON.stringify(meta))
            if (uploadId) {
              uploadProgressMap.set(uploadId, { received: total, total: contentLength || total, done: true, updatedAt: Date.now() })
            }
            resolve(json({ ok: true, file: fbFilePublicMeta(meta, requestPublicOrigin(request)) }, 200))
          } catch (err) {
            await cleanup().catch(() => {})
            if (uploadId) uploadProgressMap.delete(uploadId)
            resolve(json({ ok: false, error: `保存附件失败：${err instanceof Error ? err.message : String(err)}` }, 500))
          }
        })()
      })
    })
    nodeStream.on('error', (err: unknown) => {
      if (settled) return
      settled = true
      if (uploadId) uploadProgressMap.delete(uploadId)
      ws.destroy()
      void cleanup().then(() => resolve(json({ ok: false, error: `读取文件流失败：${err instanceof Error ? err.message : String(err)}` }, 400)))
    })
    ws.on('error', (err: unknown) => {
      if (oversized || settled) return
      settled = true
      nodeStream.destroy()
      void cleanup().then(() => resolve(json({ ok: false, error: `写入文件失败：${err instanceof Error ? err.message : String(err)}` }, 500)))
    })
  })
}

async function uploadFeedbackFile(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'feedback-upload', clientIp(request), 60, 600)
  if (limited) return limited

  // 兼容 admin 后台请求：管理员已登录会话或 admin 设备标识均可
  const raw = await readJsonBody(request, FB_UPLOAD_BODY_LIMIT)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const deviceId = asString(raw.device_id, 80)
  if (!deviceId) return errorResponse(400, 'device_id 不能为空')

  if (typeof raw.base64 !== 'string' || !raw.base64) return errorResponse(400, '缺少 base64 文件内容')
  const cleanB64 = raw.base64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleanB64) || cleanB64.length % 4 !== 0) {
    return errorResponse(400, 'base64 格式不正确')
  }
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(cleanB64), (c) => c.charCodeAt(0))
  } catch {
    return errorResponse(400, 'base64 解码失败')
  }
  if (bytes.byteLength > FB_FILE_MAX_BYTES) {
    return json({ ok: false, error: '单个附件不能超过 20 MB' }, 413)
  }

  const id = `ff_${randomToken(14)}`
  const filename = sanitizeFbFilename(raw.filename)
  const mime = asString(raw.mime, 100) || 'application/octet-stream'
  if (typeof process === 'undefined' || !process.versions?.node) {
    return errorResponse(501, '当前运行环境不支持附件磁盘存储')
  }
  const fs = await import('node:fs/promises')
  const dir = `${fbUploadRoot()}/${id}`
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o750 })
    await fs.writeFile(`${dir}/${filename}`, bytes, { mode: 0o640 })
  } catch (err) {
    return errorResponse(500, `保存附件失败：${err instanceof Error ? err.message : String(err)}`)
  }
  const meta: FeedbackFileRecord = {
    id,
    device_id: deviceId,
    filename: typeof raw.filename === 'string' && raw.filename.trim() ? raw.filename.trim().split(/[\\/]/).pop()!.slice(0, 120) : filename,
    safe_name: filename,
    mime,
    size: bytes.byteLength,
    feedback_id: '',
    created_at: new Date().toISOString(),
  }
  await kv.put(`${FB_FILE_META_PREFIX}${id}`, JSON.stringify(meta))
  const file = fbFilePublicMeta(meta, requestPublicOrigin(request))
  return json({ ok: true, file })
}

/** 公开下载/预览附件（返回 Response 流，由 Node server.mjs 流式 pipe 到客户端）。 */
async function downloadFeedbackFile(request: Request, env: Env, fileId: string): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  if (!/^ff_[A-Za-z0-9_-]+$/.test(fileId)) return errorResponse(404, '文件不存在')
  const stored = await kv.get(`${FB_FILE_META_PREFIX}${fileId}`)
  if (!stored) return errorResponse(404, '文件不存在')
  let meta: FeedbackFileRecord
  try {
    meta = JSON.parse(stored) as FeedbackFileRecord
  } catch {
    return errorResponse(500, '文件元数据损坏')
  }
  if (typeof process === 'undefined' || !process.versions?.node) return errorResponse(404, '文件不存在')
  const path = `${fbUploadRoot()}/${meta.id}/${meta.safe_name}`
  try {
    const fs = await import('node:fs/promises')
    const { createReadStream } = await import('node:fs')
    const { Readable } = await import('node:stream')
    const info = await fs.stat(path)
    if (!info.isFile()) return errorResponse(404, '文件不存在')
    const mime = meta.mime || 'application/octet-stream'
    // 只有安全位图才 inline 预览；SVG/HTML 等可执行脚本的类型一律按附件下载，避免同源 XSS
    const isImage = /^image\/(?:png|jpe?g|gif|webp|bmp|avif)$/i.test(mime)
    const encodedName = encodeURIComponent(meta.filename || meta.safe_name).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    const headers: Record<string, string> = {
      'content-type': mime,
      'content-length': String(info.size),
      'content-disposition': isImage
        ? `inline; filename*=UTF-8''${encodedName}`
        : `attachment; filename*=UTF-8''${encodedName}`,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': '*',
    }
    if (request.method.toUpperCase() === 'HEAD') return new Response(null, { status: 200, headers })
    const stream = Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>
    return new Response(stream, { status: 200, headers })
  } catch {
    return errorResponse(404, '文件不存在')
  }
}

function feedbackPublic(record: FeedbackRecord, includeContent = true, origin = ''): JsonObject {
  const status = canonicalStatus(record.status)
  const baseOrigin = origin || `https://zenithliteaura.site`
  const messages = normalizeMessagesForOutput(record, baseOrigin)
  const out: JsonObject = {
    id: record.id,
    type: record.type,
    title: record.title || deriveDisplayTitle(String(record.content || '')),
    summary: record.summary || '',
    status,
    status_label: statusLabel(status, record.type),
    status_note: record.status_note || '',
    version: record.version || '',
    updated_at: record.updated_at,
    messages,
    files: collectFeedbackFiles(messages),
  }
  if (includeContent) {
    out.content = record.content
    out.created_at = record.created_at
    out.pending_user_reply = record.pending_user_reply === true
    out.timeline = Array.isArray(record.timeline)
      ? record.timeline.map((entry) => ({ ...entry, status: canonicalStatus(entry.status) }))
      : record.timeline
  }
  return out
}

/** 空标题时取正文首个非空行前 20 字作为展示标题。 */
function deriveDisplayTitle(content: string): string {
  const line = content.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) || ''
  return line.slice(0, 20) || '（无标题）'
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

  const raw = await readJsonBody(request, 256 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const deviceId = validateDeviceId(raw.device_id)
  if (!deviceId) return errorResponse(400, 'device_id 格式不正确')
  const type = asString(raw.type, 12)
  if (!APPROVED_TYPES.has(type)) return errorResponse(400, 'type 只能是 bug 或 feature')

  // 标题可选（不强制必填），超长不静默截断而是明确 400
  if (raw.title !== undefined && typeof raw.title !== 'string') return errorResponse(400, '标题格式不正确')
  const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (rawTitle.length > MAX_FEEDBACK_TITLE) return errorResponse(400, '标题不能超过 80 个字')

  const content = typeof raw.content === 'string' ? raw.content.trim() : ''
  if (content.length < 5) return errorResponse(400, '反馈内容太短了，至少写 5 个字')
  if (content.length > MAX_FEEDBACK_CONTENT) return errorResponse(400, '正文不能超过 2000 个字')

  if (raw.email !== undefined && typeof raw.email !== 'string') return errorResponse(400, '邮箱格式不正确')
  const email = typeof raw.email === 'string' ? raw.email.trim() : ''
  if (email.length > MAX_EMAIL) return errorResponse(400, '邮箱不能超过 120 个字')
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return errorResponse(400, '邮箱格式不正确')

  // 标题留空时自动取正文首行前 20 字作为展示标题，避免卡片空白
  const title = rawTitle || deriveDisplayTitle(content)

  const now = new Date()
  const id = `fb_${randomToken(9)}`
  const origin = requestPublicOrigin(request)
  const hasFiles = Array.isArray(raw.files) && raw.files.length > 0
  const initFiles = hasFiles
    ? await attachFilesForFeedback(kv, raw.files, deviceId, id, [], origin)
    : { files: [] as FeedbackFileMeta[] }
  if (initFiles instanceof Response) return initFiles
  const firstMsg: FeedbackMessage = {
    id: `msg_${randomToken(10)}`,
    role: 'user',
    text: content,
    files: initFiles.files,
    created_at: new Date(now.getTime()).toISOString(),
  }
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
    messages: [firstMsg],
    files: initFiles.files,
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
  // 保持老客户端兼容：返回 id + ok + 完整记录字段
  const pub = feedbackPublic(record, true, origin)
  return json({ id, ok: true, record: { ...pub, device_id: deviceId }, ...pub }, 201)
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
  const origin = requestPublicOrigin(request)
  // 可选 id：精确返回该 device_id 名下这一条反馈（0 或 1 条，找不到返回 200 空数组，不返回 404）
  const idFilter = (url.searchParams.get('id') ?? '').trim()
  if (idFilter) {
    if (!/^fb_[A-Za-z0-9_-]{1,80}$/.test(idFilter)) return json({ ok: true, records: [] })
    const raw = await kv.get(`nexio-next:fb:${idFilter}`)
    if (!raw) return json({ ok: true, records: [] })
    try {
      const record = JSON.parse(raw) as FeedbackRecord
      if (!record || record.id !== idFilter || record.device_id !== deviceId) return json({ ok: true, records: [] })
      return json({ ok: true, records: [feedbackPublic(record, true, origin)] })
    } catch {
      return json({ ok: true, records: [] })
    }
  }
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase()
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100))

  const allRecords = await readRecordsByPrefix<FeedbackRecord>(kv, 'nexio-next:fb:')
  const records: FeedbackRecord[] = []
  for (const record of allRecords) {
    if (!record || typeof record.id !== 'string') continue
    const recEmail = typeof record.email === 'string' ? record.email.toLowerCase() : ''
    if (record.device_id === deviceId || (email && recEmail === email)) records.push(record)
  }
  records.sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''))
  return json({ ok: true, records: records.slice(0, limit).map((r) => feedbackPublic(r, true, origin)) })
}

async function replyFeedback(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const limited = await rateLimit(kv, 'feedback-reply', clientIp(request), 60, 600)
  if (limited) return limited

  const raw = await readJsonBody(request, 256 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const id = asString(raw.id, 80)
  const deviceId = validateDeviceId(raw.device_id)
  if (!id) return errorResponse(400, '缺少反馈编号')
  if (!deviceId) return errorResponse(400, 'device_id 格式不正确')
  const key = `nexio-next:fb:${id}`
  const stored = await kv.get(key)
  if (!stored) return errorResponse(404, '反馈不存在')
  let record: FeedbackRecord
  try {
    record = JSON.parse(stored) as FeedbackRecord
  } catch {
    return errorResponse(500, '反馈记录损坏')
  }
  if (record.device_id !== deviceId) return errorResponse(403, '无权回复这条反馈')

  if (raw.text !== undefined && typeof raw.text !== 'string') return errorResponse(400, 'text 必须是字符串')
  const text = (typeof raw.text === 'string' ? raw.text : '').trim()
  if (text.length > 2000) return errorResponse(400, '回复内容不能超过 2000 个字')

  const origin = requestPublicOrigin(request)
  const currentMessages = normalizeMessagesForOutput(record, origin)
  const existingFiles = collectFeedbackFiles(currentMessages)
  const attached = await attachFilesForFeedback(kv, raw.files, deviceId, id, existingFiles, origin)
  if (attached instanceof Response) return attached
  if (!text && attached.files.length === 0) {
    return errorResponse(400, '回复文字和附件不能同时为空')
  }

  const message: FeedbackMessage = {
    id: `msg_${randomToken(10)}`,
    role: 'user',
    text,
    files: attached.files,
    created_at: new Date().toISOString(),
  }
  record.messages = [...currentMessages, message]
  record.files = collectFeedbackFiles(record.messages)
  record.updated_at = nowIso()
  record.pending_user_reply = true
  const pubOut = feedbackPublic(record, true, origin)
  record = { ...record, ...pubOut, device_id: record.device_id, pending_user_reply: record.pending_user_reply === true }
  await kv.put(key, JSON.stringify(record))
  const st = canonicalStatus(record.status)
  return json({ ok: true, message, messages: record.messages, status: st, status_label: statusLabel(st, record.type) })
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
  await cleanupFeedbackFiles(kv, id)
  return json({ ok: true })
}

/**
 * 公开开发进度条目：只输出可公开字段。
 * 严禁包含私聊内容（messages/content/status_note/files/pending_user_reply/email/device_id 等）。
 */
function feedbackRoadmapPublic(record: FeedbackRecord): JsonObject {
  const status = canonicalStatus(record.status)
  return {
    id: record.id,
    type: record.type,
    title: record.title || deriveDisplayTitle(typeof record.content === 'string' ? record.content : ''),
    summary: typeof record.summary === 'string' ? record.summary : '',
    status,
    status_label: statusLabel(status, record.type),
    version: typeof record.version === 'string' ? record.version : '',
    created_at: typeof record.created_at === 'string' ? record.created_at : '',
    updated_at: typeof record.updated_at === 'string' ? record.updated_at : '',
    // timeline.note 历史上取自后台 status_note（与官方回复同源），公开接口统一清空，避免泄露内部回复
    timeline: Array.isArray(record.timeline)
      ? record.timeline.map((entry) => {
          const e: JsonObject = isObject(entry) ? (entry as JsonObject) : {}
          return {
            status: canonicalStatus(asString(e.status, 24)),
            note: '',
            version: asString(e.version, 40),
            at: asString(e.at, 40),
          }
        })
      : [],
  }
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
  return json({ records: records.slice(offset, offset + limit).map((r) => feedbackRoadmapPublic(r)), has_more: offset + limit < records.length })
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
  level: 'info' | 'warning' | 'critical'
  updated_at: string
}

function normalizeNoticeLevel(value: unknown): 'info' | 'warning' | 'critical' | '' {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return NOTICE_LEVELS.has(v) ? (v as 'info' | 'warning' | 'critical') : ''
}

async function getPublicNotice(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await kv.get(NOTICE_KEY)
  if (!raw) return json({ id: '', title: '', content: '', level: 'info' })
  try {
    const record = JSON.parse(raw) as Partial<NoticeRecord>
    const id = asString(record.id, NOTICE_ID_MAX)
    if (!id) return json({ id: '', title: '', content: '', level: 'info' })
    return json({
      id,
      title: typeof record.title === 'string' ? record.title.slice(0, NOTICE_TITLE_MAX) : '',
      content: typeof record.content === 'string' ? record.content.slice(0, NOTICE_CONTENT_MAX) : '',
      level: normalizeNoticeLevel(record.level) || 'info',
    })
  } catch {
    return json({ id: '', title: '', content: '', level: 'info' })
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
        id: asString(record.id, NOTICE_ID_MAX),
        title: typeof record.title === 'string' ? record.title.slice(0, NOTICE_TITLE_MAX) : '',
        content: typeof record.content === 'string' ? record.content.slice(0, NOTICE_CONTENT_MAX) : '',
        level: normalizeNoticeLevel(record.level) || 'info',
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
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (rawId.length > NOTICE_ID_MAX) return errorResponse(400, '公告 ID 不能超过 80 个字')
  if (typeof raw.title !== 'string' || !raw.title.trim()) return errorResponse(400, '请填写公告标题')
  const title = raw.title.trim()
  if (title.length > NOTICE_TITLE_MAX) return errorResponse(400, '公告标题不能超过 100 个字')
  if (typeof raw.content !== 'string' || !raw.content.trim()) return errorResponse(400, '请填写公告正文')
  const content = raw.content.trim()
  if (content.length > NOTICE_CONTENT_MAX) return errorResponse(400, '公告正文不能超过 4000 个字')
  const level = raw.level === undefined ? 'info' : normalizeNoticeLevel(raw.level)
  if (!level) return errorResponse(400, 'level 只能是 info、warning 或 critical')

  // 内容/级别有变化但沿用了原 id 时自动换发新 id，避免客户端已读去重漏弹
  let id = rawId
  const existingRaw = await kv.get(NOTICE_KEY)
  if (existingRaw) {
    try {
      const prev = JSON.parse(existingRaw) as Partial<NoticeRecord>
      const prevLevel = normalizeNoticeLevel(prev.level) || 'info'
      const changed = (prev.title ?? '') !== title || (prev.content ?? '') !== content || prevLevel !== level
      if (changed && Boolean(prev.id) && prev.id === id) id = ''
    } catch {
      /* 损坏旧记录按新处理 */
    }
  }
  if (!id) id = `notice-${randomToken(6)}`
  const record: NoticeRecord = { id, title, content, level, updated_at: new Date().toISOString() }
  await kv.put(NOTICE_KEY, JSON.stringify(record))
  return json({ ok: true, notice: record })
}

async function adminDeleteNotice(env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  await kv.delete(NOTICE_KEY)
  return json({ ok: true })
}

/* ------------------------------ 版本分发与强制更新 ------------------------------ */

interface UpdateConfig {
  tag: string
  name: string
  notes: string
  force: boolean
  prerelease: boolean
  /** 安卓 versionCode；老配置可能缺失或为 0 */
  version_code?: number
  sha256: string
  size: number
  urls: {
    vps: string
    gitee: string
    github: string
    lanzou: string
  }
  priority: string[]
  updated_at: string
}

/** 解析 version_code：显式传入且为合法非负整数时优先；未传时从 tag 尝试推常见 Android 版本号（推断不出则 0）。 */
function resolveVersionCode(raw: unknown, _tag: string, prev?: number): number {
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw)
    return Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : -1
  }
  if (prev !== undefined && Number.isInteger(prev) && prev >= 0) return prev
  return 0
}

/** 返回公开 manifest 时补齐 version_code（老配置没存则尝试推断），不修改原对象。 */
function withVersionCode(cfg: UpdateConfig, fallback = 0): UpdateConfig {
  const vc = Number(cfg.version_code)
  return {
    ...cfg,
    version_code: Number.isInteger(vc) && vc >= 0 && vc > 0 ? vc : fallback,
  }
}

/** 规范化 tag：非空字符串、≤32 字、自动补 v 前缀。返回 null 表示非法。 */
function normalizeTag(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const t = value.trim()
  if (!t) return null
  if (t.length > 32 || !/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(t)) return null
  return t.startsWith('v') ? t : `v${t}`
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(value)
}

function sanitizePriority(value: unknown): string[] {
  const defaults: string[] = [...UPDATE_CHANNELS]
  if (!Array.isArray(value)) return defaults
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const k = item.trim().toLowerCase()
    if ((UPDATE_CHANNELS as readonly string[]).includes(k) && !out.includes(k)) out.push(k)
  }
  for (const c of defaults) if (!out.includes(c)) out.push(c)
  return out
}

/** 从请求体解析 UpdateConfig（严格校验，超长明确 400，不静默截断）。返回 Error 或合法对象。 */
function parseUpdateConfig(raw: Record<string, unknown>, prev?: UpdateConfig | null): UpdateConfig | string {
  const tag = normalizeTag(raw.tag)
  if (!tag) return 'tag 必填，且不能超过 32 个字（可带 v 前缀）'

  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (name.length > 100) return 'name 不能超过 100 个字'

  if (raw.notes !== undefined && typeof raw.notes !== 'string') return 'notes 必须是字符串'
  const notes = typeof raw.notes === 'string' ? raw.notes.trim() : ''
  if (notes.length > UPDATE_NOTES_MAX) return '更新说明 notes 不能超过 4000 个字'

  const force = raw.force === undefined ? (prev?.force ?? false) : raw.force === true || raw.force === 1 || raw.force === 'true'
  const prerelease = raw.prerelease === undefined ? (prev?.prerelease ?? false) : raw.prerelease === true || raw.prerelease === 1 || raw.prerelease === 'true'
  const versionCode = resolveVersionCode(raw.version_code, tag, prev?.version_code)
  if (versionCode < 0) return 'version_code 必须是非负整数'

  const sha256 = (typeof raw.sha256 === 'string' ? raw.sha256 : '').trim().toLowerCase()
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) return 'sha256 必须是 64 位十六进制字符串'

  const sizeRaw = raw.size
  const size = sizeRaw === undefined || sizeRaw === '' || sizeRaw === null ? 0 : Number(sizeRaw)
  if (!Number.isFinite(size) || size < 0 || !Number.isInteger(size)) return 'size 必须是非负整数（APK 字节数）'

  const rawUrls = isObject(raw.urls) ? raw.urls : {}
  const urls = {
    vps: typeof rawUrls.vps === 'string' ? rawUrls.vps.trim() : '',
    gitee: typeof rawUrls.gitee === 'string' ? rawUrls.gitee.trim() : '',
    github: typeof rawUrls.github === 'string' ? rawUrls.github.trim() : '',
    lanzou: typeof rawUrls.lanzou === 'string' ? rawUrls.lanzou.trim() : '',
  }
  for (const [k, u] of Object.entries(urls)) {
    if (u && !isHttpUrl(u)) return `urls.${k} 必须是合法的 http(s):// 下载地址`
  }
  if (!Object.values(urls).some(Boolean)) return 'urls 至少填写一个合法的下载链接（http/https）'

  return {
    tag,
    name,
    notes,
    force,
    prerelease,
    version_code: versionCode,
    sha256,
    size,
    urls,
    priority: sanitizePriority(raw.priority),
    updated_at: new Date().toISOString(),
  }
}

async function readStoredUpdate(env: Env, key = UPDATE_KEY): Promise<UpdateConfig | null> {
  const kv = env.ADMIN_KV
  if (!kv) return null
  const raw = await kv.get(key)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as UpdateConfig
    return parsed && typeof parsed.tag === 'string' ? parsed : null
  } catch {
    return null
  }
}

async function readStableUpdate(env: Env): Promise<UpdateConfig | null> {
  return (await readStoredUpdate(env, UPDATE_STABLE_KEY)) ?? (await readStoredUpdate(env, UPDATE_KEY))
}

async function getPublicUpdate(env: Env): Promise<Response> {
  // 老接口与 /api/update/channel/stable 读同一份 Stable 槽位配置，保证返回完全一致
  const cfg = await readStableUpdate(env)
  // 未配置时返回 tag 空串，客户端按约定回退 Gitee / GitHub Releases 检查更新
  if (!cfg) return json({ tag: '' })
  return json(withVersionCode(cfg))
}

/** 新双通道公开接口：/api/update/channel/stable 与 /api/update/channel/beta（Beta 为空时回退 Stable）。 */
async function getPublicChannelUpdate(env: Env, channel: 'stable' | 'beta'): Promise<Response> {
  if (channel === 'beta') {
    const beta = await readStoredUpdate(env, UPDATE_BETA_KEY)
    if (beta) return json(withVersionCode(beta))
  }
  const stable = await readStableUpdate(env)
  if (!stable) return json({ tag: '' })
  return json(withVersionCode(stable))
}

const PUBLIC_UPDATE_HISTORY_CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET',
}

/**
 * 公开只读的全版本更新日志：仅输出可公开的版本元数据与更新说明，
 * 不暴露历史条目的内部 id 或 config 里的其他内部字段。
 */
async function getPublicUpdateHistory(request: Request, env: Env): Promise<Response> {
  const entries = await readUpdateHistory(env, UPDATE_STABLE_HISTORY_KEY)
  const rawLimit = new URL(request.url).searchParams.get('limit')
  let limit = UPDATE_HISTORY_MAX
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsed = Number(rawLimit)
    if (Number.isFinite(parsed)) limit = Math.max(0, Math.min(UPDATE_HISTORY_MAX, Math.trunc(parsed)))
  }
  const history = entries.slice(0, limit).map((entry) => ({
    tag: entry.tag,
    notes: typeof entry.config?.notes === 'string' ? entry.config.notes : '',
    size: entry.size ?? 0,
    sha256: entry.sha256 ?? '',
    url: entry.url ?? '',
    created_at: entry.created_at ?? '',
  }))
  return json({ history }, 200, PUBLIC_UPDATE_HISTORY_CORS)
}

async function adminGetUpdate(env: Env, request?: Request): Promise<Response> {
  const channel = request ? new URL(request.url).searchParams.get('channel') : null
  const key = channel === 'beta' ? UPDATE_BETA_KEY : UPDATE_STABLE_KEY
  const cfg = await readStoredUpdate(env, key)
  if (channel !== 'beta' && !cfg) {
    // 尚未写入新 Stable 槽位时回退老 UPDATE_KEY 供展示（与公开接口一致）
    const legacy = await readStoredUpdate(env, UPDATE_KEY)
    return json({ update: legacy ? withVersionCode(legacy) : null, channel: 'stable' })
  }
  return json({ update: cfg })
}

async function adminSaveUpdate(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 64 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')
  const ch = typeof raw.channel === 'string' ? raw.channel.trim().toLowerCase() : new URL(request.url).searchParams.get('channel') ?? ''
  if (ch && ch !== 'stable' && ch !== 'beta' && ch !== 'old' && ch !== 'legacy') return errorResponse(400, 'channel 只能是 stable 或 beta')
  // 只有 channel=beta 写 Beta 槽位；其余（含不带 channel / Old）统一写 Stable 槽位，避免双份配置不一致
  const isBeta = ch === 'beta'
  const key = isBeta ? UPDATE_BETA_KEY : UPDATE_STABLE_KEY
  const body = isBeta ? { ...raw, prerelease: true, force: false } : { ...raw, prerelease: false }
  const prev = ch === 'stable' ? await readStoredUpdate(env, UPDATE_STABLE_KEY) : await readStoredUpdate(env, key)
  const parsed = parseUpdateConfig(body, prev)
  if (typeof parsed === 'string') return errorResponse(400, parsed)
  await kv.put(key, JSON.stringify(parsed))
  return json({ ok: true, update: parsed })
}

async function adminDeleteUpdate(request?: Request, env?: Env): Promise<Response> {
  if (!env) return errorResponse(503, '服务未配置')
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const ch = request ? new URL(request.url).searchParams.get('channel') : null
  const key = ch === 'beta' ? UPDATE_BETA_KEY : UPDATE_STABLE_KEY
  await kv.delete(key)
  if (ch !== 'beta') await kv.delete(UPDATE_KEY)
  return json({ ok: true })
}

interface UpdateHistoryEntry {
  id: string
  tag: string
  size: number
  sha256: string
  url: string
  created_at: string
  config: UpdateConfig
}

function historyKeyForSlot(slot: 'legacy' | 'stable' | 'beta'): string {
  if (slot === 'beta') return UPDATE_HISTORY_BETA_KEY
  return UPDATE_STABLE_HISTORY_KEY
}

function configKeyForSlot(slot: 'legacy' | 'stable' | 'beta'): string {
  if (slot === 'beta') return UPDATE_BETA_KEY
  return UPDATE_STABLE_KEY
}

async function readAllHistories(env: Env): Promise<UpdateHistoryEntry[][]> {
  return Promise.all([
    readUpdateHistory(env, UPDATE_HISTORY_KEY),
    readUpdateHistory(env, UPDATE_STABLE_HISTORY_KEY),
    readUpdateHistory(env, UPDATE_HISTORY_BETA_KEY),
  ])
}

/** 读取「Stable 有效历史」：新 Stable 历史为空时兼容读取旧 legacy 历史。 */
async function readEffectiveStableHistory(env: Env): Promise<UpdateHistoryEntry[]> {
  return readUpdateHistory(env, UPDATE_STABLE_HISTORY_KEY)
}

async function readUpdateHistory(env: Env, key = UPDATE_HISTORY_KEY): Promise<UpdateHistoryEntry[]> {
  const kv = env.ADMIN_KV
  if (!kv) return []
  const raw = await kv.get(key)
  if (!raw) return []
  try {
    const arr = JSON.parse(raw) as UpdateHistoryEntry[]
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.id === 'string' && x.config) : []
  } catch {
    return []
  }
}

/** 把上传条目的 VPS 下载地址还原成 APK_DIR 下的相对路径，用于清理旧文件。 */
function historyRelPath(entry: UpdateHistoryEntry): string {
  // url 形如 https://host/Nexio-Next/releases/<uniqDir>/<file>.apk → 取 <uniqDir>/<file>.apk
  const idx = entry.url.indexOf('/Nexio-Next/releases/')
  if (idx < 0) return ''
  const rel = entry.url.slice(idx + '/Nexio-Next/releases/'.length).split(/[?#]/)[0]
  try {
    return decodeURIComponent(rel)
  } catch {
    return ''
  }
}

/** 保留最新 UPDATE_HISTORY_MAX 条历史，把超出部分的 VPS 磁盘文件一并清理。 */
async function pruneUpdateHistory(
  env: Env,
  entries: UpdateHistoryEntry[],
  historyKey = UPDATE_HISTORY_KEY,
): Promise<UpdateHistoryEntry[]> {
  const kept = entries.slice(0, UPDATE_HISTORY_MAX)
  const evicted = entries.slice(UPDATE_HISTORY_MAX)
  // 跨槽位共享磁盘清理保护：只读「另外两个」槽位的历史（不能读自己未覆盖的旧列表，否则被淘汰项自我引用删不掉）
  const allKeys = [UPDATE_HISTORY_KEY, UPDATE_STABLE_HISTORY_KEY, UPDATE_HISTORY_BETA_KEY]
  const otherLists = await Promise.all(
    allKeys.filter((k) => k !== historyKey).map((k) => readUpdateHistory(env, k)),
  )
  const otherHistory = otherLists.flat()
  if (evicted.length > 0 && typeof process !== 'undefined' && process.versions?.node) {
    try {
      const fs = await import('node:fs/promises')
      const dir = (process.env?.APK_DIR) || '/srv/zenithliteaura/apk'
      // 仍被保留条目或另一通道历史引用的相对路径绝不删
      const keepPaths = new Set([...kept, ...otherHistory].map(historyRelPath))
      for (const old of evicted) {
        const rel = historyRelPath(old)
        if (!rel || rel.includes('..') || keepPaths.has(rel)) continue
        const abs = `${dir}/${rel}`
        try {
          await fs.unlink(abs)
          // 尝试删除已空的 tag 子目录
          const parent = abs.slice(0, abs.lastIndexOf('/'))
          await fs.rmdir(parent)
        } catch {
          /* 文件已不存在则忽略 */
        }
      }
    } catch {
      /* 非 Node 环境跳过磁盘清理 */
    }
  }
  await env.ADMIN_KV?.put(historyKey, JSON.stringify(kept))
  return kept
}

/** 根据文件名猜版本号，猜不到用日期时间生成 tag。 */
function deriveTagFromFile(fileName: string): string {
  // 先去掉 .apk 扩展名，避免预发布后缀（如 -beta.1）把 .apk 一起吃进 tag
  const stem = fileName.replace(/\.apk$/i, '')
  const m = /(\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?)/.exec(stem)
  if (m) {
    const normalized = normalizeTag(m[1])
    if (normalized) return normalized
  }
  const now = new Date()
  const y = now.getFullYear()
  const mo = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `v${y}.${mo}.${d}-${hh}${mm}`
}

/**
 * 管理端一键上传 APK：只需传文件（tag 可选），服务端自动获取下载地址、sha256、size，
 * 立即生效为当前下发版本，并写入「最近 10 条」历史列表（超出自动清理最老文件）。
 * 请求体：{ base64, tag?: "2.1.0", filename?: "xxx.apk", force?: boolean }
 */
async function adminUploadApk(request: Request, env: Env): Promise<Response> {
  if (typeof process === 'undefined' || !process.versions?.node) {
    return errorResponse(501, '当前运行环境不支持直接上传 APK 文件，请手动放置到 VPS 后填写 urls.vps 链接')
  }
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')

  const text = await request.text()
  if (new TextEncoder().encode(text).byteLength > 150 * 1024 * 1024) {
    return errorResponse(413, 'APK 文件过大（上限约 100 MB）')
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return errorResponse(400, '请求体不是合法 JSON')
  }
  if (!isObject(raw)) return errorResponse(400, '请求体必须是 JSON 对象')

  // channel 可选，缺省 stable（老客户端/老调用行为完全不变）；支持 query ?channel=beta 或 JSON 字段 channel
  const urlChannel = new URL(request.url).searchParams.get('channel')
  const rawChannel = (typeof raw.channel === 'string' ? raw.channel : urlChannel ?? '').trim().toLowerCase()
  if (rawChannel && rawChannel !== 'stable' && rawChannel !== 'beta' && rawChannel !== 'legacy' && rawChannel !== 'old') {
    return errorResponse(400, 'channel 只能是 stable、beta 或 old（老接口）')
  }
  // 不传 channel / 传 old：写老接口 UPDATE_KEY（与加 channel 参数之前完全一致）
  // 传 stable / beta：写新版双通道独立槽位，互不污染老接口
  const slot: 'legacy' | 'stable' | 'beta' =
    rawChannel === 'beta' ? 'beta' : 'stable'
  const isBetaSlot = slot === 'beta'
  let versionCode = 0
  if (raw.version_code !== undefined && raw.version_code !== null && raw.version_code !== '') {
    const vc = Number(raw.version_code)
    if (!Number.isFinite(vc) || !Number.isInteger(vc) || vc < 0) {
      return errorResponse(400, 'version_code 必须是非负整数')
    }
    versionCode = vc
  }

  const b64 = typeof raw.base64 === 'string' ? raw.base64 : ''
  if (!b64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(b64)) return errorResponse(400, '缺少有效的 base64 文件内容')

  const bytes = Uint8Array.from(atob(b64.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  if (bytes.byteLength < 1024) return errorResponse(400, '文件太小，不像是有效的 APK')
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return errorResponse(400, '文件头不是 ZIP/APK 格式（应包含 PK 头）')

  const fileName = typeof raw.filename === 'string' ? raw.filename.slice(0, 255) : 'app.apk'
  let tag: string
  if (typeof raw.tag === 'string' && raw.tag.trim()) {
    const normalized = normalizeTag(raw.tag)
    if (!normalized) return errorResponse(400, 'tag 格式无效（仅支持字母、数字、点、短横线、下划线、加号，最长 32 字符）')
    tag = normalized
  } else {
    tag = deriveTagFromFile(fileName)
  }

  // 同 tag 多次上传时加唯一后缀目录，避免浏览器/CDN 缓存旧 APK 导致下错包
  const uniqDir = `${tag}-${Date.now().toString(36)}-${randomToken(3).replace(/[^A-Za-z0-9_-]/g, 'x').toLowerCase()}`
  const cleanBase = tag.replace(/^v/, '')
  const saveFileName = `${cleanBase}.apk`

  const dir = process.env?.APK_DIR || '/srv/zenithliteaura/apk'
  const tagDir = `${dir}/${uniqDir}`
  try {
    const fs = await import('node:fs/promises')
    await fs.mkdir(tagDir, { recursive: true })
    await fs.writeFile(`${tagDir}/${saveFileName}`, bytes)
  } catch (e) {
    return errorResponse(500, `写入 VPS APK 目录失败：${e instanceof Error ? e.message : String(e)}`)
  }

  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)),
  ).map((b) => b.toString(16).padStart(2, '0')).join('')

  const origin = new URL(request.url).origin
  const url = `${origin}/Nexio-Next/releases/${uniqDir}/${saveFileName}`

  // 立即生成并生效当前下发配置（自动获取链接/sha256/size，无需管理员再手填）
  const cfg: UpdateConfig = {
    tag,
    name: `Nexio Next ${tag}`,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, UPDATE_NOTES_MAX) : '',
    force: isBetaSlot ? false : raw.force === true,
    prerelease: isBetaSlot,
    version_code: versionCode,
    sha256: digest,
    size: bytes.byteLength,
    urls: { vps: url, gitee: '', github: '', lanzou: '' },
    priority: [...UPDATE_CHANNELS],
    updated_at: new Date().toISOString(),
  }

  const entry: UpdateHistoryEntry = {
    id: `apk_${randomToken(8)}`,
    tag,
    size: bytes.byteLength,
    sha256: digest,
    url,
    created_at: cfg.updated_at,
    config: cfg,
  }

  const cfgKey = configKeyForSlot(slot)
  const historyKey = historyKeyForSlot(slot)
  const history = await readUpdateHistory(env, historyKey)
  const nextHistory = await pruneUpdateHistory(env, [entry, ...history], historyKey)
  await kv.put(cfgKey, JSON.stringify(cfg))

  return json({
    ok: true,
    channel: isBetaSlot ? 'beta' : slot,
    active: cfg,
    item: entry,
    history: nextHistory,
  })
}

/** 切换当前下发版本到历史记录中的某一条（beta 历史写 Beta 槽位，stable 历史写 Stable 槽位，互不污染）。 */
async function adminActivateUpdate(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 16 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw) || typeof raw.id !== 'string') return errorResponse(400, '缺少 id')

  const requestedChannel = raw.old === true ? 'old' : typeof raw.channel === 'string' ? raw.channel.trim().toLowerCase() : ''
  let slot: 'legacy' | 'stable' | 'beta' | null =
    requestedChannel === 'beta' ? 'beta' : null
  if (!slot) {
    const stableHist = await readEffectiveStableHistory(env)
    if (stableHist.some((x) => x.id === raw.id)) slot = 'stable'
    else {
      const betaHist = await readUpdateHistory(env, UPDATE_HISTORY_BETA_KEY)
      if (betaHist.some((x) => x.id === raw.id)) slot = 'beta'
    }
  }
  if (!slot) return errorResponse(404, '历史记录不存在或已超出 10 条被清理')

  const historyKey = historyKeyForSlot(slot)
  const history = slot === 'beta' ? await readUpdateHistory(env, historyKey) : await readEffectiveStableHistory(env)
  const found = history.find((x) => x.id === raw.id)
  if (!found) return errorResponse(404, '历史记录不存在或已超出 10 条被清理')

  const cfg: UpdateConfig = {
    ...found.config,
    prerelease: slot === 'beta' ? true : false,
    ...(slot === 'beta' ? { force: false } : {}),
    version_code: Number(found.config.version_code) > 0 ? Number(found.config.version_code) : 0,
    updated_at: new Date().toISOString(),
  }
  await kv.put(configKeyForSlot(slot), JSON.stringify(cfg))
  if (slot === 'stable') await kv.put(UPDATE_HISTORY_KEY, JSON.stringify(history))
  // 历史始终按上传时间倒序；切换只改变当前下发版本，不打乱「最近 10 条」的淘汰顺序
  return json({ ok: true, channel: slot, active: cfg, history })
}

/** 删除指定历史 APK 记录（只清理对应通道的配置；若它是另一通道 active 引用的文件，绝不删文件）。 */
async function adminDeleteUpdateHistoryItem(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 16 * 1024)
  if (raw instanceof Response) return raw
  if (!isObject(raw) || typeof raw.id !== 'string') return errorResponse(400, '缺少 id')

  const requestedChannel = raw.old === true ? 'old' : typeof raw.channel === 'string' ? raw.channel.trim().toLowerCase() : ''
  let slot: 'legacy' | 'stable' | 'beta' | null =
    requestedChannel === 'beta' ? 'beta' : null
  if (!slot) {
    const stableHist = await readEffectiveStableHistory(env)
    if (stableHist.some((x) => x.id === raw.id)) slot = 'stable'
    else {
      const betaHist = await readUpdateHistory(env, UPDATE_HISTORY_BETA_KEY)
      if (betaHist.some((x) => x.id === raw.id)) slot = 'beta'
    }
  }
  if (!slot) return errorResponse(404, '记录不存在')

  const historyKey = historyKeyForSlot(slot)
  const history = slot === 'beta' ? await readUpdateHistory(env, historyKey) : await readEffectiveStableHistory(env)
  const target = history.find((x) => x.id === raw.id)
  if (!target) return errorResponse(404, '记录不存在')

  const next = history.filter((x) => x.id !== target.id)
  await kv.put(historyKey, JSON.stringify(next))

  const current = await readStoredUpdate(env, configKeyForSlot(slot))
  let clearedActive = false
  if (current && current.urls.vps === target.url) {
    await kv.delete(configKeyForSlot(slot))
    clearedActive = true
  }

  // 只有没有任何历史引用时才删除磁盘文件；active 槽位若仍指向同一文件也不删
  if (typeof process !== 'undefined' && process.versions?.node) {
    try {
      const rel = historyRelPath(target)
      const allHist = (await readAllHistories(env)).flat()
      const otherActives = await Promise.all([
        readStoredUpdate(env, UPDATE_KEY),
        readStoredUpdate(env, UPDATE_STABLE_KEY),
        readStoredUpdate(env, UPDATE_BETA_KEY),
      ])
      const stillUsed =
        next.some((x) => historyRelPath(x) === rel) ||
        allHist.some((x) => historyRelPath(x) === rel) ||
        otherActives.some((cfg) => Boolean(cfg && historyRelPath({ url: cfg.urls.vps } as UpdateHistoryEntry) === rel))
      if (rel && !rel.includes('..') && !stillUsed) {
        const fs = await import('node:fs/promises')
        const dir = process.env?.APK_DIR || '/srv/zenithliteaura/apk'
        const abs = `${dir}/${rel}`
        await fs.unlink(abs).catch(() => {})
        await fs.rmdir(abs.slice(0, abs.lastIndexOf('/'))).catch(() => {})
      }
    } catch { /* ignore */ }
  }
  return json({ ok: true, clearedActive })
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
  // 每次 active 上报单独存一条（追加，不覆盖）；汇总时再按「设备 + 日期」去重算 DAU。
  const eventId = `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const activeKey = `${STATS_ACTIVE_PREFIX}${date}:${deviceHash}:${eventId}`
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
  try {
    await kv.put(activeKey, JSON.stringify(record))
  } catch (error) {
    if (error instanceof Error && error.message === 'KV_STORAGE_LIMIT_1GB') {
      return errorResponse(507, '统计存储空间已满')
    }
    throw error
  }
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
    recordedAt: string
    platform: StatsPlatform
    version: string
    deviceModel: string
    brand: string
    manufacturer: string
    androidVersion: string
    sdkLevel: number
  }
  const latestByDevice = new Map<string, ActiveDeviceInfo>()
  type RecentActive = {
    device_hash: string
    date: string
    recorded_at: string
    app_version: string
    device_model: string
    platform: StatsPlatform
  }
  const recentActive: RecentActive[] = []
  for (const key of activeKeys) {
    const rest = key.slice(STATS_ACTIVE_PREFIX.length)
    const sep = rest.indexOf(':')
    if (sep <= 0) continue
    const date = rest.slice(0, sep)
    const hashAndEvent = rest.slice(sep + 1)
    const hashSep = hashAndEvent.indexOf(':')
    // 兼容旧格式 `date:hash` 与新格式 `date:hash:eventId`
    const hash = hashSep > 0 ? hashAndEvent.slice(0, hashSep) : hashAndEvent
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
    let recordedAt = ''
    if (raw) {
      try {
        const record = JSON.parse(raw) as Partial<StatsActiveRecord>
        if (typeof record.recorded_at === 'string') recordedAt = record.recorded_at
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
    const prevTime = prev ? (prev.recordedAt || `${prev.date}T00:00:00.000Z`) : ''
    if (!prev || recordedAt > prevTime || (recordedAt === prevTime && date > prev.date)) {
      latestByDevice.set(hash, { date, recordedAt, platform, version, deviceModel, brand, manufacturer, androidVersion, sdkLevel })
    }
  }

  for (const key of activeKeys) {
    const rest = key.slice(STATS_ACTIVE_PREFIX.length)
    const sep = rest.indexOf(':')
    if (sep <= 0) continue
    const date = rest.slice(0, sep)
    const hashAndEvent = rest.slice(sep + 1)
    const hashSep = hashAndEvent.indexOf(':')
    const hash = hashSep > 0 ? hashAndEvent.slice(0, hashSep) : hashAndEvent
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !hash) continue
    const raw = await kv.get(key)
    if (!raw) continue
    let record: Partial<StatsActiveRecord>
    try {
      record = JSON.parse(raw) as Partial<StatsActiveRecord>
    } catch {
      continue
    }
    const recordedAt = typeof record.recorded_at === 'string' ? record.recorded_at : ''
    const install = installMeta.get(hash)
    const platform = typeof record.platform === 'string' && STATS_PLATFORM_SET.has(record.platform)
      ? record.platform as StatsPlatform
      : install?.platform ?? 'desktop'
    const version = typeof record.app_version === 'string' && record.app_version
      ? record.app_version
      : install?.app_version || 'unknown'
    const deviceModel = typeof record.device_model === 'string' && record.device_model
      ? record.device_model
      : install?.device_model || 'unknown'
    recentActive.push({
      device_hash: hash.slice(0, 10),
      date,
      recorded_at: recordedAt,
      app_version: version,
      device_model: deviceModel,
      platform,
    })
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
  // 每次 active 上报一条，按服务端收到时间倒序，供后台展示最近活跃
  recentActive.sort((a, b) => (b.recorded_at || b.date).localeCompare(a.recorded_at || a.date))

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
    recent_active: recentActive.slice(0, 20),
  })
}

/* ------------------------------ 管理端（复用站点后台会话） ------------------------------ */

async function adminRecords(env: Env, kind: string, origin = 'https://zenithliteaura.site'): Promise<JsonObject[]> {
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
        const msgs = normalizeMessagesForOutput(record as unknown as FeedbackRecord, origin)
        rows.push({
          ...record,
          status,
          status_label: statusLabel(status, type),
          messages: msgs,
          files: collectFeedbackFiles(msgs),
        })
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
  return json({ records: await adminRecords(env, kind, requestPublicOrigin(request)) })
}

async function adminFeedbackUpdate(request: Request, env: Env): Promise<Response> {
  const kv = env.ADMIN_KV
  if (!kv) return errorResponse(503, '服务未配置')
  const raw = await readJsonBody(request, 256 * 1024)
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
  const hasReply = raw.reply !== undefined && typeof raw.reply === 'string' && raw.reply.trim().length > 0
  if (raw.reply !== undefined && typeof raw.reply !== 'string') return errorResponse(400, 'reply 必须是字符串')
  if (raw.files !== undefined && !Array.isArray(raw.files)) return errorResponse(400, 'files 必须是数组')
  const replyText = typeof raw.reply === 'string' ? raw.reply.trim() : ''
  if (replyText.length > 2000) return errorResponse(400, '回复正文不能超过 2000 个字')
  const hasFilesInput = Array.isArray(raw.files) && raw.files.length > 0
  // 注意：只在明确传了 status_note 字段且非空时更新原 status_note（避免老前端传空串清掉已有回复）
  const hasStatusNoteField = typeof raw.status_note === 'string' && raw.status_note.trim().length > 0
  if (typeof raw.status_note === 'string' && raw.status_note.trim().length > 2000) {
    return errorResponse(400, 'status_note 不能超过 2000 个字')
  }
  const note = typeof raw.status_note === 'string' ? raw.status_note.trim() : ''
  const version = asString(raw.version, 40)
  if (raw.summary !== undefined && typeof raw.summary !== 'string') return errorResponse(400, '摘要格式不正确')
  if (typeof raw.summary === 'string' && raw.summary.trim().length > 300) return errorResponse(400, '摘要不能超过 300 个字')
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : undefined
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
  if (summary !== undefined) record.summary = summary
  record.roadmap = roadmap

  const origin = requestPublicOrigin(request)
  const currentMessages = normalizeMessagesForOutput(record, origin)
  if (hasReply || hasFilesInput) {
    // 官方回复（可能附带附件）
    const attached = hasFilesInput
      ? await attachFilesForFeedback(kv, raw.files, 'admin', record.id, collectFeedbackFiles(currentMessages), origin)
      : { files: [] as FeedbackFileMeta[] }
    if (attached instanceof Response) return attached
    if (!hasReply && attached.files.length === 0) {
      // 附件为空且无 reply：不追加空消息
    } else {
      const replyMsg: FeedbackMessage = {
        id: `msg_${randomToken(10)}`,
        role: 'official',
        text: hasReply ? replyText : '',
        files: attached.files,
        created_at: new Date().toISOString(),
      }
      record.messages = [...currentMessages, replyMsg]
      record.files = collectFeedbackFiles(record.messages)
      if (replyMsg.text) record.status_note = replyMsg.text
      record.pending_user_reply = false
    }
  } else if (hasStatusNoteField) {
    // 兼容老后台只改 status_note：若非空且与最后一条 official 文本不同则追加一条 official
    const lastOfficial = [...currentMessages].reverse().find((m) => m.role === 'official')
    if (!lastOfficial || lastOfficial.text !== note) {
      const replyMsg: FeedbackMessage = {
        id: `msg_${randomToken(10)}`,
        role: 'official',
        text: note,
        files: [],
        created_at: new Date().toISOString(),
      }
      record.messages = [...currentMessages, replyMsg]
      record.files = collectFeedbackFiles(record.messages)
      record.pending_user_reply = false
    }
    record.status_note = note
  }
  record.updated_at = nowIso()
  await kv.put(key, JSON.stringify(record))
  if (record.roadmap) await addIndex(kv, 'nexio-next:roadmap', id)
  else await removeIndex(kv, 'nexio-next:roadmap', id)
  record.pending_user_reply = record.pending_user_reply === true
  const full = feedbackPublic(record, true, origin)
  record.messages = full.messages as FeedbackMessage[]
  record.files = full.files as FeedbackFileMeta[]
  return json({ ok: true, record: { ...record, ...full, device_id: record.device_id } })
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
  await cleanupFeedbackFiles(kv, id)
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
  if (subroute === 'update') {
    if (method === 'GET') return adminGetUpdate(env, request)
    if (method === 'POST') return adminSaveUpdate(request, env)
    if (method === 'DELETE') return adminDeleteUpdate(request, env)
    return errorResponse(405, '方法不允许')
  }
  if (subroute === 'update/upload-apk') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminUploadApk(request, env)
  }
  if (subroute === 'update/beta') {
    const betaKv = env.ADMIN_KV
    if (method === 'GET') {
      const cfg = await readStoredUpdate(env, UPDATE_BETA_KEY)
      return json({ update: cfg ? withVersionCode(cfg) : null })
    }
    if (method === 'POST') {
      const parsed = await readJsonBody(request, 64 * 1024)
      if (parsed instanceof Response) return parsed
      if (!isObject(parsed)) return errorResponse(400, '请求体必须是 JSON 对象')
      const body = { ...parsed, prerelease: true, force: false }
      const prev = await readStoredUpdate(env, UPDATE_BETA_KEY)
      const next = parseUpdateConfig(body, prev)
      if (typeof next === 'string') return errorResponse(400, next)
      if (!betaKv) return errorResponse(503, '服务未配置')
      await betaKv.put(UPDATE_BETA_KEY, JSON.stringify(next))
      return json({ ok: true, channel: 'beta', update: next })
    }
    if (method === 'DELETE') {
      if (!betaKv) return errorResponse(503, '服务未配置')
      await betaKv.delete(UPDATE_BETA_KEY)
      return json({ ok: true, clearedActive: true, channel: 'beta' })
    }
    return errorResponse(405, '方法不允许')
  }
  if (subroute === 'update/beta/history') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return json({ history: await readUpdateHistory(env, UPDATE_HISTORY_BETA_KEY) })
  }
  if (subroute === 'update/stable/history') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return json({ history: await readEffectiveStableHistory(env) })
  }
  if (subroute === 'update/activate') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminActivateUpdate(request, env)
  }
  if (subroute === 'update/history') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return json({ history: await readEffectiveStableHistory(env) })
  }
  if (subroute === 'update/history/delete') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminDeleteUpdateHistoryItem(request, env)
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
  if (subroute === 'feedback/upload') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return uploadFeedbackFile(request, env)
  }
  if (subroute === 'feedback/update') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return adminFeedbackUpdate(request, env)
  }
  if (subroute === 'feedback/read') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    const raw = await readJsonBody(request, 16 * 1024)
    if (raw instanceof Response) return raw
    const fid = isObject(raw) ? asString(raw.id, 80) : ''
    const kv = env.ADMIN_KV
    if (!fid || !kv) return errorResponse(400, '缺少反馈编号')
    const key = `nexio-next:fb:${fid}`
    const stored = await kv.get(key)
    if (!stored) return errorResponse(404, '反馈不存在')
    try {
      const record = JSON.parse(stored) as FeedbackRecord
      if (record.pending_user_reply) {
        record.pending_user_reply = false
        await kv.put(key, JSON.stringify(record))
      }
      return json({ ok: true, pending_user_reply: false })
    } catch {
      return errorResponse(500, '反馈记录损坏')
    }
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
  if (route === '/feedback/upload') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return uploadFeedbackFile(request, env)
  }
  if (route === '/feedback/upload-raw') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return uploadFeedbackFileRaw(request, env)
  }
  if (route === '/feedback/upload-part') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return uploadFeedbackPart(request, env)
  }
  if (route === '/feedback/upload-complete') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return completeFeedbackParts(request, env)
  }
  if (route === '/feedback/upload-progress') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    const progressId = new URL(request.url).searchParams.get('id') || ''
    return getUploadProgress(progressId)
  }
  if (route.startsWith('/feedback/file/')) {
    if (method !== 'GET' && method !== 'HEAD') return errorResponse(405, '方法不允许')
    const fileId = route.slice('/feedback/file/'.length).replace(/\/+$/, '')
    return downloadFeedbackFile(request, env, fileId)
  }
  if (route === '/feedback/reply') {
    if (method !== 'POST') return errorResponse(405, '方法不允许')
    return replyFeedback(request, env)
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
  if (route === '/update') {
    if (method === 'GET') return getPublicUpdate(env)
    return errorResponse(405, '方法不允许')
  }
  if (route === '/update/channel/stable' || route === '/update/channel/beta') {
    if (method !== 'GET') return errorResponse(405, '方法不允许')
    return getPublicChannelUpdate(env, route.endsWith('/beta') ? 'beta' : 'stable')
  }
  if (route === '/update/history') {
    if (method !== 'GET') {
      return json({ error: '方法不允许' }, 405, { ...PUBLIC_UPDATE_HISTORY_CORS, allow: 'GET' })
    }
    return getPublicUpdateHistory(request, env)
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
