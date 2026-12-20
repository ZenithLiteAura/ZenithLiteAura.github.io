import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/components.css'
import '../styles/motion.css'
import './nexio-page.css'

import { h } from '../dom'
import { renderTopBar, syncAppBarScroll } from '../sections/appbar'
import { applyTheme, state, subscribe } from '../store'

const BASE = '/Nexio-Next/api'
const rootEl = document.getElementById('app')
if (!rootEl) throw new Error('缺少 #app 容器')
const root: HTMLElement = rootEl

function copyText(text: string): Promise<void> {
  return navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('clipboard unavailable'))
}

function sectionHead(index: string, title: string): HTMLElement {
  return h('div', { class: 'nx-head' }, [
    h('span', { class: 'nx-idx mono', text: index }),
    h('h2', { text: title }),
    h('span', { class: 'nx-rule' }),
  ])
}

function render(): void {
  document.title = 'Nexio Next · 自建云端'
  const overline = h('p', { class: 'nx-overline mono', text: '~/Nexio-Next — 课表云端' })
  const title = h('h1', { class: 'nx-title', text: 'Nexio Next' })
  const lede = h('p', { class: 'nx-lede', text: '课表分享口令、应用反馈与开发进度。你的课表数据只在生成口令时上传，默认 30 分钟后自动过期。' })

  const codeInput = h('input', { class: 'nx-input', id: 'share-code', placeholder: '输入 12 位分享口令', autocomplete: 'off' })
  const loadBtn = h('button', { class: 'nx-btn nx-btn--primary', type: 'button', text: '取回课表' })
  const shareStatus = h('p', { class: 'nx-status mono', role: 'status', text: '' })
  const shareResult = h('div', { class: 'nx-result', hidden: true })

  const feedbackTitle = h('input', { class: 'nx-input', placeholder: '标题（最多 80 字）', maxlength: '80' })
  const feedbackType = h('select', { class: 'nx-input' }, [
    h('option', { value: 'bug', text: '问题反馈' }),
    h('option', { value: 'feature', text: '功能建议' }),
  ])
  const feedbackBody = h('textarea', { class: 'nx-textarea', placeholder: '正文（5–2000 字）', maxlength: '2000' })
  const feedbackEmail = h('input', { class: 'nx-input', placeholder: '邮箱（可选，用于重装后找回）', type: 'email' })
  const feedbackBtn = h('button', { class: 'nx-btn nx-btn--primary', type: 'button', text: '提交反馈' })
  const feedbackStatus = h('p', { class: 'nx-status mono', role: 'status', text: '' })
  const roadmap = h('div', { class: 'nx-roadmap' })

  const deviceId = (() => {
    try {
      const existing = localStorage.getItem('nexio-next:device')
      if (existing) return existing
      const id = crypto.randomUUID().replace(/-/g, '')
      localStorage.setItem('nexio-next:device', id)
      return id
    } catch {
      return (crypto.randomUUID?.() ?? String(Date.now())).replace(/-/g, '').slice(0, 64)
    }
  })()

  const setStatus = (el: HTMLElement, text: string, error = false): void => {
    el.textContent = text
    el.dataset.kind = error ? 'error' : 'info'
  }

  const loadShare = async (): Promise<void> => {
    const code = codeInput.value.trim()
    if (!code) {
      setStatus(shareStatus, '请输入分享口令', true)
      return
    }
    setStatus(shareStatus, '正在取回…')
    shareResult.hidden = true
    try {
      const response = await fetch(`${BASE}/share?code=${encodeURIComponent(code)}`)
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean
        schedule_name?: string
        schedule_data?: { courses?: Array<Record<string, unknown>>; settings?: { total_weeks?: number } }
        error?: string
      } | null
      if (!response.ok || !data?.ok || !data.schedule_data) {
        setStatus(shareStatus, data?.error || '口令不存在或已过期', true)
        return
      }
      const courses = Array.isArray(data.schedule_data.courses) ? data.schedule_data.courses : []
      shareResult.hidden = false
      shareResult.replaceChildren(
        h('p', { class: 'nx-result__name', text: data.schedule_name || '我的课表' }),
        h('p', { class: 'nx-result__meta mono', text: `${courses.length} 门课程 · ${data.schedule_data.settings?.total_weeks ?? '—'} 周` }),
        h('div', { class: 'nx-course-list' }, courses.slice(0, 24).map((course) => h('div', { class: 'nx-course' }, [
          h('span', { class: 'nx-course__name', text: String(course.name ?? '未命名课程') }),
          h('span', { class: 'nx-course__meta mono', text: `${String(course.teacher ?? '')} · ${String(course.classroom ?? '')}`.trim() }),
        ]))),
        (() => {
          const copy = h('button', { class: 'nx-btn', type: 'button', text: '复制课表 JSON' })
          copy.addEventListener('click', () => {
            void copyText(JSON.stringify(data.schedule_data)).then(() => setStatus(shareStatus, '已复制课表 JSON'))
          })
          return copy
        })(),
      )
      setStatus(shareStatus, '已取回')
    } catch {
      setStatus(shareStatus, '网络异常，请稍后再试', true)
    }
  }
  loadBtn.addEventListener('click', () => void loadShare())
  codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') void loadShare()
  })

  const submitFeedback = async (): Promise<void> => {
    const title = feedbackTitle.value.trim()
    const content = feedbackBody.value.trim()
    if (!title || content.length < 5) {
      setStatus(feedbackStatus, '请填写标题，正文至少 5 个字', true)
      return
    }
    setStatus(feedbackStatus, '正在提交…')
    try {
      const response = await fetch(`${BASE}/feedback`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          device_id: deviceId,
          type: feedbackType.value,
          title,
          content,
          email: feedbackEmail.value.trim(),
          app_version: 'web',
          platform: 'web',
          locale: state.lang === 'zh' ? 'zh-CN' : 'en',
        }),
      })
      const data = (await response.json().catch(() => null)) as { id?: string; error?: string } | null
      if (!response.ok || !data?.id) {
        setStatus(feedbackStatus, data?.error || '提交失败', true)
        return
      }
      feedbackTitle.value = ''
      feedbackBody.value = ''
      feedbackEmail.value = ''
      setStatus(feedbackStatus, `已提交，编号 ${data.id}`)
    } catch {
      setStatus(feedbackStatus, '网络异常，请稍后再试', true)
    }
  }
  feedbackBtn.addEventListener('click', () => void submitFeedback())

  const loadRoadmap = async (): Promise<void> => {
    try {
      const response = await fetch(`${BASE}/feedback/roadmap?limit=20&offset=0`)
      const data = (await response.json().catch(() => null)) as { records?: Array<Record<string, unknown>> } | null
      const records = Array.isArray(data?.records) ? data.records : []
      roadmap.replaceChildren(
        records.length
          ? h('div', { class: 'nx-roadmap__list' }, records.map((row) => h('article', { class: 'nx-roadmap__item' }, [
              h('div', { class: 'nx-roadmap__top' }, [
                h('span', { class: 'nx-roadmap__title', text: String(row.title ?? '') }),
                h('span', { class: 'nx-tag mono', text: String(row.status_label ?? row.status ?? '') }),
              ]),
              h('p', { class: 'nx-roadmap__summary', text: String(row.summary || row.status_note || '') }),
              h('p', { class: 'nx-roadmap__meta mono', text: `${String(row.type ?? '')} · ${String(row.version || '未安排版本')} · ${String(row.updated_at ?? '')}` }),
            ])))
          : h('p', { class: 'nx-empty', text: '暂无公开的开发进度' }),
      )
    } catch {
      roadmap.replaceChildren(h('p', { class: 'nx-empty', text: '开发进度加载失败' }))
    }
  }

  const page = h('main', { class: 'nx-page' }, [
    overline,
    title,
    lede,
    h('section', { class: 'nx-section' }, [
      sectionHead('01', '课表分享口令'),
      h('p', { class: 'nx-note', text: '在 Nexio Next 里生成分享口令后，在这里输入口令取回课表。默认有效期 30 分钟。' }),
      h('div', { class: 'nx-form-row' }, [codeInput, loadBtn]),
      shareStatus,
      shareResult,
    ]),
    h('section', { class: 'nx-section' }, [
      sectionHead('02', '应用内反馈'),
      h('p', { class: 'nx-note', text: '提交问题或功能建议；公开开发进度会显示在这里。' }),
      h('div', { class: 'nx-form' }, [
        h('div', { class: 'nx-form-row' }, [feedbackType, feedbackTitle]),
        feedbackBody,
        feedbackEmail,
        h('div', { class: 'nx-form-row' }, [feedbackBtn]),
        feedbackStatus,
      ]),
    ]),
    h('section', { class: 'nx-section' }, [
      sectionHead('03', '开发进度'),
      roadmap,
    ]),
    h('footer', { class: 'nx-footer mono' }, [h('a', { href: '/', text: '← 返回首页' })]),
  ])

  root.replaceChildren(renderTopBar('Nexio Next', '', '/'), page)
  syncAppBarScroll()
  void loadRoadmap()
}

document.documentElement.classList.add('nx-page-doc')
applyTheme()
document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
subscribe(render)
window.addEventListener('scroll', syncAppBarScroll, { passive: true })
render()
