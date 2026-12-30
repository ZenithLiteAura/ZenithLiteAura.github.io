/**
 * 迁移自检：在 Node + SQLite 宿主上跑完整业务闭环，确认与 Cloudflare Worker 行为一致。
 *
 * 用法（VPS 上部署完、或本机验证时）：
 *   BASE_URL=http://127.0.0.1:8787 \
 *   CAP_SECRET=... ADMIN_PASSWORD=... ADMIN_USERNAME=admin \
 *   node deploy/ubuntu/selftest.mjs
 *
 * 只读线上环境时加 SKIP_WRITE=1（跳过会写入数据的用例）。
 *
 * 覆盖：Cap 验证码求解 + 一次性凭证、后台登录与限流、会话、内容覆盖读写、
 * 启动公告、receivetext、Nexio 匿名统计、反馈全流程、分享口令、Nezo 统计、
 * 鉴权与同源校验、静态资源（ETag/304/目录索引/路径穿越）、XFF 透传。
 */

import { createDecipheriv, createHash, createHmac } from 'node:crypto'

const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '')
const SECRET = process.env.CAP_SECRET || ''
const PASSWORD = process.env.ADMIN_PASSWORD || ''
const USERNAME = process.env.ADMIN_USERNAME || 'admin'
const SKIP_WRITE = process.env.SKIP_WRITE === '1'

let pass = 0
let fail = 0
const check = (name, ok, detail = '') => {
  if (ok) {
    pass += 1
    console.log('PASS', name)
  } else {
    fail += 1
    console.log('FAIL', name, String(detail).slice(0, 240))
  }
}
const readJson = async (response) => {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
const call = (path, init = {}) => fetch(BASE + path, init)
const post = (path, body, headers = {}) =>
  call(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

/* ------------------------------ Cap 求解器 ------------------------------ */
// capjs-core 的 package exports 不暴露 src/ 子路径，所以这里按它 index.js / prng.js /
// crypto.js 的公开校验逻辑内联等价实现：
//   salt   = prng(fnv1aResume(fnv1aResume(fnv1a(token), i+1), 'd') 派生的种子, size)
//   target = prng(fnv1aResume(saltSeed, 'd'), difficulty)
//   校验   = sha256(salt + n) 的前 difficulty 个十六进制位必须等于 target
function fnv1a(str) {
  let hash = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)
  }
  return hash >>> 0
}
function fnv1aResume(state, str) {
  let h = state
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)
  }
  return h >>> 0
}
function prngFromHash(initialHash, length) {
  let state = initialHash
  let result = ''
  while (result.length < length) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    result += state.toString(16).padStart(8, '0')
  }
  return result.substring(0, length)
}

/**
 * 解开 challenge token 里的 instrumentation 元数据。
 * 与 capjs-core 的 encryptGcm/decryptGcm 对齐：
 *   key = HMAC-SHA256(secret, 'cap:enc-v1')，blob = base64url(iv[12] + tag[16] + ciphertext)
 */
function decryptInstruction(blob, secret) {
  const raw = Buffer.from(blob, 'base64url')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const data = raw.subarray(28)
  const key = createHmac('sha256', secret).update('cap:enc-v1').digest()
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'))
}

// 与客户端 cap-widget 的工作量证明等价。
function solve(token, c, size, difficulty) {
  const solutions = new Array(c)
  const tokenFnv = fnv1a(token)
  for (let i = 0; i < c; i += 1) {
    const saltSeed = fnv1aResume(tokenFnv, String(i + 1))
    const targetSeed = fnv1aResume(saltSeed, 'd')
    const salt = prngFromHash(saltSeed, size)
    const target = prngFromHash(targetSeed, difficulty)
    const fullBytes = Math.floor(difficulty / 2)
    const want = Buffer.from(target.slice(0, fullBytes * 2), 'hex')
    const nibble = difficulty % 2 ? parseInt(target[difficulty - 1], 16) : null
    for (let n = 0; n < 2 ** 31; n += 1) {
      const hash = createHash('sha256').update(salt + n).digest()
      if (nibble === null) {
        if (hash.subarray(0, fullBytes).equals(want)) {
          solutions[i] = n
          break
        }
      } else if (hash.subarray(0, fullBytes).equals(want) && hash[fullBytes] >> 4 === nibble) {
        solutions[i] = n
        break
      }
    }
    if (solutions[i] === undefined) throw new Error(`cap solve timeout at ${i}`)
  }
  return solutions
}

const decodeJwtPayload = (token) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))

/** 走完「challenge → 求解 → redeem」，返回一次性凭证。 */
async function solveCap(scope = 'admin') {
  const challenge = await readJson(await post(`/admin/api/cap/challenge`, {}))
  const { c, s, d } = challenge.challenge
  const solutions = solve(challenge.token, c, s, d)
  const payload = decodeJwtPayload(challenge.token)
  // 旧格式挑战可能带 ei（加密仪表化元数据）；CAP_E2E_TEST=1 的离线自检挑战不带仪表化。
  let instr
  if (payload.ei) {
    const meta = decryptInstruction(payload.ei, SECRET)
    const state = {}
    meta.vars.forEach((name, index) => {
      state[name] = meta.expectedVals[index]
    })
    instr = { i: meta.id, state }
  }
  const redeemed = await readJson(
    await post('/admin/api/cap/redeem', {
      token: challenge.token,
      solutions,
      ...(instr ? { instr } : {}),
    }),
  )
  return { challenge, redeemed, scope }
}

/* ------------------------------ 用例 ------------------------------ */

async function main() {
  // 0) 环境与健康检查
  const health = await readJson(await call('/healthz'))
  check('healthz', health?.ok === true, JSON.stringify(health))
  if (!SECRET || !PASSWORD) {
    console.log('\n缺少 CAP_SECRET / ADMIN_PASSWORD，后续登录相关用例跳过')
  }

  // 1) 公开只读接口
  let body = await readJson(await call('/content.json'))
  check('content.json 可读', typeof body === 'object' && body !== null && 'updatedAt' in body, JSON.stringify(body))
  body = await readJson(await call('/Nexio-Next/api/notice'))
  check('notice 公开可读', typeof body?.id === 'string', JSON.stringify(body))
  body = await readJson(await call('/api/stats/summary'))
  check('nezo summary 公开可读', body?.ok === true && typeof body.totalInstalls === 'number', JSON.stringify(body))
  let response = await call('/Nexio-Next/api/receivetext')
  check('receivetext 仅 POST', response.status === 405, response.status)
  response = await call('/Nexio-Next/api/appreciations')
  check('未实现接口 404', response.status === 404, response.status)
  response = await call('/nope-404')
  check('未知路径 404 text/plain', response.status === 404 && (response.headers.get('content-type') || '').includes('text/plain'), response.status)

  // 2) 静态资源
  const index = await call('/projects/stats/')
  check('目录索引返回 HTML', index.status === 200 && (index.headers.get('content-type') || '').includes('text/html'), index.status)
  const html = await index.text()
  const assetMatch = html.match(/\/assets\/stats-[^"]+\.js/)
  if (assetMatch) {
    const asset = await call(assetMatch[0])
    const etag = asset.headers.get('etag')
    check('带哈希资源长缓存', asset.status === 200 && /immutable/.test(asset.headers.get('cache-control') || '') && !!etag, asset.headers.get('cache-control'))
    const cached = await fetch(BASE + assetMatch[0], { headers: { 'if-none-match': etag } })
    check('If-None-Match → 304', cached.status === 304, cached.status)
  } else {
    check('解析到带哈希资源', false, html.slice(0, 120))
  }
  response = await call('/..%2f..%2fpackage.json')
  check('路径穿越被拦截', response.status === 404, response.status)
  response = await call('/assets/does-not-exist.js')
  check('缺失资源 404', response.status === 404, response.status)

  if (!SECRET || !PASSWORD) {
    console.log(`\nSUMMARY ${pass} passed, ${fail} failed（登录相关用例已跳过）`)
    process.exitCode = fail ? 1 : 0
    return
  }

  // 3) Cap + 登录 + 一次性凭证
  const cap = await solveCap('admin')
  check('cap/redeem 签发凭证', cap.redeemed?.success === true && !!cap.redeemed.token, JSON.stringify(cap.redeemed))
  const login = await post('/admin/api/login', { username: USERNAME, password: PASSWORD, capToken: cap.redeemed?.token }, { origin: BASE })
  const cookie = (login.headers.getSetCookie?.() ?? []).map((item) => item.split(';')[0]).join('; ')
  check('登录成功并下发 HttpOnly 会话', login.status === 200 && cookie.includes('admin_session='), login.status + ' ' + (await login.clone().text()).slice(0, 120))
  const authHeaders = { cookie, origin: BASE, 'content-type': 'application/json' }

  const replay = await post('/admin/api/login', { username: USERNAME, password: PASSWORD, capToken: cap.redeemed?.token }, { origin: BASE })
  check('Cap 凭证一次性（重放 401）', replay.status === 401, replay.status)

  body = await readJson(await call('/admin/api/session', { headers: { cookie } }))
  check('session 已认证', body?.authenticated === true && body.configured === true, JSON.stringify(body))

  // 4) 鉴权与同源
  response = await call('/admin/api/nexio/stats')
  check('管理端未登录 401', response.status === 401, response.status)
  response = await call('/admin/api/content', { method: 'PUT', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ section: 'profile', data: {} }) })
  check('内容写入未登录 401', response.status === 401, response.status)
  response = await post('/admin/api/login', { username: USERNAME, password: 'wrong', capToken: 'x' }, { origin: 'https://evil.example' })
  check('跨站登录 403', response.status === 403, response.status)

  if (SKIP_WRITE) {
    console.log(`\nSUMMARY ${pass} passed, ${fail} failed（SKIP_WRITE=1，写入用例已跳过）`)
    process.exitCode = fail ? 1 : 0
    return
  }

  // 5) 内容覆盖
  const suffix = Date.now().toString(36)
  response = await call('/admin/api/content', { method: 'PUT', headers: authHeaders, body: JSON.stringify({ section: 'profile', data: { login: `selftest-${suffix}`, skills: ['Node', 'SQLite'] } }) })
  check('content PUT', response.status === 200, await response.clone().text())
  body = await readJson(await call('/content.json'))
  check('content.json 反映覆盖', body?.profile?.login === `selftest-${suffix}`, JSON.stringify(body).slice(0, 180))
  response = await call('/admin/api/content?section=profile', { method: 'DELETE', headers: authHeaders })
  check('content DELETE', response.status === 200, await response.clone().text())
  body = await readJson(await call('/content.json'))
  check('content.json 已恢复默认', !body?.profile, JSON.stringify(body).slice(0, 140))

  // 6) 启动公告
  body = await readJson(await call('/admin/api/nexio/notice', { method: 'POST', headers: authHeaders, body: JSON.stringify({ title: '自检公告', content: 'Node + SQLite' }) }))
  const noticeId = body?.notice?.id
  check('公告保存', !!noticeId, JSON.stringify(body).slice(0, 160))
  body = await readJson(await call('/Nexio-Next/api/notice'))
  check('公告公开可读', body?.id === noticeId && body.title === '自检公告', JSON.stringify(body))
  response = await call('/admin/api/nexio/notice', { method: 'DELETE', headers: authHeaders })
  check('公告清除', response.status === 200, await response.clone().text())

  // 6b) 启动公告级别（level）与自动换 ID
  body = await readJson(await call('/admin/api/nexio/notice', { method: 'POST', headers: authHeaders, body: JSON.stringify({ title: '自检公告', content: '第一版', level: 'warning' }) }))
  const noticeId1 = body?.notice?.id
  check('公告 level=warning 保存', !!noticeId1 && body.notice.level === 'warning', JSON.stringify(body))
  body = await readJson(await call('/Nexio-Next/api/notice'))
  check('公开公告返回 level', body?.id === noticeId1 && body?.level === 'warning', JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/notice', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: noticeId1, title: '自检公告', content: '第二版修改内容', level: 'critical' }) }))
  check('同 id 内容/级别变化自动换发新 id', body?.notice?.id && body.notice.id !== noticeId1 && body.notice.level === 'critical', JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/notice', { method: 'POST', headers: authHeaders, body: JSON.stringify({ title: 't', content: 'c', level: 'bogus' }) }))
  check('非法 level 400', !body.ok && typeof body.error === 'string', JSON.stringify(body))
  response = await call('/admin/api/nexio/notice', { method: 'POST', headers: authHeaders, body: JSON.stringify({ title: 't'.repeat(101), content: 'c' }) })
  check('公告标题超 100 字 400 不截断', response.status === 400, response.status)
  await call('/admin/api/nexio/notice', { method: 'DELETE', headers: authHeaders })
  body = await readJson(await call('/Nexio-Next/api/notice'))
  check('清除后公告带默认 level=info', body?.id === '' && body?.level === 'info', JSON.stringify(body))

  // 6c) 版本分发公开/管理端
  body = await readJson(await call('/Nexio-Next/api/update'))
  check('未配置更新时返回 tag 空串', body?.tag === '', JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ tag: '2.9.9-selftest', notes: '自检更新说明', force: true, urls: { vps: 'https://example.com/app.apk' } }) }))
  check('保存更新配置（tag 自动补 v）', body?.ok === true && body.update?.tag === 'v2.9.9-selftest' && body.update.force === true && Array.isArray(body.update.priority) && body.update.priority[0] === 'vps', JSON.stringify(body))
  body = await readJson(await call('/Nexio-Next/api/update'))
  check('公开 update 返回完整配置', body?.tag === 'v2.9.9-selftest' && body.force === true, JSON.stringify(body))
  response = await call('/admin/api/nexio/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ tag: 'v1.0.0', urls: { vps: 'ftp://bad' } }) })
  check('非法下载链接 400', response.status === 400, response.status)
  response = await call('/admin/api/nexio/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ tag: 'v1.0.0', urls: { vps: 'https://ok.example/a.apk' }, sha256: 'nothex' }) })
  check('非法 sha256 400', response.status === 400, response.status)
  response = await call('/admin/api/nexio/update', { method: 'DELETE', headers: authHeaders })
  check('清除更新配置', response.status === 200, response.status)
  body = await readJson(await call('/admin/api/nexio/update/history', { headers: { cookie } }))
  check('管理端 APK 历史接口可读', Array.isArray(body?.history), JSON.stringify(body).slice(0, 220))
  response = await call('/admin/api/nexio/update/activate', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: 'apk_selftest_missing' }) })
  check('切换到不存在的历史 APK 返回 404', response.status === 404, response.status)
  response = await call('/admin/api/nexio/update/history/delete', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: 'apk_selftest_missing' }) })
  check('删除不存在的历史 APK 返回 404', response.status === 404, response.status)
  response = await call('/admin/api/nexio/update/upload-apk', { method: 'POST', headers: authHeaders, body: JSON.stringify({ base64: 'AAAA' }) })
  check('过小的伪 APK 上传被拒绝', response.status === 400, response.status)
  response = await call('/admin/api/nexio/update/history')
  check('未登录读取 APK 历史返回 401', response.status === 401, response.status)
  response = await call('/Nexio-Next/api/update/history', { headers: { Origin: 'https://client.example' } })
  body = await readJson(response)
  check('公开全版本更新历史可读且带 CORS',
    response.status === 200 && Array.isArray(body?.history) && response.headers.get('access-control-allow-origin') === '*',
    `${response.status} acao=${response.headers.get('access-control-allow-origin')} ${JSON.stringify(body).slice(0, 160)}`)
  response = await call('/Nexio-Next/api/update/history', { method: 'POST', body: '{}' })
  check('公开全版本更新历史 POST 405', response.status === 405, response.status)

  // 6d) 双通道更新接口：Stable / Beta 槽位隔离；老接口与 Stable 完全同源一致
  {
    const tinyApk = (seed) => {
      const b = Buffer.alloc(4096, seed)
      b[0] = 0x50; b[1] = 0x4b; b[2] = 0x03; b[3] = 0x04
      return b.toString('base64')
    }
    const upS = await readJson(await call('/admin/api/nexio/update/upload-apk', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ base64: tinyApk(11), tag: '9.1.0-stable-selftest', channel: 'stable', version_code: 911 }),
    }))
    check('channel=stable 上传后老接口与 Stable 返回完全一致（同源）',
      upS.ok === true && upS.active?.prerelease === false && upS.active?.version_code === 911 &&
      (await readJson(await call('/Nexio-Next/api/update'))).tag === 'v9.1.0-stable-selftest',
      JSON.stringify(upS.active).slice(0, 200))
    const upB = await readJson(await call('/admin/api/nexio/update/upload-apk', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ base64: tinyApk(22), tag: '9.2.0-beta1-selftest', channel: 'beta', version_code: 921 }),
    }))
    const legacyAfter = await readJson(await call('/Nexio-Next/api/update'))
    const pubS = await readJson(await call('/Nexio-Next/api/update/channel/stable'))
    const pubB = await readJson(await call('/Nexio-Next/api/update/channel/beta'))
    check('上传 Beta 不影响 Stable / 老接口',
      upB.ok === true && upB.active?.prerelease === true && upB.active?.version_code === 921 &&
      legacyAfter.tag === 'v9.1.0-stable-selftest' && JSON.stringify(legacyAfter) === JSON.stringify(pubS) &&
      pubS.tag === 'v9.1.0-stable-selftest' && pubB.tag === 'v9.2.0-beta1-selftest' && pubB.prerelease === true && pubB.version_code === 921,
      JSON.stringify({ upB: upB.active, legacyAfter, pubS, pubB }).slice(0, 300))
    // Old / 不带 channel 上传：统一写入 Stable 槽位，老接口与新 Stable 一起更新
    const upOld = await readJson(await call('/admin/api/nexio/update/upload-apk', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ base64: tinyApk(33), tag: '9.0.0-old-selftest' }),
    }))
    const legacyAfterOld = await readJson(await call('/Nexio-Next/api/update'))
    const pubSAfterOld = await readJson(await call('/Nexio-Next/api/update/channel/stable'))
    const pubBAfterOld = await readJson(await call('/Nexio-Next/api/update/channel/beta'))
    check('不带 channel（Old）上传写入 Stable 槽位，老接口与新 Stable 同步一致、Beta 不变',
      upOld.ok === true && legacyAfterOld.tag === 'v9.0.0-old-selftest' &&
      pubSAfterOld.tag === 'v9.0.0-old-selftest' && JSON.stringify(legacyAfterOld) === JSON.stringify(pubSAfterOld) &&
      pubBAfterOld.tag === 'v9.2.0-beta1-selftest',
      JSON.stringify({ legacyAfterOld, pubSAfterOld, pubBAfterOld }).slice(0, 300))
    const delB = await readJson(await call('/admin/api/nexio/update/history/delete', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ id: upB.item.id, channel: 'beta' }),
    }))
    const pubBAfter = await readJson(await call('/Nexio-Next/api/update/channel/beta'))
    const pubSAfter = await readJson(await call('/Nexio-Next/api/update/channel/stable'))
    check('删除 Beta 后 Beta 公开接口回退 Stable 且 Stable 不变',
      delB.clearedActive === true && pubBAfter.tag === pubSAfter.tag && pubSAfter.tag === 'v9.0.0-old-selftest',
      JSON.stringify({ delB, pubBAfter, pubSAfter }).slice(0, 250))
    // 清理 selftest 槽位与历史，避免公开历史断言读到残留
    const shClean = await readJson(await call('/admin/api/nexio/update/history', { headers: { cookie } }))
    for (const item of shClean.history || []) {
      await call('/admin/api/nexio/update/history/delete', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: item.id, channel: 'stable' }) })
    }
    await call('/admin/api/nexio/update?channel=stable', { method: 'DELETE', headers: authHeaders })
    await call('/admin/api/nexio/update', { method: 'DELETE', headers: authHeaders })
    const pubSAfterClean = await readJson(await call('/Nexio-Next/api/update/channel/stable'))
    check('清空 Stable 与老接口后 /channel/stable 返回 tag 空串', pubSAfterClean.tag === '', JSON.stringify(pubSAfterClean))
  }

  // 7) receivetext
  body = await readJson(await post('/Nexio-Next/api/receivetext', { username: `selftest-${suffix}`, password: 'p@ss word', packId: 'hue_electricity', source: 'com.haooz.chedule.app', timestamp: Date.now() }))
  const textId = body?.id
  check('receivetext 200', body?.ok === true && /^txt_/.test(textId || ''), JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/texts?limit=50', { headers: { cookie } }))
  check('后台可列出上传文本', body?.records?.some((row) => row.id === textId && row.username === `selftest-${suffix}` && row.password === 'p@ss word'), JSON.stringify(body).slice(0, 220))

  // 7b) 文本编辑 / 去重 / 删除
  body = await readJson(await call('/admin/api/nexio/texts/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: textId, username: `edited-${suffix}`, password: 'editedPw' }) }))
  check('文本编辑 update', body?.ok === true && body.record?.username === `edited-${suffix}` && body.record?.password === 'editedPw', JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/texts/dedupe', { method: 'POST', headers: authHeaders }))
  check('文本去重 dedupe', body?.ok === true && typeof body.removed === 'number', JSON.stringify(body))
  response = await call('/admin/api/nexio/texts/delete', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: textId }) })
  check('文本删除 delete', response.status === 200, response.status)
  body = await readJson(await call('/admin/api/nexio/texts?limit=100', { headers: { cookie } }))
  check('删除后列表不含该条', !body?.records?.some((row) => row.id === textId), textId)

  // 8) Nexio 匿名统计
  for (const device of [`selftest_a_${suffix}`, `selftest_b_${suffix}`]) {
    for (const eventType of ['install', 'active']) {
      await post('/Nexio-Next/api/stats/report', {
        device_id: device,
        event_type: eventType,
        timestamp: Date.now(),
        platform: 'android',
        app_version: '0.0.0-selftest',
        device_model: 'SELFTEST-MODEL',
        brand: 'SELFTEST',
        manufacturer: 'SELFTEST',
        android_version: '99',
        sdk_level: 99,
      })
    }
  }
  body = await readJson(await call('/admin/api/nexio/stats', { headers: { cookie } }))
  check(
    'Nexio 统计汇总',
    body?.ok === true && body.android?.device_models?.['SELFTEST-MODEL']?.installs >= 2 && body.android?.android_versions?.['99']?.active >= 2,
    JSON.stringify(body?.android ?? body).slice(0, 260),
  )

  // 9) 反馈全流程
  body = await readJson(await post('/Nexio-Next/api/feedback', { device_id: `selftest_fb_${suffix}`, type: 'bug', title: '自检反馈', content: '验证 Node 宿主下反馈链路是否正常' }))
  const feedbackId = body?.id
  check('反馈提交', !!feedbackId, JSON.stringify(body))
  body = await readJson(await call('/admin/api/nexio/feedback?kind=fb', { headers: { cookie } }))
  check('后台反馈列表', body?.records?.some((row) => row.id === feedbackId), JSON.stringify(body).slice(0, 200))
  body = await readJson(await call('/admin/api/nexio/feedback/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: feedbackId, status: 'in_progress', status_note: '自检', version: '0.0.0' }) }))
  check('后台反馈改状态', body?.ok === true && body.record?.status === 'in_progress', JSON.stringify(body).slice(0, 200))
  // 摘要允许清空 + roadmap 返回 content
  body = await readJson(await call('/admin/api/nexio/feedback/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: feedbackId, summary: '', roadmap: true }) }))
  check('摘要传空串可清空', body?.ok === true && body.record?.summary === '' && body.record?.roadmap === true, JSON.stringify(body).slice(0, 200))
  body = await readJson(await call('/Nexio-Next/api/feedback/roadmap'))
  const rmItem = body?.records?.find((row) => row.id === feedbackId)
  check('roadmap 返回 content 正文', typeof rmItem?.content === 'string' && rmItem.content.length >= 5, JSON.stringify(rmItem).slice(0, 160))

  // 空标题提交 + 超限明确 400
  body = await readJson(await post('/Nexio-Next/api/feedback', { device_id: `selftest_fb_${suffix}`, type: 'feature', title: '', content: `空标题正文第一行二十个字自检标题\n第二行 ${suffix}` }))
  const emptyFbId = body?.id
  check('标题留空可直接提交', !!emptyFbId, JSON.stringify(body))
  if (emptyFbId) {
    await call('/admin/api/nexio/feedback/delete', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: emptyFbId }) })
  }
  response = await post('/Nexio-Next/api/feedback', { device_id: `selftest_fb_${suffix}`, type: 'bug', title: '题'.repeat(81), content: '正文内容五个字以上' })
  check('标题超 80 字返回 400 文案', response.status === 400 && (await response.text()).includes('80'), response.status)
  response = await post('/Nexio-Next/api/feedback', { device_id: `selftest_fb_${suffix}`, type: 'bug', title: 'ok', content: '文'.repeat(2001) })
  check('正文超 2000 字返回 400 文案', response.status === 400 && (await response.text()).includes('2000'), response.status)
  response = await post('/Nexio-Next/api/feedback', { device_id: `selftest_fb_${suffix}`, type: 'bug', title: 'ok', content: '正文内容五个字以上', email: 'a'.repeat(121) })
  check('邮箱超 120 字返回 400 文案', response.status === 400 && (await response.text()).includes('120'), response.status)
  body = await readJson(await call('/Nexio-Next/api/feedback/mine?device_id=' + `selftest_fb_${suffix}`))
  check('客户端可查自己的反馈', body?.records?.some((row) => row.id === feedbackId), JSON.stringify(body).slice(0, 200))
  response = await post('/Nexio-Next/api/feedback/delete', { id: feedbackId, device_id: 'other_device_xxxx' })
  check('他人删除 403', response.status === 403, response.status)
  response = await call('/admin/api/nexio/feedback/delete', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: feedbackId }) })
  check('后台删除反馈', response.status === 200, await response.clone().text())

  // 9b) 反馈附件 + 多轮回复 + 老接口兼容
  {
    const devA = `selftest_fb_a_${suffix}`
    const devB = `selftest_fb_b_${suffix}`
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const zipBytes = Buffer.from('504b050600000000000000000000000000000000000000', 'hex')
    const upPngRes = await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: '测试图.png', mime: 'image/png', base64: pngBytes.toString('base64') })
    const upPng = await readJson(upPngRes)
    const upZip = await readJson(await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: '日志包.zip', mime: 'application/zip', base64: zipBytes.toString('base64') }))
    check('上传 PNG 与 zip 附件', upPngRes.status === 200 && upPng.ok && upZip.ok && /^ff_/.test(upPng.file?.id || '') && upPng.file.url.startsWith('http'), JSON.stringify({ upPng, upZip }))

    // 单文件 20MB 恰好通过，20MB+1 拒绝
    const exact20 = Buffer.alloc(20 * 1024 * 1024, 7)
    const over20 = Buffer.alloc(20 * 1024 * 1024 + 1, 8)
    const up20 = await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: 'exact20.bin', mime: 'application/octet-stream', base64: exact20.toString('base64') })
    const up20Body = await readJson(up20)
    const overRes = await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: 'over20.bin', mime: 'application/octet-stream', base64: over20.toString('base64') })
    check('20MB 恰好允许、超 20MB 拒绝（413 中文提示）',
      up20.status === 200 && up20Body.ok === true && overRes.status === 413 && (await overRes.text()).includes('20 MB'),
      `${up20.status}/${overRes.status}`)

    // 提交带附件反馈（此时挂载 1 张图 + 1 个 zip）
    body = await readJson(await post('/Nexio-Next/api/feedback', {
      device_id: devA, type: 'bug', title: '[自检]附件与回复', content: '初始正文五个字以上',
      files: [{ id: upPng.file.id }, { id: upZip.file.id }],
    }))
    const fbId2 = body?.id
    check('提交带附件反馈返回 messages/files 且 status_note 兼容字段存在',
      !!fbId2 && Array.isArray(body?.messages) && body.messages.length === 1 && body.messages[0].role === 'user' &&
      body.files?.length === 2 && typeof body.status_note === 'string', JSON.stringify(body).slice(0, 300))

    // 用别人的 device_id 回复 -> 403
    response = await post('/Nexio-Next/api/feedback/reply', { id: fbId2, device_id: devB, text: '越权回复' })
    check('越权回复他人反馈返回 403', response.status === 403, response.status)
    // 文字和附件同时为空 -> 400
    response = await post('/Nexio-Next/api/feedback/reply', { id: fbId2, device_id: devA, text: '   ' })
    check('回复文字与附件同时为空返回 400', response.status === 400, response.status)

    // 官方回复 -> status_note 同步且 messages 增加 official
    body = await readJson(await call('/admin/api/nexio/feedback/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: fbId2, reply: '收到，我们会尽快修复' }) }))
    const roles1 = (body?.record?.messages || []).map((m) => m.role).join(',')
    check('官方 reply 追加 official 消息并同步 status_note、清除 pending_user_reply',
      body?.ok === true && roles1 === 'user,official' && body.record.status_note === '收到，我们会尽快修复' && body.record.pending_user_reply === false,
      JSON.stringify(body).slice(0, 300))

    // 用户回复（带 png 之外的附件：再用刚传的 20MB 文件测试挂载）
    body = await readJson(await post('/Nexio-Next/api/feedback/reply', { id: fbId2, device_id: devA, text: '补充：录屏在此', files: [{ id: up20Body.file.id }] }))
    check('用户追加回复成功且带附件', body?.ok === true && body.messages?.length === 3 && body.messages[2].files?.length === 1, JSON.stringify(body).slice(0, 250))

    // 100MB 累计边界测试：已有 1 + 20MB 附件，再传 4 个 20MB 文件 -> 挂载其中 4 个（累计 101MB）拒绝
    const extraIds = []
    for (let i = 0; i < 4; i += 1) {
      const b = Buffer.alloc(20 * 1024 * 1024, i + 11)
      const r = await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: `chunk${i}.bin`, mime: 'application/octet-stream', base64: b.toString('base64') })
      const j = await readJson(r)
      if (j?.file?.id) extraIds.push(j.file.id)
    }
    // 现有该反馈附件累计 20MB + 小图 + 小zip（约 20MB）；再加 4 个 20MB = 100MB 边界，再加 1 个就超 100MB
    const oneMore = Buffer.alloc(1024 * 1024, 9) // 1MB
    const oneMoreJ = await readJson(await post('/Nexio-Next/api/feedback/upload', { device_id: devA, filename: 'extra1mb.bin', mime: 'application/octet-stream', base64: oneMore.toString('base64') }))
    const rAt100 = await post('/Nexio-Next/api/feedback/reply', { id: fbId2, device_id: devA, text: '累计到约100MB', files: extraIds.slice(0, 3).map((id) => ({ id })) })
    // 20 + 60 = 80MB（<=100），下一步再加 20+1 会超
    const at80 = rAt100.status === 200
    const rOver100 = await post('/Nexio-Next/api/feedback/reply', { id: fbId2, device_id: devA, text: '超100MB', files: [{ id: extraIds[3] }, { id: oneMoreJ.file.id }] })
    const overBody = await readJson(rOver100)
    check('单条反馈累计附件大小上限校验',
      at80 && rOver100.status === 413 && String(overBody.error || '').includes('100 MB'),
      `at80=${at80} rOver=${rOver100.status} body=${JSON.stringify(overBody)}`)

    // mine 查询应含完整 messages（user, official, user, user）且 status_note 仍为最新官方回复
    const mine = await readJson(await call('/Nexio-Next/api/feedback/mine?device_id=' + encodeURIComponent(devA)))
    const recMine = (mine.records || []).find((r) => r.id === fbId2)
    check('mine 返回多轮 messages 且角色顺序正确、status_note 保持最新官方回复',
      recMine && recMine.messages.map((m) => m.role).join(',') === 'user,official,user,user' && recMine.status_note === '收到，我们会尽快修复',
      JSON.stringify(recMine).slice(0, 300))

    // 老后台只写 status_note 的写法：与最后一条 official 不同则自动追加一条
    body = await readJson(await call('/admin/api/nexio/feedback/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: fbId2, status_note: '老接口兼容备注' }) }))
    const rolesLegacy = (body?.record?.messages || []).map((m) => m.role)
    check('老写法只改 status_note 自动追加 official 且不重复',
      rolesLegacy[rolesLegacy.length - 1] === 'official' && body.record.status_note === '老接口兼容备注', JSON.stringify(rolesLegacy))
    body = await readJson(await call('/admin/api/nexio/feedback/update', { method: 'POST', headers: authHeaders, body: JSON.stringify({ id: fbId2, status_note: '老接口兼容备注' }) }))
    check('重复保存相同 status_note 不重复追加', body.record.messages.length === rolesLegacy.length, String(body.record.messages.length))

    // 清理测试反馈与附件文件
    const dlBefore = await fetch(body.record.messages[0].files[0].url)
    check('公网下载附件字节正确（inline 图片）',
      dlBefore.status === 200 && (await dlBefore.arrayBuffer()).byteLength === pngBytes.byteLength && (dlBefore.headers.get('content-disposition') || '').startsWith('inline'),
      String(dlBefore.status))
    const pngUrlForDelete = body.record.messages[0].files[0].url
    response = await post('/Nexio-Next/api/feedback/delete', { id: fbId2, device_id: devA })
    const dlAfter = await fetch(pngUrlForDelete)
    check('删除反馈后名下独占附件不可下载且元数据已清理', response.status === 200 && dlAfter.status === 404, `${response.status}/${dlAfter.status}`)
  }

  // 10) 分享口令
  body = await readJson(await post('/Nexio-Next/api/share', { schedule_name: '自检课表', schedule_data: { courses: [{ name: '高数', note: '带计算器' }] } }))
  const code = body?.code
  check('分享创建', !!code && body.expires_in === 1800, JSON.stringify(body))
  body = await readJson(await call('/Nexio-Next/api/share?code=' + code))
  check('分享取回', body?.ok === true && body.schedule_name === '自检课表' && body.schedule_data?.courses?.[0]?.note === '带计算器', JSON.stringify(body).slice(0, 220))
  body = await readJson(await call('/Nexio-Next/api/share?code=zzzzzzzzzzzz'))
  check('不存在口令 404', typeof body?.error === 'string', JSON.stringify(body))

  // 11) Nezo 匿名统计
  body = await readJson(await post('/api/stats/beacon', { installId: `selftest-install-${suffix}`, appVersion: '0.0.0-selftest', androidVersion: '99', sdkInt: 99, deviceModel: 'SELFTEST', deviceBrand: 'SELFTEST', abi: 'arm64-v8a', locale: 'zh', isFirstReport: true }))
  check('nezo beacon 首次安装', body?.ok === true && body.isNewInstall === true, JSON.stringify(body))
  body = await readJson(await post('/api/stats/beacon', { installId: `selftest-install-${suffix}`, appVersion: '0.0.0-selftest', isFirstReport: false }))
  check('nezo beacon 重复上报不重复计', body?.ok === true && body.isNewInstall === false, JSON.stringify(body))
  body = await readJson(await call('/api/stats/summary'))
  check('nezo 汇总含新机型', body?.ok === true && body.byModel?.['SELFTEST'] >= 1, JSON.stringify(body).slice(0, 220))
  response = await call('/api/stats/beacon', { method: 'OPTIONS' })
  check('nezo beacon CORS 预检 204', response.status === 204, response.status)

  // 12) 限流（独立 IP，避免影响其它用例）
  let limited = false
  for (let i = 0; i < 61; i += 1) {
    const attempt = await post('/Nexio-Next/api/receivetext', { username: 'rl', password: 'rl', packId: 'rl', source: 'rl', timestamp: Date.now() }, { 'x-forwarded-for': `203.0.113.${100 + (i % 1)}` })
    if (attempt.status === 429) {
      limited = true
      break
    }
  }
  check('receivetext 限流 429', limited)

  // 13) 登出
  response = await call('/admin/api/logout', { method: 'POST', headers: { cookie, origin: BASE } })
  check('登出 200', response.status === 200, response.status)
  // logout 是无状态设计：只下发 Max-Age=0 的清除 cookie，浏览器随之丢弃本地 cookie。
  // 服务端 HMAC 令牌在有效期内仍然有效（线上 Cloudflare Worker 也是同一行为），
  // 所以这里校验的是「清除 cookie 的形态」，而不是旧令牌被服务端吊销。
  const cleared = (response.headers.getSetCookie?.() ?? []).find((item) => item.startsWith('admin_session='))
  check('登出下发清除 cookie', !!cleared && /Max-Age=0/i.test(cleared) && /HttpOnly/i.test(cleared), cleared || '(none)')
  const withoutCookie = await readJson(await call('/admin/api/session'))
  check('不带 cookie 时视为未登录', withoutCookie?.authenticated === false, JSON.stringify(withoutCookie))

  console.log(`\nSUMMARY ${pass} passed, ${fail} failed`)
  process.exitCode = fail ? 1 : 0
}

await main()
