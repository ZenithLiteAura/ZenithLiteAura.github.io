import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/components.css'
import '../styles/motion.css'
import '../styles/cap-widget-theme.css'
import './admin.css'

import 'cap-widget'

import { ADMIN_API_BASE } from './admin-shared'
import { h } from '../dom'
import { dict } from '../i18n'
import { applyTheme, subscribe } from '../store'
import { renderLogin } from './login'
import { renderPanel, resetPanelCache, setPanelRerender } from './panel'
import { renderFeedbackPanel, renderNoticePanel, renderStatsPanel, renderTextsPanel, renderUpdatePanel } from './nexio-panel'

/** 管理后台只提供中文界面（前台站点仍保留中英文切换），不跟随站点语言偏好。 */
const ADMIN_LANG = 'zh' as const
type AdminView = 'home' | 'links' | 'nexio-feedback' | 'nexio-texts' | 'nexio-stats' | 'nexio-notice' | 'nexio-update'
let view: AdminView = 'home'
let panelRenderVersion = 0

interface SessionState {
  status: 'checking' | 'ready' | 'no-backend'
  authenticated: boolean
  configured: boolean
  expiresAt: number | null
  missing: string[]
  username: string
  role: 'full' | 'apk'
}

let session: SessionState = {
  status: 'checking',
  authenticated: false,
  configured: true,
  expiresAt: null,
  missing: [],
  username: '',
  role: 'full',
}

const root = document.getElementById('app') ?? document.body.appendChild(document.createElement('div'))
root.id = 'app'

function formatExpiry(ms: number): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(ms))
}

function shell(title: string, content: HTMLElement): HTMLElement {
  return h('main', { class: 'admin-shell' }, [
    h('div', { class: 'card card--pad admin-card' }, [
      h('h1', { class: 'admin-title', text: title }),
      content,
    ]),
  ])
}

function setView(next: AdminView): void {
  view = next
  if (next === 'links') resetPanelCache()
  try {
    const url = next === 'home'
      ? location.pathname
      : location.pathname + (next === 'nexio-update' ? updateHashFor({ old: false, channel: 'stable' }) : '#' + next)
    if (location.hash !== (next === 'home' ? '' : '#' + next)) history.pushState({ view: next }, '', url)
  } catch { /* ignore */ }
  render()
}

function backToHome(): void {
  setView('home')
}

function navLink(d: ReturnType<typeof dict>, label: string, target: AdminView, desc: string, active: boolean): HTMLElement {
  const card = h('button', {
    class: 'admin-nav-card' + (active ? ' is-active' : ''),
    type: 'button',
    'aria-current': active ? 'page' : 'false',
  }, [
    h('span', { class: 'admin-nav-card__kicker mono', text: active ? d['admin.navCurrent'] : d['admin.navOpen'] }),
    h('strong', { class: 'admin-nav-card__title', text: label }),
    h('span', { class: 'admin-nav-card__desc', text: desc }),
    h('span', { class: 'admin-nav-card__arrow', text: '→' }),
  ])
  card.addEventListener('click', () => setView(target))
  return card
}

/** 版本分发路由参数：默认新双通道 Stable（#nexio-update）；#nexio-update?channel=beta 切 Beta；
 *  带 `old` 参数（如 #nexio-update?old 或 ?old=1）时管理 Old 老接口 /Nexio-Next/api/update。 */
interface UpdateRouteParams {
  old: boolean
  channel: 'stable' | 'beta'
}

function parseUpdateRoute(): UpdateRouteParams {
  const raw = location.hash.replace(/^#/, '')
  const qIdx = raw.indexOf('?')
  const base = qIdx >= 0 ? raw.slice(0, qIdx) : raw
  const params = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '')
  // 也兼容 URL search 上的 ?old=1 与 ?channel=beta（例如 /admin/?old=1#nexio-update）
  const searchParams = new URLSearchParams(location.search)
  for (const [k, v] of searchParams.entries()) {
    if (!params.has(k)) params.set(k, v)
  }
  if (searchParams.has('old')) params.set('old', searchParams.get('old') ?? '1')
  // 兼容 #nexio-update-old / #nexio-update-old-beta 简写
  if (base === 'nexio-update-old') {
    return { old: true, channel: params.get('channel') === 'beta' ? 'beta' : 'stable' }
  }
  const hasOld = params.has('old') && params.get('old') !== '0' && params.get('old') !== 'false'
  const ch = params.get('channel') === 'beta' ? 'beta' : 'stable'
  return { old: hasOld, channel: ch }
}

function updateHashFor(opts: { old: boolean; channel: 'stable' | 'beta' }): string {
  const params = new URLSearchParams()
  if (opts.old) params.set('old', '1')
  if (!opts.old && opts.channel === 'beta') params.set('channel', 'beta')
  const qs = params.toString()
  return qs ? `#nexio-update?${qs}` : '#nexio-update'
}

function adminTopbar(d: ReturnType<typeof dict>, title: string, showBack: boolean): HTMLElement {
  const back = showBack
    ? h('button', { type: 'button', class: 'btn btn--ghost admin-btn', text: d['admin.navBack'] })
    : null
  if (back) back.addEventListener('click', backToHome)
  const children: (Node | string)[] = []
  if (back) children.push(h('div', { class: 'admin-head__back' }, [back]))
  children.push(h('div', {}, [
    h('h1', { class: 'admin-title', text: title }),
    h('p', { class: 'admin-sub', text: d['admin.navSubtitle'] }),
  ]))
  const right: HTMLElement[] = []
  if (view === 'nexio-update') {
    const route = parseUpdateRoute()
    // 左侧三档分段：Stable / Beta（新的双通道，默认） + Old（带 old 参数，改老接口）
    const tabs = h('div', { class: 'admin-update-mode-tabs', role: 'group', 'aria-label': '版本分发通道切换' })
    const options: Array<{ label: string; active: boolean; next: UpdateRouteParams; title: string }> = [
      { label: 'Stable 新版', active: !route.old && route.channel === 'stable', next: { old: false, channel: 'stable' }, title: '新版双通道 Stable（/api/update/channel/stable）' },
      { label: 'Beta 新版', active: !route.old && route.channel === 'beta', next: { old: false, channel: 'beta' }, title: '新版双通道 Beta（/api/update/channel/beta）' },
      { label: 'Old 老接口（同源）', active: route.old, next: { old: true, channel: 'stable' }, title: 'Old 老接口 /api/update（与 Stable 共用同一份存储）' },
    ]
    for (const opt of options) {
      const btn = h('button', {
        type: 'button',
        class: 'admin-update-mode-tab' + (opt.active ? ' is-active' : ''),
        'aria-pressed': opt.active ? 'true' : 'false',
        title: opt.title,
        text: opt.label,
      })
      btn.addEventListener('click', () => {
        const nextHash = updateHashFor(opt.next)
        try { history.pushState({ view: 'nexio-update' }, '', location.pathname + nextHash) } catch { location.hash = nextHash }
        render()
      })
      tabs.append(btn)
    }
    right.push(tabs)
  }
  return h('div', { class: 'admin-head admin-head--nav' }, [
    h('div', { class: 'admin-head__title' }, children),
    ...(right.length ? [h('div', { class: 'admin-head__actions' }, right)] : []),
  ])
}

function signOutButton(d: ReturnType<typeof dict>): HTMLElement {
  const button = h('button', { type: 'button', class: 'btn btn--ghost admin-btn', text: d['admin.signOut'] })
  button.addEventListener('click', () => void signOutRequest())
  return button
}

function viewSiteButton(_d: ReturnType<typeof dict>, href: string, text: string): HTMLElement {
  return h('a', {
    class: 'btn btn--ghost admin-btn',
    href,
    target: '_blank',
    rel: 'noopener noreferrer',
    text,
  })
}

function panelShell(): HTMLElement {
  const d = dict(ADMIN_LANG)
  const expires = session.expiresAt ? formatExpiry(session.expiresAt) : '—'

  const cards: HTMLElement[] = []
  if (session.role !== 'apk') {
    cards.push(
      navLink(d, d['admin.navLinks'], 'links', d['admin.navLinksDesc'], view === 'links'),
      navLink(d, d['admin.navNexio'], 'nexio-feedback', d['admin.navNexioDesc'], view === 'nexio-feedback'),
      navLink(d, d['admin.navTexts'], 'nexio-texts', d['admin.navTextsDesc'], view === 'nexio-texts'),
      navLink(d, d['admin.navStats'], 'nexio-stats', d['admin.navStatsDesc'], view === 'nexio-stats'),
      navLink(d, d['admin.navNotice'], 'nexio-notice', d['admin.navNoticeDesc'], view === 'nexio-notice'),
    )
  }
  cards.push(navLink(d, d['admin.navUpdate'], 'nexio-update', d['admin.navUpdateDesc'], view === 'nexio-update'))
  const homeCards = h('div', { class: 'admin-nav-grid' }, cards)

  if (view === 'home') {
    return h('main', { class: 'admin-shell admin-shell--panel' }, [
      adminTopbar(d, d['admin.panelTitle'], false),
      h('div', { class: 'admin-session-row' }, [
        h('p', { class: 'admin-sub', text: `${session.username ? session.username + ' · ' : ''}${d['admin.sessionExpires']}：${expires}` }),
        h('div', { class: 'admin-head__actions' }, [viewSiteButton(d, '/', d['admin.viewSite']), signOutButton(d)]),
      ]),
      h('section', { class: 'admin-nav-section' }, [
        h('p', { class: 'admin-hint', text: d['admin.navHint'] }),
        homeCards,
      ]),
    ])
  }

  const titles: Record<Exclude<AdminView, 'home'>, string> = {
    links: d['admin.navLinks'],
    'nexio-feedback': d['admin.navNexio'],
    'nexio-texts': d['admin.navTexts'],
    'nexio-stats': d['admin.navStats'],
    'nexio-notice': d['admin.navNotice'],
    'nexio-update': d['admin.navUpdate'],
  }
  const title = titles[view]
  let body: HTMLElement
  if (view === 'links') {
    panelRenderVersion += 1
    body = renderPanel()
  } else if (view === 'nexio-feedback') {
    const flash = h('p', { class: 'admin-status admin-flash', role: 'status' })
    const notify = (text: string, isError = false): void => {
      flash.textContent = text
      flash.setAttribute('data-kind', isError ? 'error' : 'info')
    }
    body = h('div', { class: 'admin-panel' }, [flash, renderFeedbackPanel(d, notify)])
  } else if (view === 'nexio-texts') {
    body = renderTextsPanel(d)
  } else if (view === 'nexio-stats') {
    body = renderStatsPanel(d)
  } else if (view === 'nexio-notice') {
    body = renderNoticePanel(d)
  } else {
    const route = parseUpdateRoute()
    body = renderUpdatePanel(d, { old: route.old, channel: route.channel })
  }

  return h('main', { class: 'admin-shell admin-shell--panel' }, [
    adminTopbar(d, title, true),
    body,
  ])
}

async function signOutRequest(): Promise<void> {
  try {
    await fetch(`${ADMIN_API_BASE}logout`, { method: 'POST' })
  } catch {
    /* 离线也要让本地状态回到未登录 */
  }
  resetPanelCache()
  view = 'home'
  session = { status: 'ready', authenticated: false, configured: true, expiresAt: null, missing: [], username: '', role: 'full' }
  render()
}

function notice(text: string, isError = false): HTMLElement {
  return h('p', {
    class: 'admin-status',
    style: 'min-height:0',
    ...(isError ? { 'data-kind': 'error' } : {}),
    text,
  })
}

function render(): void {
  const d = dict(ADMIN_LANG)
  document.title = d['admin.metaTitle']
  document.querySelector('meta[name="description"]')?.setAttribute('content', d['admin.metaDescription'])

  if (session.status === 'checking') {
    root.replaceChildren(shell(d['admin.title'], notice(d['admin.checking'])))
    return
  }
  if (session.status === 'no-backend') {
    root.replaceChildren(shell(d['admin.title'], notice(d['admin.errorNoBackend'], true)))
    return
  }
  if (!session.configured) {
    root.replaceChildren(shell(d['admin.title'], notice(d['admin.errorNotConfigured'].replace('{missing}', session.missing.join('、')), true)))
    return
  }
  if (session.authenticated) {
    if (session.role === 'apk' && view !== 'home' && view !== 'nexio-update') {
      view = 'nexio-update'
      try { history.replaceState({ view }, '', location.pathname + '#nexio-update') } catch { /* ignore */ }
    }
    try {
      root.replaceChildren(panelShell())
    } catch (error) {
      console.error('[admin] panel render failed', error)
      root.replaceChildren(shell(d['admin.panelTitle'], notice(error instanceof Error ? error.message : String(error), true)))
    }
    return
  }
  root.replaceChildren(shell(d['admin.title'], renderLogin((info) => {
    session = { status: 'ready', authenticated: true, configured: true, expiresAt: info.expiresAt, missing: [], username: info.username, role: info.role }
    render()
  })))
}

async function loadSession(): Promise<void> {
  try {
    const response = await fetch(`${ADMIN_API_BASE}session`, { cache: 'no-store' })
    if (!response.ok) throw new Error(String(response.status))
    const data = (await response.json()) as {
      authenticated?: boolean
      configured?: boolean
      expiresAt?: number | null
      missing?: string[]
      username?: string | null
      role?: string | null
    }
    session = {
      status: 'ready',
      authenticated: Boolean(data.authenticated),
      configured: data.configured !== false,
      expiresAt: data.expiresAt ?? null,
      missing: data.missing ?? [],
      username: data.username ?? '',
      role: data.role === 'apk' ? 'apk' : 'full',
    }
  } catch {
    session = { status: 'no-backend', authenticated: false, configured: true, expiresAt: null, missing: [], username: '', role: 'full' }
  }
  render()
}

function viewFromHash(): AdminView {
  const raw = location.hash.replace(/^#/, '')
  const h = raw.split('?')[0]
  if (h === 'nexio') return 'nexio-feedback'
  if (h === 'nexio-update-old') return 'nexio-update'
  if (h === 'links' || h === 'nexio-feedback' || h === 'nexio-texts' || h === 'nexio-stats' || h === 'nexio-notice' || h === 'nexio-update') {
    return h as AdminView
  }
  return 'home'
}
view = viewFromHash()
window.addEventListener('popstate', () => {
  view = viewFromHash()
  if (session.authenticated) render()
})

document.documentElement.classList.add('admin-page')
applyTheme()
document.documentElement.lang = 'zh-CN'
subscribe(render)
setPanelRerender(render)
void (async () => {
  await Promise.resolve()
  render()
  await loadSession()
})()
