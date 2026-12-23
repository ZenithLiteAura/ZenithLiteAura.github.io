import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/components.css'
import '../styles/motion.css'
import './stats.css'

import { h } from '../dom'
import { applyTheme, subscribe } from '../store'

/**
 * Nezo 匿名统计看板。
 *
 * 与站点其余页面同一套视觉语言（MIUIX：浅灰底 + 白卡片 + #3482ff 主色 + 20px 圆角）。
 * 数据来自 Worker `GET /api/stats/summary`，只含聚合计数，不含任何明细。
 */

interface Summary {
  ok: boolean
  totalInstalls: number
  dauToday: number
  today: string
  byModel: Record<string, number>
  byAndroid: Record<string, number>
  byAppVersion: Record<string, number>
  byAbi: Record<string, number>
  error?: string
}

const appRoot = document.getElementById('app')
if (!appRoot) throw new Error('缺少 #app 容器')
const root: HTMLElement = appRoot

applyTheme()
subscribe(() => applyTheme())

/* ----------------------------- 数据 ----------------------------- */

type LoadResult =
  | { kind: 'ok'; data: Summary }
  | { kind: 'unauthorized' }
  | { kind: 'error' }

/**
 * 数据接口地址（按当前页面所在域名选择）。
 *
 * 背景：站点已迁移到 VPS（zenithliteaura.site 直连 VPS + SQLite），
 * Cloudflare Worker 上的 KV 是迁移时的旧快照，之后不再更新，因此不再回退到 workers.dev。
 *
 * - 同源页面（含本地开发）直接用相对路径 `/api/stats/summary`。
 * - 纯静态镜像（如 GitHub Pages `zenithliteaura.github.io`，自身没有后端）相对路径会 404，
 *   此时回退到主站的公开接口（`/api/stats/summary` 带 `access-control-allow-origin: *`，允许跨域读取）。
 */
const PRIMARY_URL = '/api/stats/summary'
const MIRROR_FALLBACK_URL = 'https://zenithliteaura.site/api/stats/summary'

async function tryFetch(url: string): Promise<Summary | null> {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      credentials: 'omit',
    })
    if (!response.ok) return null
    const data = (await response.json()) as Summary
    return data?.ok ? data : null
  } catch {
    return null
  }
}

async function loadSummary(): Promise<LoadResult> {
  const first = await tryFetch(PRIMARY_URL)
  if (first) return { kind: 'ok', data: first }

  // 主路径失败时（例如页面托管在 GitHub Pages 纯静态镜像上），回退到主站接口
  if (location.origin !== new URL(MIRROR_FALLBACK_URL).origin) {
    const fallback = await tryFetch(MIRROR_FALLBACK_URL)
    if (fallback) return { kind: 'ok', data: fallback }
  }

  return { kind: 'error' }
}

/* ----------------------------- 组件 ----------------------------- */

function statCard(label: string, value: string, hint: string): HTMLElement {
  return h('div', { class: 'st-card' }, [
    h('span', { class: 'st-card__label', text: label }),
    h('strong', { class: 'st-card__value', text: value }),
    h('span', { class: 'st-card__hint', text: hint }),
  ])
}

/** 横向条形分布：按数量降序，最多显示 8 项。 */
function distribution(
  title: string,
  data: Record<string, number>,
  emptyHint: string,
): HTMLElement {
  const rows = Object.entries(data ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
  const max = rows.reduce((m, [, v]) => Math.max(m, v), 0) || 1

  const body: HTMLElement =
    rows.length === 0
      ? h('p', { class: 'st-empty', text: emptyHint })
      : h(
          'ul',
          { class: 'st-bars' },
          rows.map(([name, count]) =>
            h('li', { class: 'st-bars__row' }, [
              h('span', { class: 'st-bars__name mono', text: name }),
              h('span', { class: 'st-bars__track' }, [
                h('span', {
                  class: 'st-bars__fill',
                  style: `width:${Math.max(4, Math.round((count / max) * 100))}%`,
                }),
              ]),
              h('span', { class: 'st-bars__count mono', text: String(count) }),
            ]),
          ),
        )

  return h('section', { class: 'st-block' }, [
    h('h2', { class: 'st-block__title', text: title }),
    body,
  ])
}

function formatDay(yyyymmdd: string): string {
  if (!/^\d{8}$/.test(yyyymmdd ?? '')) return yyyymmdd ?? ''
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`
}

function refreshButton(): HTMLElement {
  const btn = h('button', { class: 'st-refresh', type: 'button', text: '刷新' })
  btn.addEventListener('click', () => void refresh())
  return btn
}

/* ----------------------------- 渲染 ----------------------------- */

function render(result: LoadResult) {
  root.replaceChildren()

  const top = h('header', { class: 'st-top' }, [
    h('a', { class: 'st-back', href: '/projects/nezo/', text: '← Nezo' }),
    h('h1', { class: 'st-title', text: '匿名统计' }),
    refreshButton(),
  ])

  if (result.kind !== 'ok') {
    root.append(
      top,
      h('div', { class: 'st-wrap' }, [
        h('div', { class: 'st-block' }, [
          h('h2', {
            class: 'st-block__title',
            text: '读取失败',
          }),
          h('p', {
            class: 'st-empty',
            text: '拿不到统计数据，请稍后点「刷新」重试。',
          }),
          h('a', {
            class: 'st-link',
            href: '/projects/nezo/',
            text: '返回 Nezo',
          }),
        ]),
      ]),
    )
    return
  }

  const summary = result.data
  const wrap = h('div', { class: 'st-wrap' }, [
    h('div', { class: 'st-cards' }, [
      statCard('累计安装', String(summary.totalInstalls), '按安装标识去重，重装算新安装'),
      statCard('今日活跃', String(summary.dauToday), `按「标识 + 日期」去重 · ${formatDay(summary.today)}`),
    ]),

    distribution('机型分布', summary.byModel, '还没有设备上报'),
    distribution('Android 版本', summary.byAndroid, '还没有设备上报'),
    distribution('应用版本', summary.byAppVersion, '还没有设备上报'),
    distribution('CPU 架构', summary.byAbi, '还没有设备上报'),

    h('section', { class: 'st-block' }, [
      h('h2', { class: 'st-block__title', text: '口径说明' }),
      h('ul', { class: 'st-notes' }, [
        h('li', { text: '用户数按「安装量」计：同一安装标识只算一次，卸载重装会算作新安装。' }),
        h('li', { text: '今日活跃按「安装标识 + 日期」去重，同一天重复启动只算一次。' }),
        h('li', { text: '客户端仅上报：安装标识、应用版本、Android 版本、机型、品牌、架构、语言。' }),
        h('li', { text: '不采集剪贴板内容、不采集使用行为、不做用户画像；服务端只累加计数。' }),
        h('li', { text: '日活明细保留 90 天（自动过期），安装记录与聚合计数永久保留。' }),
      ]),
    ]),
  ])

  root.append(top, wrap)
}

async function refresh() {
  const result = await loadSummary()
  render(result)
}

void refresh()
