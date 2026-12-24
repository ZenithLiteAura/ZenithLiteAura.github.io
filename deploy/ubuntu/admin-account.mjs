#!/usr/bin/env node
/**
 * 管理后台额外管理员账户 / API Token 的运维 CLI（Node 24，直接读写 SQLite KV）。
 *
 * 用法（VPS 上以 zenithliteaura 用户运行）：
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs list
 *   printf '%s\n' '强密码' | sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs add apk_agent --role apk
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs passwd apk_agent
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs remove apk_agent
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs token-create apk-agent-upload --role apk
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs token-list
 *   sudo -u zenithliteaura node deploy/ubuntu/admin-account.mjs token-revoke apk-agent-upload
 *
 * 密码可通过 stdin 或环境变量 ADMIN_NEW_PASSWORD 传入；账户密码使用 PBKDF2-SHA256 加盐哈希，
 * API Token 只在创建时显示一次，KV 中只保存 SHA-256。
 */
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { SqliteKv } from './sqlite-kv.mjs'
import {
  ADMIN_TOKEN_PREFIX,
  generateApiToken,
  hashAdminPassword,
  hashApiToken,
  isAdminRole,
  normalizeAdminUsername,
  readAdminAccounts,
  readApiTokens,
  writeAdminAccounts,
  writeApiTokens,
} from '../../src/admin/admin-accounts.ts'

const DB_PATH = process.env.DB_PATH || '/var/lib/zenithliteaura/kv.sqlite'
const kv = new SqliteKv(DB_PATH)

function fail(message) {
  console.error(`ERROR: ${message}`)
  process.exitCode = 1
}

function parseOptions(argv) {
  const positional = []
  const options = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--role') {
      options.role = argv[i + 1]
      i += 1
    } else if (arg.startsWith('--')) {
      options[arg.slice(2)] = true
    } else {
      positional.push(arg)
    }
  }
  return { positional, options }
}

async function readPassword() {
  let raw = ''
  if (typeof process.env.ADMIN_NEW_PASSWORD === 'string') {
    raw = process.env.ADMIN_NEW_PASSWORD
  } else {
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    raw = Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? ''
  }
  const password = raw.trim()
  if (password.length < 12) throw new Error('密码至少 12 个字符')
  if (password.length > 256) throw new Error('密码过长')
  return password
}

function randomId() {
  return 'tok_' + randomBytes(8).toString('base64url')
}

async function commandList() {
  const accounts = await readAdminAccounts(kv)
  const tokens = await readApiTokens(kv)
  console.log('Accounts (env primary admin is separate and always available):')
  if (accounts.length === 0) console.log('  (none)')
  for (const account of accounts) {
    console.log(`  ${account.username}\trole=${account.role}\tcreated=${account.created_at}\tupdated=${account.updated_at}`)
  }
  console.log('API Tokens (hash only, plaintext is never stored):')
  if (tokens.length === 0) console.log('  (none)')
  for (const token of tokens) {
    console.log(`  id=${token.id}\tname=${token.name}\trole=${token.role}\tcreated=${token.created_at}`)
  }
}

async function commandAdd(usernameArg, roleArg) {
  const username = normalizeAdminUsername(usernameArg || '')
  if (!username) throw new Error('用户名需为 1-64 位字母/数字/点/下划线/短横线，且以字母或数字开头')
  const role = roleArg || 'full'
  if (!isAdminRole(role)) throw new Error('角色只能是 full 或 apk')
  const accounts = await readAdminAccounts(kv)
  if (accounts.some((account) => account.username === username)) throw new Error(`账户已存在：${username}`)
  const password = await readPassword()
  const passwordHash = await hashAdminPassword(password)
  const now = new Date().toISOString()
  accounts.push({ username, role, password_hash: passwordHash, created_at: now, updated_at: now })
  await writeAdminAccounts(kv, accounts)
  console.log(`OK account ${username} role=${role}`)
}

async function commandPasswd(usernameArg) {
  const accounts = await readAdminAccounts(kv)
  const target = accounts.find((account) => account.username === usernameArg)
  if (!target) throw new Error(`账户不存在：${usernameArg || ''}`)
  target.password_hash = await hashAdminPassword(await readPassword())
  target.updated_at = new Date().toISOString()
  await writeAdminAccounts(kv, accounts)
  console.log(`OK password updated for ${target.username}`)
}

async function commandRole(usernameArg, roleArg) {
  if (!isAdminRole(roleArg)) throw new Error('角色只能是 full 或 apk')
  const accounts = await readAdminAccounts(kv)
  const target = accounts.find((account) => account.username === usernameArg)
  if (!target) throw new Error(`账户不存在：${usernameArg || ''}`)
  target.role = roleArg
  target.updated_at = new Date().toISOString()
  await writeAdminAccounts(kv, accounts)
  console.log(`OK role ${target.username} -> ${roleArg}`)
}

async function commandRemove(usernameArg) {
  const accounts = await readAdminAccounts(kv)
  const next = accounts.filter((account) => account.username !== usernameArg)
  if (next.length === accounts.length) throw new Error(`账户不存在：${usernameArg || ''}`)
  await writeAdminAccounts(kv, next)
  console.log(`OK account removed ${usernameArg}`)
}

async function commandTokenCreate(nameArg, roleArg) {
  const name = normalizeAdminUsername(nameArg || '')
  if (!name) throw new Error('Token 名称需为 1-64 位字母/数字/点/下划线/短横线，且以字母或数字开头')
  const role = roleArg || 'apk'
  if (!isAdminRole(role)) throw new Error('角色只能是 full 或 apk')
  const tokens = await readApiTokens(kv)
  const token = generateApiToken()
  const now = new Date().toISOString()
  const record = {
    id: randomId(),
    name,
    role,
    token_sha256: await hashApiToken(token),
    created_at: now,
    updated_at: now,
  }
  tokens.push(record)
  await writeApiTokens(kv, tokens)
  console.log(JSON.stringify({
    ok: true,
    id: record.id,
    name: record.name,
    role: record.role,
    token,
    warning: 'Token 仅本次显示，请立即保存；KV 只存哈希。',
  }))
}

async function commandTokenList() {
  const tokens = await readApiTokens(kv)
  if (tokens.length === 0) {
    console.log('(no API tokens)')
    return
  }
  for (const token of tokens) {
    console.log(`id=${token.id}\tname=${token.name}\trole=${token.role}\tcreated=${token.created_at}`)
  }
}

async function commandTokenRevoke(idOrName) {
  const tokens = await readApiTokens(kv)
  const next = tokens.filter((token) => token.id !== idOrName && token.name !== idOrName)
  if (next.length === tokens.length) throw new Error(`Token 不存在：${idOrName || ''}`)
  await writeApiTokens(kv, next)
  console.log(`OK token revoked ${idOrName}`)
}

async function main() {
  const { positional, options } = parseOptions(process.argv.slice(2))
  const [command, ...rest] = positional
  switch (command) {
    case 'list':
      await commandList()
      break
    case 'add':
      await commandAdd(rest[0], options.role)
      break
    case 'passwd':
      await commandPasswd(rest[0])
      break
    case 'role':
      await commandRole(rest[0], rest[1])
      break
    case 'remove':
      await commandRemove(rest[0])
      break
    case 'token-create':
      await commandTokenCreate(rest[0], options.role)
      break
    case 'token-list':
      await commandTokenList()
      break
    case 'token-revoke':
      await commandTokenRevoke(rest[0])
      break
    case 'help':
    case undefined:
      console.log('用法: admin-account.mjs <list|add|passwd|role|remove|token-create|token-list|token-revoke> [参数]')
      console.log(`DB_PATH=${resolve(DB_PATH)}；API Token 前缀 ${ADMIN_TOKEN_PREFIX}`)
      break
    default:
      throw new Error(`未知命令：${command}`)
  }
}

try {
  await main()
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
} finally {
  kv.close()
}
