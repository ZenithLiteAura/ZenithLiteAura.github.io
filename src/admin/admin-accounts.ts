import type { KvStore } from '../server-shared.ts'

/**
 * 后台额外管理员账户与 API Token 的存储格式。
 *
 * 主管理员仍由环境变量 ADMIN_USERNAME / ADMIN_PASSWORD 提供（角色 full）；
 * 额外账户和 Token 存在 KV，密码用 PBKDF2-SHA256 加盐哈希，Token 只存 SHA-256。
 * 这套模块同时给 Worker / Node 宿主登录校验和运维 CLI 使用。
 */

export type AdminRole = 'full' | 'apk'

export interface AdminIdentity {
  username: string
  role: AdminRole
}

export interface StoredAdminAccount {
  username: string
  role: AdminRole
  password_hash: string
  created_at: string
  updated_at: string
}

export interface StoredApiToken {
  id: string
  name: string
  role: AdminRole
  token_sha256: string
  created_at: string
  updated_at: string
}

export const ADMIN_ACCOUNTS_KEY = 'admin:accounts'
export const ADMIN_TOKENS_KEY = 'admin:api-tokens'
export const ADMIN_TOKEN_PREFIX = 'zla_pat_'
const PBKDF2_ITERATIONS = 210_000
const encoder = new TextEncoder()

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

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i]
  return diff === 0
}

export function isAdminRole(value: unknown): value is AdminRole {
  return value === 'full' || value === 'apk'
}

export function normalizeAdminUsername(value: string): string | null {
  const username = value.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(username)) return null
  return username
}

export async function hashAdminPassword(password: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    material,
    256,
  )
  return `pbkdf2-sha256$${iterations}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`
}

export async function verifyAdminPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 10_000_000) return false
  let salt: Uint8Array
  let expected: Uint8Array
  try {
    salt = fromBase64Url(parts[2])
    expected = fromBase64Url(parts[3])
  } catch {
    return false
  }
  if (salt.length < 8 || expected.length !== 32) return false
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    material,
    256,
  ))
  return equalBytes(bits, expected)
}

export async function hashApiToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token) as unknown as BufferSource))
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function generateApiToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return ADMIN_TOKEN_PREFIX + toBase64Url(bytes)
}

export async function readAdminAccounts(kv: KvStore): Promise<StoredAdminAccount[]> {
  const raw = await kv.get(ADMIN_ACCOUNTS_KEY)
  if (!raw) return []
  try {
    const data = JSON.parse(raw) as unknown
    if (!Array.isArray(data)) return []
    return data.filter((item): item is StoredAdminAccount => {
      if (!item || typeof item !== 'object') return false
      const row = item as Record<string, unknown>
      return typeof row.username === 'string' && typeof row.password_hash === 'string' && isAdminRole(row.role)
    })
  } catch {
    return []
  }
}

export async function writeAdminAccounts(kv: KvStore, accounts: StoredAdminAccount[]): Promise<void> {
  await kv.put(ADMIN_ACCOUNTS_KEY, JSON.stringify(accounts))
}

export async function readApiTokens(kv: KvStore): Promise<StoredApiToken[]> {
  const raw = await kv.get(ADMIN_TOKENS_KEY)
  if (!raw) return []
  try {
    const data = JSON.parse(raw) as unknown
    if (!Array.isArray(data)) return []
    return data.filter((item): item is StoredApiToken => {
      if (!item || typeof item !== 'object') return false
      const row = item as Record<string, unknown>
      return typeof row.id === 'string' && typeof row.name === 'string' &&
        typeof row.token_sha256 === 'string' && isAdminRole(row.role)
    })
  } catch {
    return []
  }
}

export async function writeApiTokens(kv: KvStore, tokens: StoredApiToken[]): Promise<void> {
  await kv.put(ADMIN_TOKENS_KEY, JSON.stringify(tokens))
}
