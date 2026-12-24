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
import { segmented } from '../sections/shared'
import { setLang, applyTheme, state, subscribe } from '../store'
import type { Lang } from '../types'
import { renderLogin } from './login'
import { renderPanel, resetPanelCache, setPanelRerender } from './panel'
import { renderFeedbackPanel, renderNoticePanel, renderStatsPanel, renderTextsPanel, renderUpdatePanel } from './nexio-panel'

const LANGS: Lang[] = ['zh', 'en']
const LANG_LABELS: Record<Lang, string> = { zh: '中', en: 'EN' }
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
  return new Intl.DateTimeFormat(state.lang === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(ms))
}

function langSwitch(): HTMLElement {
  const d = dict(state.lang)
  const control = segmented({
    ariaLabel: d['a11y.lang'],
    options: LANGS.map((lang) => ({
      key: lang,
      label: LANG_LABELS[lang],
      title: lang === 'zh' ? '中文' : 'English',
    })),
    activeIndex: LANGS.indexOf(state.lang),
    onSelect: (index) => {
      const lang = LANGS[index]
      if (lang) setLang(lang)
    },
  })
  control.classList.add('admin-lang')
  return control
}

function shell(title: string, content: HTMLElement): HTMLElement {
  return h('main', { class: 'admin-shell' }, [
    langSwitch(),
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
    const url = next === 'home' ? location.pathname : location.pathname + '#' + next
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
  return h('div', { class: 'admin-head admin-head--nav' }, [
    h('div', { class: 'admin-head__title' }, children),
    h('div', { class: 'admin-head__actions' }, [langSwitch()]),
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
  const d = dict(state.lang)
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
    body = renderUpdatePanel(d)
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
  const d = dict(state.lang)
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
  const h = location.hash.replace(/^#/, '')
  if (h === 'nexio') return 'nexio-feedback'
  if (h === 'links' || h === 'nexio-feedback' || h === 'nexio-texts' || h === 'nexio-stats' || h === 'nexio-notice' || h === 'nexio-update') {
    return h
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
document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
subscribe(render)
setPanelRerender(render)
void (async () => {
  await Promise.resolve()
  render()
  await loadSession()
})()
