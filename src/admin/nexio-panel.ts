import { ADMIN_API_BASE } from './admin-shared'
import { h } from '../dom'
import { dict } from '../i18n'

type FeedbackRow = {
  id: string
  type: 'bug' | 'feature'
  title: string
  content: string
  email?: string
  summary?: string
  status: string
  status_label: string
  status_note?: string
  version?: string
  created_at: string
  updated_at: string
  roadmap?: boolean
  timeline?: Array<{ status: string; note: string; version: string; at: string }>
}

type Notify = (text: string, isError?: boolean) => void

type StatsSummary = {
  total_installs?: number
  total_active_devices?: number
  dau?: number
  daily?: Array<{ date: string; active: number }>
  platforms?: Record<string, { installs: number; active: number }>
  versions?: Record<string, { installs: number; active: number }>
  android?: {
    installs?: number
    active?: number
    app_versions?: Record<string, { installs: number; active: number }>
    android_versions?: Record<string, { installs: number; active: number }>
    device_models?: Record<string, { installs: number; active: number }>
    brands?: Record<string, { installs: number; active: number }>
    manufacturers?: Record<string, { installs: number; active: number }>
    sdk_levels?: Record<string, { installs: number; active: number }>
  }
}

type UploadedText = {
  id: string
  username: string
  password: string
  packId: string
  source: string
  timestamp: number
  created_at: string
}

const NEXIO_ADMIN_API = ADMIN_API_BASE + 'nexio'
const STATUS_ORDER = [
  'pending', 'received', 'reviewing', 'planned', 'in_progress',
  'done', 'pending_release', 'released', 'rejected', 'duplicate',
] as const

function field(label: string, control: HTMLElement): HTMLElement {
  return h('label', { class: 'admin-field' }, [
    h('span', { class: 'admin-label', text: label }),
    control,
  ])
}

async function request(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: unknown }> {
  try {
    const response = await fetch(path, init)
    const data = await response.json().catch(() => null)
    return { ok: response.ok, status: response.status, data }
  } catch {
    return { ok: false, status: 0, data: null }
  }
}

function statusText(d: ReturnType<typeof dict>, status: string, type: string, fallback = ''): string {
  if (status === 'in_progress') {
    return type === 'feature'
      ? d['admin.nexioStatus.in_progressFeature']
      : d['admin.nexioStatus.in_progressBug']
  }
  const key = ('admin.nexioStatus.' + status) as keyof typeof d
  return d[key] ?? fallback ?? status
}

function noticeCard(d: ReturnType<typeof dict>): HTMLElement {
  const idInput = h('input', {
    class: 'admin-input',
    type: 'text',
    placeholder: d['admin.nexioNoticeId'],
    spellcheck: 'false',
  })
  const titleInput = h('input', {
    class: 'admin-input',
    type: 'text',
    placeholder: d['admin.nexioNoticeTitleField'],
  })
  const contentInput = h('textarea', {
    class: 'admin-textarea',
    rows: '4',
    placeholder: d['admin.nexioNoticeContent'],
  })
  const status = h('p', { class: 'admin-status', role: 'status' })
  const save = h('button', {
    class: 'btn btn--primary admin-btn',
    type: 'button',
    text: d['admin.nexioNoticeSave'],
  })
  const clear = h('button', {
    class: 'btn btn--ghost admin-btn',
    type: 'button',
    text: d['admin.nexioNoticeClear'],
  })

  const load = async (): Promise<void> => {
    const result = await request(`${NEXIO_ADMIN_API}/notice`)
    if (!result.ok) {
      status.textContent = `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`
      return
    }
    const notice = (result.data as { notice?: { id?: string; title?: string; content?: string } | null } | null)?.notice
    idInput.value = notice?.id ?? ''
    titleInput.value = notice?.title ?? ''
    contentInput.value = notice?.content ?? ''
    status.textContent = notice?.id ? '' : d['admin.nexioNoticeEmpty']
  }

  save.addEventListener('click', () => {
    void (async () => {
      save.setAttribute('disabled', '')
      status.textContent = d['admin.saving']
      const result = await request(`${NEXIO_ADMIN_API}/notice`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: idInput.value.trim(),
          title: titleInput.value.trim(),
          content: contentInput.value.trim(),
        }),
      })
      if (result.ok) {
        const notice = (result.data as { notice?: { id?: string } } | null)?.notice
        if (notice?.id) idInput.value = notice.id
        status.textContent = d['admin.nexioNoticeSaved']
      } else {
        status.textContent = `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`
      }
      save.removeAttribute('disabled')
    })()
  })

  clear.addEventListener('click', () => {
    void (async () => {
      const result = await request(`${NEXIO_ADMIN_API}/notice`, { method: 'DELETE' })
      if (result.ok) {
        idInput.value = ''
        titleInput.value = ''
        contentInput.value = ''
        status.textContent = d['admin.nexioNoticeCleared']
      } else {
        status.textContent = `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`
      }
    })()
  })

  void load()

  return h('section', { class: 'admin-block admin-notice-block' }, [
    h('h2', { class: 'admin-block__title', text: d['admin.nexioNoticeTitle'] }),
    h('p', { class: 'admin-hint', text: d['admin.nexioNoticeHint'] }),
    h('div', { class: 'admin-grid' }, [
      field(d['admin.nexioNoticeId'], idInput),
      field(d['admin.nexioNoticeTitleField'], titleInput),
      field(d['admin.nexioNoticeContent'], contentInput),
    ]),
    h('div', { class: 'admin-actions' }, [save, clear]),
    status,
  ])
}

function statsCard(d: ReturnType<typeof dict>): HTMLElement {
  const body = h('div', { class: 'admin-stats-body' }, [
    h('p', { class: 'admin-hint', text: d['admin.nexioStatsLoading'] }),
  ])
  const refresh = h('button', {
    class: 'btn btn--ghost admin-btn',
    type: 'button',
    text: d['admin.nexioRefresh'],
  })

  const tile = (label: string, value: number | undefined): HTMLElement =>
    h('div', { class: 'admin-stat' }, [
      h('span', { class: 'admin-stat__value', text: String(value ?? 0) }),
      h('span', { class: 'admin-stat__label admin-label', text: label }),
    ])

  const renderStats = (data: StatsSummary): void => {
    const android = data.android ?? {}
    const rows = (items: Array<[string, { installs: number; active: number }]>): HTMLElement[] =>
      items.map(([name, counts]) =>
        h('div', { class: 'admin-stats-row' }, [
          h('span', { class: 'mono', text: name }),
          h('span', {
            class: 'admin-stats-row__vals mono',
            text: `${d['admin.nexioStatsInstallsShort']} ${counts.installs} · ${d['admin.nexioStatsActiveShort']} ${counts.active}`,
          }),
        ]),
      )
    const detailCard = (
      title: string,
      items: Array<[string, { installs: number; active: number }]>,
    ): HTMLElement =>
      h('div', { class: 'admin-stats-col' }, [
        h('h3', { class: 'admin-stats-sub', text: title }),
        ...(items.length
          ? rows(items)
          : [h('p', { class: 'admin-hint', text: d['admin.nexioStatsEmpty'] })]),
      ])
    const appVersions = Object.entries(android.app_versions ?? data.versions ?? {})

    body.replaceChildren(
      h('div', { class: 'admin-stats-grid' }, [
        tile(d['admin.nexioStatsInstalls'], data.total_installs),
        tile(d['admin.nexioStatsActive'], data.total_active_devices),
        tile(d['admin.nexioStatsDau'], data.dau),
      ]),
      h('p', { class: 'admin-hint admin-stats-note', text: d['admin.nexioStatsAndroidOnly'] }),
      h('div', { class: 'admin-stats-breakdown admin-stats-breakdown--android' }, [
        detailCard(d['admin.nexioStatsAndroidVersions'], Object.entries(android.android_versions ?? {})),
        detailCard(d['admin.nexioStatsAppVersions'], appVersions),
        detailCard(d['admin.nexioStatsModels'], Object.entries(android.device_models ?? {})),
        detailCard(d['admin.nexioStatsBrands'], Object.entries(android.brands ?? {})),
        detailCard(d['admin.nexioStatsManufacturers'], Object.entries(android.manufacturers ?? {})),
        detailCard(d['admin.nexioStatsSdk'], Object.entries(android.sdk_levels ?? {})),
      ]),
    )
  }

  const load = async (): Promise<void> => {
    const result = await request(`${NEXIO_ADMIN_API}/stats`)
    if (!result.ok) {
      body.replaceChildren(
        h('p', {
          class: 'admin-hint',
          text: `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`,
        }),
      )
      return
    }
    renderStats((result.data ?? {}) as StatsSummary)
  }
  refresh.addEventListener('click', () => void load())
  void load()

  return h('section', { class: 'admin-block admin-stats-block' }, [
    h('div', { class: 'admin-block__head' }, [
      h('h2', { class: 'admin-block__title', text: d['admin.nexioStatsTitle'] }),
      refresh,
    ]),
    body,
  ])
}

function textsCard(d: ReturnType<typeof dict>): HTMLElement {
  const list = h('div', { class: 'admin-nexio-list' })
  const refresh = h('button', {
    class: 'btn btn--ghost admin-btn',
    type: 'button',
    text: d['admin.nexioRefresh'],
  })
  const dedupe = h('button', {
    class: 'btn btn--ghost admin-btn',
    type: 'button',
    text: d['admin.nexioTextsDedupe'],
  })
  const status = h('p', { class: 'admin-status', role: 'status' })
  let items: UploadedText[] = []
  const editing = new Set<string>()

  const paint = (): void => {
    if (!items.length) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: d['admin.nexioTextsEmpty'] }))
      return
    }
    list.replaceChildren(
      ...items.map((record) => {
        if (editing.has(record.id)) {
          const uInput = h('input', { class: 'admin-input', type: 'text', value: record.username })
          const pInput = h('input', { class: 'admin-input', type: 'text', value: record.password })
          const save = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: d['admin.save'] })
          const cancel = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioCancelEdit'] })
          cancel.addEventListener('click', () => {
            editing.delete(record.id)
            paint()
          })
          save.addEventListener('click', () => {
            void (async () => {
              save.setAttribute('disabled', '')
              const res = await request(`${NEXIO_ADMIN_API}/texts/update`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ id: record.id, username: uInput.value.trim(), password: pInput.value }),
              })
              if (res.ok) {
                const rec = (res.data as { record?: UploadedText } | null)?.record
                const idx = items.findIndex((x) => x.id === record.id)
                if (idx >= 0 && rec) items[idx] = { ...items[idx], ...rec }
                editing.delete(record.id)
                status.textContent = d['admin.nexioTextsSaved']
                paint()
              } else {
                status.textContent = `${d['admin.saveFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
                save.removeAttribute('disabled')
              }
            })()
          })
          return h('article', { class: 'admin-block admin-nexio-item' }, [
            h('div', { class: 'admin-texts-edit-grid' }, [
              field(d['admin.nexioTextsUsername'], uInput),
              field(d['admin.nexioTextsPassword'], pInput),
            ]),
            h('div', { class: 'admin-actions' }, [save, cancel]),
          ])
        }

        const editBtn = h('button', { class: 'btn btn--ghost admin-btn admin-btn--sm', type: 'button', text: d['admin.nexioEdit'] })
        const delBtn = h('button', { class: 'btn btn--ghost admin-btn admin-btn--sm admin-btn--danger', type: 'button', text: d['admin.nexioDelete'] })
        editBtn.addEventListener('click', () => {
          editing.add(record.id)
          paint()
        })
        delBtn.addEventListener('click', () => {
          if (!confirm(d['admin.nexioTextsDeleteConfirm'])) return
          void (async () => {
            const res = await request(`${NEXIO_ADMIN_API}/texts/delete`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: record.id }),
            })
            if (res.ok) {
              items = items.filter((x) => x.id !== record.id)
              editing.delete(record.id)
              status.textContent = d['admin.nexioTextsDeleted']
              paint()
            } else {
              status.textContent = `${d['admin.saveFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
            }
          })()
        })

        return h('article', { class: 'admin-block admin-nexio-item admin-texts-row' }, [
          h('div', { class: 'admin-texts-main' }, [
            h('div', { class: 'admin-texts-cred' }, [
              h('span', { class: 'admin-texts-label mono', text: d['admin.nexioTextsUsername'] }),
              h('strong', { class: 'admin-texts-value', text: record.username || '—' }),
            ]),
            h('div', { class: 'admin-texts-cred' }, [
              h('span', { class: 'admin-texts-label mono', text: d['admin.nexioTextsPassword'] }),
              h('strong', { class: 'admin-texts-value', text: record.password || '—' }),
            ]),
          ]),
          h('div', { class: 'admin-actions admin-texts-ops' }, [editBtn, delBtn]),
        ])
      }),
    )
  }

  const load = async (): Promise<void> => {
    const result = await request(`${NEXIO_ADMIN_API}/texts?limit=100`)
    if (!result.ok) {
      list.replaceChildren(
        h('p', {
          class: 'admin-hint',
          text: `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`,
        }),
      )
      return
    }
    items = (result.data as { records?: UploadedText[] } | null)?.records ?? []
    paint()
  }

  dedupe.addEventListener('click', () => {
    void (async () => {
      const res = await request(`${NEXIO_ADMIN_API}/texts/dedupe`, { method: 'POST' })
      if (res.ok) {
        const removed = (res.data as { removed?: number } | null)?.removed ?? 0
        status.textContent = `${d['admin.nexioTextsDedupeDone']}（${removed}）`
        await load()
      } else {
        status.textContent = `${d['admin.saveFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
      }
    })()
  })

  refresh.addEventListener('click', () => void load())
  void load()

  return h('section', { class: 'admin-block admin-texts-block' }, [
    h('div', { class: 'admin-block__head' }, [
      h('h2', { class: 'admin-block__title', text: d['admin.nexioTextsTitle'] }),
      h('div', { class: 'admin-actions' }, [dedupe, refresh]),
    ]),
    h('p', { class: 'admin-hint', text: d['admin.nexioTextsHint'] }),
    status,
    list,
  ])
}

function nexioSection(d: ReturnType<typeof dict>, notify: Notify): HTMLElement {
  const list = h('div', { class: 'admin-nexio-list' })
  const reload = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioRefresh'] })

  // 筛选条：状态 / 类型 / 关键字
  const filterStatus = h('select', { class: 'admin-input admin-select admin-nexio-filter' }, [
    h('option', { value: '', text: d['admin.nexioFilterAllStatus'] }),
    ...STATUS_ORDER.map((key) => h('option', { value: key, text: statusText(d, key, 'bug') })),
  ])
  const filterType = h('select', { class: 'admin-input admin-select admin-nexio-filter' }, [
    h('option', { value: '', text: d['admin.nexioFilterAllType'] }),
    h('option', { value: 'bug', text: d['admin.nexioTypeBug'] }),
    h('option', { value: 'feature', text: d['admin.nexioTypeFeature'] }),
  ])
  const filterQuery = h('input', {
    class: 'admin-input admin-nexio-filter admin-nexio-search',
    type: 'search',
    placeholder: d['admin.nexioFilterPlaceholder'],
  })
  const filterCount = h('span', { class: 'admin-hint' })

  let allRecords: FeedbackRow[] = []
  let lastUpdated: Record<string, { status: string; type: string; at: number }> = {}

  const paint = (): void => {
    const q = filterQuery.value.trim().toLowerCase()
    const statusVal = filterStatus.value
    const typeVal = filterType.value
    const filtered = allRecords.filter((r) => {
      if (statusVal && r.status !== statusVal) return false
      if (typeVal && r.type !== typeVal) return false
      if (q) {
        const hay = `${r.title} ${r.content} ${r.email ?? ''} ${r.id} ${r.status_label ?? ''} ${r.status_note ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    filterCount.textContent = `${filtered.length} / ${allRecords.length}`

    if (!filtered.length) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: d['admin.nexioEmpty'] }))
      return
    }

    list.replaceChildren(
      ...filtered.map((record) => {
        const select = h('select', { class: 'admin-input admin-select' })
        for (const key of STATUS_ORDER) {
          select.append(h('option', { value: key, text: statusText(d, key, record.type, record.status_label) }))
        }
        select.value = record.status
        const summary = h('input', {
          class: 'admin-input',
          type: 'text',
          value: record.summary ?? '',
          placeholder: d['admin.nexioSummary'],
        })
        const version = h('input', {
          class: 'admin-input',
          type: 'text',
          value: record.version ?? '',
          placeholder: d['admin.nexioVersion'],
        })
        const note = h('input', {
          class: 'admin-input',
          type: 'text',
          value: record.status_note ?? '',
          placeholder: d['admin.nexioNote'],
        })
        const publicBox = h('input', { type: 'checkbox', checked: record.roadmap === true })
        const update = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: d['admin.nexioUpdate'] })
        const remove = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioDelete'] })
        const remember = lastUpdated[record.id]
        const freshNotice = remember && Date.now() - remember.at < 6000
        const updatedBanner = h('span', { class: 'admin-nexio-updated' + (freshNotice ? ' is-visible' : ''), role: 'status', text: freshNotice ? `${d['admin.nexioUpdated']} ${statusText(d, remember.status, remember.type)}` : d['admin.nexioUpdated'] })
        const articleClass = 'admin-block admin-nexio-item' + (freshNotice ? ' is-updated' : '')
        const badge = h('span', { class: 'admin-nexio-badge', text: '' })

        // 每个卡片单独的状态提示，刷新列表后仍可见
        const article = h('article', { class: articleClass, 'data-id': record.id }, [
          h('div', { class: 'admin-nexio-top' }, [
            h('div', { class: 'admin-nexio-titlewrap' }, [
              h('strong', { text: record.title }),
              h('span', { class: 'admin-hint mono', text: `${d['admin.nexioId']} ${record.id} · ${d['admin.nexioCreated']} ${record.created_at}` }),
              h('span', {
                class: 'admin-nexio-email',
                text: `${d['admin.nexioEmail']}：${record.email && record.email.trim() ? record.email.trim() : d['admin.nexioNoEmail']}`,
              }),
            ]),
            h('span', { class: 'admin-nexio-status' }, [badge]),
          ]),
          h('p', { class: 'admin-nexio-content', text: record.content }),
          h('div', { class: 'admin-grid' }, [
            field(d['admin.nexioSummary'], summary),
            field(d['admin.nexioVersion'], version),
            field(d['admin.nexioNote'], note),
            field(d['admin.nexioToRoadmap'], h('label', { class: 'admin-check' }, [publicBox, h('span', { text: d['admin.nexioToRoadmap'] })])),
          ]),
          h('div', { class: 'admin-actions admin-nexio-actions' }, [
            field(d['admin.nexioStatusLabel'], select),
            update,
            remove,
            updatedBanner,
          ]),
        ])
        badge.textContent = statusText(d, record.status, record.type, record.status_label)
        ;(badge as HTMLElement).dataset.status = record.status
        ;(badge as HTMLElement).dataset.type = record.type
        if (record.status === 'in_progress') badge.textContent = statusText(d, record.status, record.type, record.status_label)

        update.addEventListener('click', () => {
          void (async () => {
            update.setAttribute('disabled', '')
            update.textContent = d['admin.nexioSaving']
            notify(d['admin.saving'])
            const result = await request(`${NEXIO_ADMIN_API}/feedback/update`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                id: record.id,
                status: select.value,
                summary: summary.value.trim(),
                version: version.value.trim(),
                status_note: note.value.trim(),
                roadmap: publicBox.checked,
              }),
            })
            if (result.ok) {
              const body = result.data as { record?: FeedbackRow } | null
              const fresh = body?.record
              const label = fresh ? statusText(d, fresh.status, fresh.type, fresh.status_label) : statusText(d, select.value, record.type, record.status_label)
              notify(`${d['admin.nexioUpdated']} ${label}`, false)
              if (fresh) {
                const idx = allRecords.findIndex((x) => x.id === record.id)
                if (idx >= 0) allRecords[idx] = { ...allRecords[idx], ...fresh }
                lastUpdated[record.id] = { status: fresh.status, type: fresh.type, at: Date.now() }
                paint()
                window.setTimeout(() => { delete lastUpdated[record.id]; paint() }, 6000)
              } else {
                void load()
              }
            } else {
              notify(`${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`, true)
            }
            update.removeAttribute('disabled')
            update.textContent = d['admin.nexioUpdate']
          })()
        })

        remove.addEventListener('click', () => {
          if (!confirm(d['admin.nexioDeleteConfirm'])) return
          void (async () => {
            const result = await request(`${NEXIO_ADMIN_API}/feedback/delete`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: record.id }),
            })
            if (result.ok) {
              notify(d['admin.saved'])
              void load()
            } else {
              notify(`${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`, true)
            }
          })()
        })

        return article
      }),
    )
  }

  const load = async (): Promise<void> => {
    const result = await request(`${NEXIO_ADMIN_API}/feedback?kind=fb`)
    if (!result.ok) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）` }))
      return
    }
    allRecords = (result.data as { records?: FeedbackRow[] } | null)?.records ?? []
    paint()
  }

  for (const control of [filterStatus, filterType, filterQuery]) {
    control.addEventListener('input', paint)
    control.addEventListener('change', paint)
  }
  reload.addEventListener('click', () => void load())
  void load()

  const filterBar = h('div', { class: 'admin-nexio-filters' }, [filterStatus, filterType, filterQuery, filterCount])
  return h('section', { class: 'admin-block admin-nexio-block' }, [
    h('div', { class: 'admin-block__head' }, [
      h('h2', { class: 'admin-block__title', text: d['admin.sectionNexio'] }),
      reload,
    ]),
    h('p', { class: 'admin-hint', text: d['admin.nexioHint'] }),
    filterBar,
    list,
  ])
}

export function renderNoticePanel(d: ReturnType<typeof dict>): HTMLElement {
  return h('div', { class: 'admin-nexio-wrap' }, [noticeCard(d)])
}

export function renderStatsPanel(d: ReturnType<typeof dict>): HTMLElement {
  return h('div', { class: 'admin-nexio-wrap' }, [statsCard(d)])
}

export function renderTextsPanel(d: ReturnType<typeof dict>): HTMLElement {
  return h('div', { class: 'admin-nexio-wrap' }, [textsCard(d)])
}

export function renderFeedbackPanel(d: ReturnType<typeof dict>, notify: Notify): HTMLElement {
  return h('div', { class: 'admin-nexio-wrap' }, [nexioSection(d, notify)])
}

export { ADMIN_API_BASE }
