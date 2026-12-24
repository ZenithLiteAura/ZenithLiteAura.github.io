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
    maxLength: 80,
    spellcheck: 'false',
  })
  const titleInput = h('input', {
    class: 'admin-input',
    type: 'text',
    placeholder: d['admin.nexioNoticeTitleField'],
    maxLength: 100,
  })
  const levelSelect = h('select', { class: 'admin-input admin-select' }, [
    h('option', { value: 'info', text: d['admin.nexioNoticeLevelInfo'] }),
    h('option', { value: 'warning', text: d['admin.nexioNoticeLevelWarning'] }),
    h('option', { value: 'critical', text: d['admin.nexioNoticeLevelCritical'] }),
  ])
  const contentInput = h('textarea', {
    class: 'admin-textarea',
    rows: '4',
    placeholder: d['admin.nexioNoticeContent'],
  })
  const countHint = h('p', { class: 'admin-hint mono', text: '' })
  const updateCount = (): void => {
    countHint.textContent = `${d['admin.nexioNoticeId'].split('（')[0].split(' (')[0]} ${idInput.value.length}/80 · ${d['admin.nexioNoticeTitleField']} ${titleInput.value.length}/100 · ${d['admin.nexioNoticeContent']} ${contentInput.value.length}/4000`
  }
  idInput.addEventListener('input', updateCount)
  titleInput.addEventListener('input', updateCount)
  contentInput.addEventListener('input', updateCount)
  updateCount()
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
    const notice = (result.data as { notice?: { id?: string; title?: string; content?: string; level?: string } | null } | null)?.notice
    idInput.value = notice?.id ?? ''
    titleInput.value = notice?.title ?? ''
    contentInput.value = notice?.content ?? ''
    levelSelect.value = notice?.level ?? 'info'
    updateCount()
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
          level: levelSelect.value,
        }),
      })
      if (result.ok) {
        const notice = (result.data as { notice?: { id?: string; level?: string } } | null)?.notice
        if (notice?.id) idInput.value = notice.id
        if (notice?.level) levelSelect.value = notice.level
        updateCount()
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
    h('p', { class: 'admin-hint', text: d['admin.nexioNoticeLevelHint'] }),
    h('div', { class: 'admin-grid' }, [
      field(d['admin.nexioNoticeId'], idInput),
      field(d['admin.nexioNoticeTitleField'], titleInput),
      field(d['admin.nexioNoticeLevelLabel'], levelSelect),
      field(d['admin.nexioNoticeContent'], contentInput),
    ]),
    countHint,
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
          maxLength: 300,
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

type UpdateConfigRow = {
  tag?: string
  name?: string
  notes?: string
  force?: boolean
  prerelease?: boolean
  sha256?: string
  size?: number
  urls?: { vps?: string; gitee?: string; github?: string; lanzou?: string }
  priority?: string[]
}

function updateCard(d: ReturnType<typeof dict>): HTMLElement {
  const tag = h('input', { class: 'admin-input', type: 'text', placeholder: 'v2.1.0' })
  const name = h('input', { class: 'admin-input', type: 'text', placeholder: d['admin.nexioUpdateNamePlaceholder'] })
  const notes = h('textarea', { class: 'admin-textarea', rows: '5', placeholder: d['admin.nexioUpdateNotesPlaceholder'], maxLength: 4000 })
  const force = h('input', { type: 'checkbox' })
  const prerelease = h('input', { type: 'checkbox' })
  const sha256 = h('input', { class: 'admin-input', type: 'text', placeholder: '64 位十六进制（可选）', spellcheck: 'false' })
  const size = h('input', { class: 'admin-input', type: 'number', placeholder: 'APK 字节大小（可选）', min: '0' })
  const priority = h('input', { class: 'admin-input', type: 'text', value: 'vps,gitee,github,lanzou' })
  const urlInputs: Record<string, HTMLInputElement> = {
    vps: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://zenithliteaura.site/Nexio-Next/releases/v.../app.apk' }),
    gitee: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://gitee.com/.../releases/download/.../app.apk' }),
    github: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://github.com/.../releases/download/.../app.apk' }),
    lanzou: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://...lanzou...' }),
  }
  const status = h('p', { class: 'admin-status', role: 'status' })
  const save = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: d['admin.nexioNoticeSave'] })
  const clear = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioUpdateClear'] })

  const fill = (cfg: UpdateConfigRow | null | undefined): void => {
    tag.value = cfg?.tag ?? ''
    name.value = cfg?.name ?? ''
    notes.value = cfg?.notes ?? ''
    force.checked = Boolean(cfg?.force)
    prerelease.checked = Boolean(cfg?.prerelease)
    sha256.value = cfg?.sha256 ?? ''
    size.value = cfg?.size ? String(cfg.size) : ''
    priority.value = (cfg?.priority ?? ['vps', 'gitee', 'github', 'lanzou']).join(',')
    urlInputs.vps.value = cfg?.urls?.vps ?? ''
    urlInputs.gitee.value = cfg?.urls?.gitee ?? ''
    urlInputs.github.value = cfg?.urls?.github ?? ''
    urlInputs.lanzou.value = cfg?.urls?.lanzou ?? ''
  }

  const load = async (): Promise<void> => {
    const res = await request(`${NEXIO_ADMIN_API}/update`)
    if (!res.ok) {
      status.textContent = `${d['admin.saveFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
      return
    }
    fill((res.data as { update?: UpdateConfigRow | null } | null)?.update)
  }
  void load()

  save.addEventListener('click', () => {
    void (async () => {
      save.setAttribute('disabled', '')
      status.textContent = d['admin.saving']
      const res = await request(`${NEXIO_ADMIN_API}/update`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tag: tag.value.trim(),
          name: name.value.trim(),
          notes: notes.value.trim(),
          force: force.checked,
          prerelease: prerelease.checked,
          sha256: sha256.value.trim(),
          size: size.value.trim() ? Number(size.value.trim()) : 0,
          urls: {
            vps: urlInputs.vps.value.trim(),
            gitee: urlInputs.gitee.value.trim(),
            github: urlInputs.github.value.trim(),
            lanzou: urlInputs.lanzou.value.trim(),
          },
          priority: priority.value.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      })
      if (res.ok) {
        const u = (res.data as { update?: UpdateConfigRow } | null)?.update
        if (u) fill(u)
        status.textContent = d['admin.nexioUpdateSaved']
      } else {
        status.textContent = `${d['admin.saveFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
      }
      save.removeAttribute('disabled')
    })()
  })

  clear.addEventListener('click', () => {
    void (async () => {
      const res = await request(`${NEXIO_ADMIN_API}/update`, { method: 'DELETE' })
      if (res.ok) {
        fill(null)
        status.textContent = d['admin.nexioNoticeCleared']
      }
    })()
  })

  // APK 直传 VPS 控件
  const fileInput = h('input', { class: 'admin-input', type: 'file', accept: '.apk,application/vnd.android.package-archive' })
  const uploadBtn = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioUpdateUpload'] })
  uploadBtn.addEventListener('click', () => {
    const file = fileInput.files?.[0]
    if (!file) {
      status.textContent = d['admin.nexioUpdateChooseFirst']
      return
    }
    if (!tag.value.trim()) {
      status.textContent = d['admin.nexioUpdateNeedTag']
      return
    }
    void (async () => {
      uploadBtn.setAttribute('disabled', '')
      status.textContent = d['admin.nexioUpdateUploading']
      const reader = new FileReader()
      reader.onerror = () => {
        status.textContent = d['admin.nexioUpdateUploadFailed']
        uploadBtn.removeAttribute('disabled')
      }
      reader.onload = async () => {
        try {
          const resultStr = String(reader.result || '')
          const base64 = resultStr.slice(resultStr.indexOf(',') + 1)
          const res = await request(`${NEXIO_ADMIN_API}/update/upload-apk`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tag: tag.value.trim(), base64 }),
          })
          if (res.ok) {
            const data = res.data as { url: string; sha256: string; size: number }
            urlInputs.vps.value = data.url
            sha256.value = data.sha256
            size.value = String(data.size)
            status.textContent = d['admin.nexioUpdateUploaded']
          } else {
            status.textContent = `${d['admin.nexioUpdateUploadFailed']}（${(res.data as { error?: string } | null)?.error ?? res.status}）`
          }
        } finally {
          uploadBtn.removeAttribute('disabled')
        }
      }
      reader.readAsDataURL(file)
    })()
  })

  return h('section', { class: 'admin-block admin-update-block' }, [
    h('h2', { class: 'admin-block__title', text: d['admin.nexioUpdateTitle'] }),
    h('p', { class: 'admin-hint', text: d['admin.nexioUpdateHint'] }),
    h('div', { class: 'admin-grid' }, [
      field(d['admin.nexioUpdateTag'], tag),
      field(d['admin.nexioUpdateName'], name),
      field(d['admin.nexioUpdatePriority'], priority),
      field(d['admin.nexioUpdateSha256'], sha256),
      field(d['admin.nexioUpdateSize'], size),
      h('div', { class: 'admin-grid' }, [
        field(d['admin.nexioUpdateForce'], h('label', { class: 'admin-check' }, [force, h('span', { text: d['admin.nexioUpdateForce'] })])),
        field(d['admin.nexioUpdatePrerelease'], h('label', { class: 'admin-check' }, [prerelease, h('span', { text: d['admin.nexioUpdatePrerelease'] })])),
      ]),
      field(d['admin.nexioUpdateNotes'], notes),
    ]),
    h('h3', { class: 'admin-stats-sub', text: d['admin.nexioUpdateUrlsTitle'] }),
    h('div', { class: 'admin-grid' }, [
      field('vps（VPS 直链，优先推荐）', urlInputs.vps),
      field('gitee（Gitee Release 直链）', urlInputs.gitee),
      field('github（GitHub Release 直链）', urlInputs.github),
      field('lanzou（蓝奏云分享页，网页打开下载）', urlInputs.lanzou),
    ]),
    h('div', { class: 'admin-block', style: 'margin-top:.8rem;padding:.75rem' }, [
      h('h3', { class: 'admin-stats-sub', text: d['admin.nexioUpdateUploadTitle'] }),
      h('div', { class: 'admin-actions' }, [fileInput, uploadBtn]),
      h('p', { class: 'admin-hint', text: d['admin.nexioUpdateUploadHint'] }),
    ]),
    h('div', { class: 'admin-actions' }, [save, clear]),
    status,
  ])
}

export function renderUpdatePanel(d: ReturnType<typeof dict>): HTMLElement {
  return h('div', { class: 'admin-nexio-wrap' }, [updateCard(d)])
}

export { ADMIN_API_BASE }
