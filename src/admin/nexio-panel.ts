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
  pending_user_reply?: boolean
  messages?: Array<{
    id: string
    role: 'user' | 'official'
    text: string
    files?: Array<{ id: string; name: string; size: number; mime: string; url: string }>
    created_at: string
  }>
  files?: Array<{ id: string; name: string; size: number; mime: string; url: string }>
  timeline?: Array<{ status: string; note: string; version: string; at: string }>
}

type Notify = (text: string, isError?: boolean) => void

type StatsSummary = {
  total_installs?: number
  total_active_devices?: number
  dau?: number
  daily?: Array<{ date: string; active: number }>
  recent_active?: Array<{
    device_hash: string
    date: string
    recorded_at: string
    app_version: string
    device_model: string
    platform: string
  }>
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

type VersionSort = 'active' | 'version'

/** 取版本号开头的数字段（忽略 v 前缀与 -stable / -test 等后缀）；解析不出数字的返回 null。 */
function versionParts(version: string): number[] | null {
  const match = /^v?(\d+(?:\.\d+)*)/i.exec(version.trim())
  if (!match) return null
  return match[1].split('.').map((n) => Number(n))
}

/** 版本号从高到低：先逐段比数字（2.0.12 > 2.0.5，不会按字符串把 9 排到 10 前面），同号时正式版排在预发布版前面。 */
function compareVersionsDesc(a: string, b: string): number {
  const pa = versionParts(a)
  const pb = versionParts(b)
  if (!pa || !pb) return pa ? -1 : pb ? 1 : b.localeCompare(a)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0)
    if (diff !== 0) return diff
  }
  const rank = (v: string): number => {
    const suffix = v.trim().replace(/^v?\d+(?:\.\d+)*/i, '').replace(/^[-_.]/, '').toLowerCase()
    return suffix === '' || suffix === 'stable' ? 1 : 0
  }
  const byRank = rank(b) - rank(a)
  return byRank !== 0 ? byRank : b.localeCompare(a)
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
  // 应用版本的排序方式：默认按活跃设备数降序，可切到按版本号从高到低；刷新数据后保持当前选择
  let appVersionSort: VersionSort = 'active'
  let lastData: StatsSummary | null = null

  const tile = (label: string, value: number | undefined): HTMLElement =>
    h('div', { class: 'admin-stat' }, [
      h('span', { class: 'admin-stat__value', text: String(value ?? 0) }),
      h('span', { class: 'admin-stat__label admin-label', text: label }),
    ])

  const renderStats = (data: StatsSummary): void => {
    lastData = data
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
      control?: HTMLElement,
    ): HTMLElement =>
      h('div', { class: 'admin-stats-col' }, [
        h('div', { class: 'admin-stats-col__head' }, [
          h('h3', { class: 'admin-stats-sub', text: title }),
          ...(control ? [control] : []),
        ]),
        ...(items.length
          ? rows(items)
          : [h('p', { class: 'admin-hint', text: d['admin.nexioStatsEmpty'] })]),
      ])

    // 应用版本：两种排序 —— 活跃设备数降序 / 版本号从高到低
    const sortOptions: Array<{ key: VersionSort; label: string }> = [
      { key: 'active', label: d['admin.nexioStatsSortActive'] },
      { key: 'version', label: d['admin.nexioStatsSortVersion'] },
    ]
    const sortButtons = sortOptions.map((option) =>
      h('button', {
        class: 'admin-sort-btn' + (appVersionSort === option.key ? ' is-active' : ''),
        type: 'button',
        'aria-pressed': appVersionSort === option.key ? 'true' : 'false',
        'data-sort': option.key,
        text: option.label,
      }),
    )
    sortButtons.forEach((button, index) => {
      button.addEventListener('click', () => {
        const next = sortOptions[index].key
        if (next === appVersionSort) return
        appVersionSort = next
        sortButtons.forEach((btn, i) => {
          const on = sortOptions[i].key === appVersionSort
          btn.classList.toggle('is-active', on)
          btn.setAttribute('aria-pressed', on ? 'true' : 'false')
        })
        if (lastData) renderStats(lastData)
      })
    })
    const sortControl = h('div', { class: 'admin-sort', role: 'group', 'aria-label': d['admin.nexioStatsSortLabel'] }, sortButtons)

    const appVersions = Object.entries(android.app_versions ?? data.versions ?? {}).sort((a, b) => {
      if (appVersionSort === 'version') return compareVersionsDesc(a[0], b[0])
      const byActive = b[1].active - a[1].active
      if (byActive !== 0) return byActive
      const byInstalls = b[1].installs - a[1].installs
      return byInstalls !== 0 ? byInstalls : compareVersionsDesc(a[0], b[0])
    })

    const recent = data.recent_active ?? []
    const recentCard = h('div', { class: 'admin-stats-col admin-stats-recent' }, [
      h('div', { class: 'admin-stats-col__head' }, [
        h('h3', { class: 'admin-stats-sub', text: d['admin.nexioStatsRecentTitle'] }),
        h('span', { class: 'admin-hint', text: d['admin.nexioStatsRecentHint'] }),
      ]),
      ...(recent.length
        ? [
            h('div', { class: 'admin-stats-recent__table' }, [
              h('div', { class: 'admin-stats-recent__head' }, [
                h('span', { text: d['admin.nexioStatsRecentTime'] }),
                h('span', { text: d['admin.nexioStatsRecentDevice'] }),
                h('span', { text: d['admin.nexioStatsRecentVersion'] }),
                h('span', { text: d['admin.nexioStatsRecentModel'] }),
              ]),
              ...recent.map((item) =>
                h('div', { class: 'admin-stats-recent__row' }, [
                  h('span', { class: 'mono', text: formatShanghaiTime(item.recorded_at, item.date) }),
                  h('span', { class: 'mono', text: item.device_hash }),
                  h('span', { class: 'mono', text: item.app_version || 'unknown' }),
                  h('span', { text: item.device_model || 'unknown' }),
                ]),
              ),
            ]),
          ]
        : [h('p', { class: 'admin-hint', text: d['admin.nexioStatsEmpty'] })]),
    ])

    body.replaceChildren(
      h('div', { class: 'admin-stats-grid' }, [
        tile(d['admin.nexioStatsInstalls'], data.total_installs),
        tile(d['admin.nexioStatsActive'], data.total_active_devices),
        tile(d['admin.nexioStatsDau'], data.dau),
      ]),
      h('p', { class: 'admin-hint admin-stats-note', text: d['admin.nexioStatsAndroidOnly'] }),
      h('div', { class: 'admin-stats-breakdown admin-stats-breakdown--android' }, [
        detailCard(d['admin.nexioStatsAndroidVersions'], Object.entries(android.android_versions ?? {})),
        detailCard(d['admin.nexioStatsAppVersions'], appVersions, sortControl),
        detailCard(d['admin.nexioStatsModels'], Object.entries(android.device_models ?? {})),
        detailCard(d['admin.nexioStatsBrands'], Object.entries(android.brands ?? {})),
        detailCard(d['admin.nexioStatsManufacturers'], Object.entries(android.manufacturers ?? {})),
        detailCard(d['admin.nexioStatsSdk'], Object.entries(android.sdk_levels ?? {})),
      ]),
      recentCard,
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
  // 默认全部收起，一次只展开一条反馈详情（手风琴模式）
  let expandedId: string | null = null
  // 未提交的编辑草稿：只记录用户改动过的字段，重绘列表（筛选/刷新/更新状态）后恢复，避免输入丢失
  type FbDraft = { reply?: string; summary?: string; version?: string; status?: string }
  const drafts = new Map<string, FbDraft>()
  const fileDrafts = new Map<string, File[]>()
  const markDraft = (id: string, field: keyof FbDraft, value: string): void => {
    const cur = drafts.get(id) ?? {}
    cur[field] = value
    drafts.set(id, cur)
  }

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
    // 若当前展开项不在筛选结果中，重置为收起
    if (expandedId && !filtered.some((r) => r.id === expandedId)) expandedId = null
    filterCount.textContent = `${filtered.length} / ${allRecords.length}`

    if (!filtered.length) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: d['admin.nexioEmpty'] }))
      return
    }

    list.replaceChildren(
      ...filtered.map((record) => {
        const draft = drafts.get(record.id)
        const select = h('select', { class: 'admin-input admin-select admin-fb-status-select' })
        for (const key of STATUS_ORDER) {
          select.append(h('option', { value: key, text: statusText(d, key, record.type, record.status_label) }))
        }
        select.value = record.status
        if (draft?.status && (STATUS_ORDER as readonly string[]).includes(draft.status)) select.value = draft.status
        const summary = h('textarea', {
          class: 'admin-textarea admin-fb-summary-input',
          rows: '3',
          placeholder: `${d['admin.nexioSummary']}（支持换行）`,
          maxLength: 300,
        }, [record.summary ?? ''])
        if (draft?.summary !== undefined) summary.value = draft.summary
        const version = h('input', {
          class: 'admin-input admin-fb-version-input',
          type: 'text',
          value: record.version ?? '',
          placeholder: d['admin.nexioVersion'],
        })
        if (draft?.version !== undefined) version.value = draft.version

        // 对话流与官方回复区
        const formatSize = (n: number): string => {
          if (n < 1024) return `${n} B`
          if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
          return `${(n / 1024 / 1024).toFixed(1)} MB`
        }
        const threadBox = h('div', { class: 'admin-fb-thread' })
        const messages = Array.isArray(record.messages) ? record.messages : []
        const renderMessageFiles = (files: NonNullable<FeedbackRow['files']>): HTMLElement =>
          h('div', { class: 'admin-fb-files' }, files.map((f) => {
            if (f.mime && f.mime.startsWith('image/')) {
              const link = h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer', title: f.name }, [
                h('img', { src: f.url, alt: f.name, class: 'admin-fb-thumb', loading: 'lazy' }),
              ])
              return link
            }
            return h('a', { class: 'admin-fb-file-link', href: f.url, target: '_blank', rel: 'noopener noreferrer', download: f.name, text: `📎 ${f.name} (${formatSize(f.size)})` })
          }))

        for (const m of messages) {
          const isOfficial = m.role === 'official'
          const bubble = h('div', { class: 'admin-fb-bubble ' + (isOfficial ? 'is-official' : 'is-user') }, [
            h('div', { class: 'admin-fb-bubble__head' }, [
              h('span', { class: 'admin-fb-bubble__role', text: isOfficial ? '官方' : '用户' }),
              h('span', { class: 'admin-hint mono', text: m.created_at || '' }),
            ]),
            ...(m.text ? [h('div', { class: 'admin-fb-bubble__text', text: m.text })] : []),
          ])
          if (m.files && m.files.length) bubble.append(renderMessageFiles(m.files))
          threadBox.append(bubble)
        }
        if (!messages.length) {
          threadBox.append(h('p', { class: 'admin-hint', text: '暂无对话记录' }))
        }

        const replyInput = h('textarea', { class: 'admin-textarea admin-fb-reply-input', rows: '3', placeholder: '输入官方回复正文（可只发附件，留空正文需带附件）…', maxLength: 2000 })
        if (draft?.reply !== undefined) replyInput.value = draft.reply
        replyInput.addEventListener('input', () => markDraft(record.id, 'reply', replyInput.value))
        summary.addEventListener('input', () => markDraft(record.id, 'summary', summary.value))
        version.addEventListener('input', () => markDraft(record.id, 'version', version.value))
        select.addEventListener('change', () => markDraft(record.id, 'status', select.value))
        // 自定义上传区：隐藏原生 input，用卡片式文件列表 + 拖放/点击选择
        const replyFileInput = h('input', { class: 'admin-fb-file-native', type: 'file', multiple: true, accept: '*/*' })
        let chosenFiles: File[] = []
        const uploadList = h('div', { class: 'admin-fb-upload-list' })
        const pickBtn = h('button', { class: 'admin-fb-upload-btn', type: 'button', title: '选择附件（可多选）' }, [
          h('span', { class: 'admin-fb-upload-btn__icon', text: '📎' }),
          h('span', { text: '添加附件' }),
        ])
        const uploadDrop = h('div', { class: 'admin-fb-upload-drop', role: 'button', tabindex: '0' }, [
          pickBtn,
          h('span', { class: 'admin-fb-upload-drop__hint', text: '点击或拖入文件（支持图片/视频/压缩包等任意类型，单个 ≤20 MB）' }),
          replyFileInput,
        ])
        const renderChosenFiles = (): void => {
          if (!chosenFiles.length) {
            uploadList.replaceChildren()
            uploadList.style.display = 'none'
            fileDrafts.delete(record.id)
            return
          }
          fileDrafts.set(record.id, [...chosenFiles])
          uploadList.style.display = 'flex'
          uploadList.replaceChildren(...chosenFiles.map((file, idx) => {
            const badgeText = (file.name.includes('.') ? file.name.split('.').pop()! : 'FILE').slice(0, 4).toUpperCase()
            const rm = h('button', { class: 'admin-fb-upload-chip__rm', type: 'button', title: '移除该附件', text: '×' })
            rm.addEventListener('click', (ev) => {
              ev.stopPropagation()
              chosenFiles.splice(idx, 1)
              renderChosenFiles()
            })
            return h('div', { class: 'admin-fb-upload-chip' }, [
              h('span', { class: 'admin-fb-upload-chip__ext', text: badgeText }),
              h('span', { class: 'admin-fb-upload-chip__info' }, [
                h('span', { class: 'admin-fb-upload-chip__name', text: file.name, title: file.name }),
                h('span', { class: 'admin-fb-upload-chip__size', text: formatSize(file.size) }),
              ]),
              rm,
            ])
          }))
        }
        uploadList.style.display = 'none'
        // 重绘列表（筛选/刷新/更新状态）后恢复之前已选但未发送的附件
        const savedFiles = fileDrafts.get(record.id)
        if (savedFiles && savedFiles.length) {
          chosenFiles.push(...savedFiles)
          renderChosenFiles()
        }
        const addFiles = (list: FileList | File[]): void => {
          const arr = Array.from(list)
          for (const f of arr) {
            if (f.size > 20 * 1024 * 1024) {
              replyStatus.textContent = `「${f.name}」超过 20 MB，已跳过`
              continue
            }
            chosenFiles.push(f)
          }
          renderChosenFiles()
          if (chosenFiles.length) replyStatus.textContent = ''
        }
        replyFileInput.addEventListener('change', () => {
          if (replyFileInput.files) addFiles(replyFileInput.files)
          replyFileInput.value = ''
        })
        uploadDrop.addEventListener('click', (ev) => {
          if (ev.target === replyFileInput) return
          replyFileInput.click()
        })
        uploadDrop.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); replyFileInput.click() }
        })
        uploadDrop.addEventListener('dragover', (ev) => { ev.preventDefault(); uploadDrop.classList.add('is-dragover') })
        uploadDrop.addEventListener('dragleave', () => uploadDrop.classList.remove('is-dragover'))
        uploadDrop.addEventListener('drop', (ev) => {
          ev.preventDefault()
          uploadDrop.classList.remove('is-dragover')
          if (ev.dataTransfer?.files?.length) addFiles(ev.dataTransfer.files)
        })
        const replyStatus = h('span', { class: 'admin-fb-reply-status' })
        const replyBtn = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: '发送官方回复' })
        replyBtn.addEventListener('click', () => {
          void (async () => {
            const text = replyInput.value.trim()
            const chosen = [...chosenFiles]
            if (!text && chosen.length === 0) {
              replyStatus.textContent = '请填写回复内容或选择附件'
              return
            }
            replyBtn.setAttribute('disabled', '')
            const pendingFiles: Array<{ id: string; name: string; size: number; mime: string; url: string }> = []
            try {
              for (let i = 0; i < chosen.length; i++) {
                const f = chosen[i]
                replyBtn.textContent = `上传附件 ${i + 1}/${chosen.length}…`
                replyStatus.textContent = `正在上传「${f.name}」…`
                const qs = new URLSearchParams({ device_id: 'admin', filename: f.name, mime: f.type || 'application/octet-stream' })
                const resp = await fetch(`/Nexio-Next/api/feedback/upload-raw?${qs.toString()}`, {
                  method: 'POST',
                  headers: { 'content-type': f.type || 'application/octet-stream' },
                  body: f,
                })
                const upJson = (await resp.json().catch(() => null)) as { file?: { id: string; name: string; size: number; mime: string; url: string }; error?: string } | null
                if (!resp.ok || !upJson?.file) {
                  throw new Error(upJson?.error || `「${f.name}」上传失败（${resp.status}）`)
                }
                pendingFiles.push(upJson.file)
              }
              replyBtn.textContent = '发送中…'
              replyStatus.textContent = '正在提交回复…'
              const res = await request(`${NEXIO_ADMIN_API}/feedback/update`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  id: record.id,
                  reply: text,
                  files: pendingFiles,
                  status: select.value,
                  version: version.value.trim(),
                  roadmap: publicBox.checked,
                }),
              })
              if (!res.ok) {
                throw new Error((res.data as { error?: string } | null)?.error || `失败（${res.status}）`)
              }
              replyInput.value = ''
              replyFileInput.value = ''
              chosenFiles = []
              renderChosenFiles()
              drafts.delete(record.id)
              replyStatus.textContent = '已发送官方回复'
              notify('官方回复已发送', false)
              void load()
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err)
              replyStatus.textContent = msg
              notify(msg, true)
            } finally {
              replyBtn.removeAttribute('disabled')
              replyBtn.textContent = '发送官方回复'
            }
          })()
        })
        const publicBox = h('input', { type: 'checkbox', checked: record.roadmap === true })
        const update = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: d['admin.nexioUpdate'] })
        const remove = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioDelete'] })
        const remember = lastUpdated[record.id]
        const freshNotice = remember && Date.now() - remember.at < 6000
        const updatedBanner = h('span', { class: 'admin-nexio-updated' + (freshNotice ? ' is-visible' : ''), role: 'status', text: freshNotice ? `${d['admin.nexioUpdated']} ${statusText(d, remember.status, remember.type)}` : d['admin.nexioUpdated'] })
        const articleClass = 'admin-block admin-nexio-item' + (freshNotice ? ' is-updated' : '')
        const badge = h('span', { class: 'admin-nexio-badge', text: '' })
        const pendingBadge: HTMLElement = h('span', { class: 'admin-fb-pending-badge', text: '有新回复待处理' })
        pendingBadge.style.display = record.pending_user_reply ? '' : 'none'

        // 每个卡片单独的状态提示，刷新列表后仍可见
        const fileCount = Array.isArray(record.files) ? record.files.length : 0
        const msgCount = Array.isArray(record.messages) ? record.messages.length : 0
        const metaSummary = h('span', { class: 'admin-nexio-item__summary', text: `${formatDateTime(record.created_at).slice(5)} · ${record.status_label || record.status}${msgCount > 1 ? ` · ${msgCount}条对话` : ''}${fileCount ? ` · ${fileCount}附件` : ''}` })
        const toggleBtn = h('button', { class: 'admin-nexio-item__toggle', type: 'button', 'aria-expanded': 'false', text: '展开' })
        const detailsBox = h('div', { class: 'admin-nexio-item__details' }, [
          h('p', { class: 'admin-nexio-content', text: record.content }),
          threadBox,
          h('div', { class: 'admin-fb-reply-box' }, [
            h('div', { class: 'admin-fb-reply-box__head' }, [
              h('strong', { class: 'admin-fb-reply-box__title', text: '官方回复' }),
              h('span', { class: 'admin-fb-reply-box__sub', text: '将同步推送给用户' }),
            ]),
            replyInput,
            uploadDrop,
            uploadList,
            h('div', { class: 'admin-fb-reply-box__footer' }, [replyStatus, replyBtn]),
          ]),
          h('div', { class: 'admin-fb-status-bar' }, [
            h('div', { class: 'admin-fb-status-bar__right' }, [
              select,
              remove,
              update,
            ]),
            updatedBanner,
          ]),
          field(d['admin.nexioSummary'] + '（支持换行）', summary),
          h('div', { class: 'admin-grid' }, [
            field(d['admin.nexioVersion'], version),
            field(d['admin.nexioToRoadmap'], h('label', { class: 'admin-check' }, [publicBox, h('span', { text: d['admin.nexioToRoadmap'] })])),
          ]),
        ])
        const article = h('article', { class: articleClass + (record.pending_user_reply ? ' has-user-reply' : ''), 'data-id': record.id }, [
          h('div', { class: 'admin-nexio-top' }, [
            h('div', { class: 'admin-nexio-titlewrap' }, [
              h('div', { style: 'display:flex;align-items:center;gap:.5rem;flex-wrap:wrap' }, [
                h('strong', { text: record.title }),
                pendingBadge,
              ]),
              metaSummary,
              h('span', {
                class: 'admin-nexio-email',
                text: `${d['admin.nexioEmail']}：${record.email && record.email.trim() ? record.email.trim() : d['admin.nexioNoEmail']}`,
              }),
            ]),
            h('div', { class: 'admin-nexio-item__right' }, [badge, toggleBtn]),
          ]),
          detailsBox,
        ])

        const applyExpanded = (open: boolean): void => {
          article.classList.toggle('is-open', open)
          detailsBox.style.display = open ? '' : 'none'
          toggleBtn.textContent = open ? '收起' : '展开'
          toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
        }
        applyExpanded(expandedId === record.id)

        const toggleThis = (): void => {
          const willOpen = expandedId !== record.id
          expandedId = willOpen ? record.id : null
          // 展开即视为已读：立即去掉「有新回复待处理」徽章并在服务端清除 pending_user_reply
          if (willOpen && record.pending_user_reply) {
            record.pending_user_reply = false
            article.classList.remove('has-user-reply')
            pendingBadge.style.display = 'none'
            void fetch(`${NEXIO_ADMIN_API}/feedback/read`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: record.id }),
            }).catch(() => {})
          }
          // 只更新现有 DOM 的展开状态，不重新 paint，避免收起时丢掉正在输入的草稿
          for (const el of Array.from(list.querySelectorAll<HTMLElement>('.admin-nexio-item'))) {
            const isTarget = el.getAttribute('data-id') === record.id
            const open = willOpen && isTarget
            el.classList.toggle('is-open', open)
            const det = el.querySelector<HTMLElement>('.admin-nexio-item__details')
            if (det) det.style.display = open ? '' : 'none'
            const btn = el.querySelector<HTMLButtonElement>('.admin-nexio-item__toggle')
            if (btn) {
              btn.textContent = open ? '收起' : '展开'
              btn.setAttribute('aria-expanded', open ? 'true' : 'false')
            }
          }
        }
        toggleBtn.addEventListener('click', toggleThis)
        // 点击整张卡片头/折叠态任意位置都可展开（展开态详情区内的输入框/按钮不触发收起）
        article.querySelector('.admin-nexio-top')?.addEventListener('click', (ev) => {
          ev.stopPropagation()
          if ((ev.target as HTMLElement | null)?.closest('.admin-nexio-item__toggle')) return
          toggleThis()
        })
        article.addEventListener('click', (ev) => {
          const target = ev.target as HTMLElement | null
          if (!target) return
          if (target.closest('button, input, select, textarea, label, a, .admin-fb-reply-box, .admin-fb-summary-input')) return
          if (detailsBox.style.display === 'none') toggleThis()
        })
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
                // 已提交的字段清掉草稿，未发送的回复草稿保留
                const d0 = drafts.get(record.id)
                if (d0) {
                  delete d0.summary
                  delete d0.version
                  delete d0.status
                  if (d0.reply === undefined || d0.reply === '') drafts.delete(record.id)
                }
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
  version_code?: number
  sha256?: string
  size?: number
  urls?: { vps?: string; gitee?: string; github?: string; lanzou?: string }
  priority?: string[]
  updated_at?: string
}

type UpdateHistoryEntry = {
  id: string
  tag: string
  size: number
  sha256: string
  url: string
  created_at: string
  config: UpdateConfigRow
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '-'
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB']
  let value = n / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[unit]}`
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso || '-'
  const pad = (v: number): string => String(v).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 最近活跃时间统一按北京时间（UTC+8）展示，与统计自然日切分口径一致。 */
function formatShanghaiTime(iso: string, fallbackDate: string): string {
  const date = new Date(iso)
  if (!Number.isNaN(date.getTime())) {
    const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000)
    const pad = (v: number): string => String(v).padStart(2, '0')
    return `${shanghai.getUTCFullYear()}-${pad(shanghai.getUTCMonth() + 1)}-${pad(shanghai.getUTCDate())} ${pad(shanghai.getUTCHours())}:${pad(shanghai.getUTCMinutes())}`
  }
  return fallbackDate || '-'
}

/** 版本分发模式：Stable（默认，同时覆盖老接口 /api/update）或 Beta 预发布。 */
type UpdateMode = 'dual-stable' | 'dual-beta'

function updateCard(d: ReturnType<typeof dict>, mode: UpdateMode): HTMLElement {
  const isBeta = mode === 'dual-beta'
  // 主流程：选择 APK → 一键上传并自动成为当前下发版本
  const uploadTag = h('input', {
    class: 'admin-input',
    type: 'text',
    placeholder: isBeta ? 'v2.5.6-beta1（选填）' : 'v2.1.0（选填，留空自动识别）',
    maxLength: 32,
    autocomplete: 'off',
    spellcheck: 'false',
  })
  const versionCodeInput = h('input', {
        class: 'admin-input',
        type: 'number',
        placeholder: isBeta ? '如 266' : '如 266',
        min: '0',
        step: '1',
  })
  const fileInput = h('input', {
    class: 'admin-input admin-update-file',
    type: 'file',
    accept: '.apk,application/vnd.android.package-archive',
  })
  const uploadBtn = h('button', {
    class: 'btn btn--primary admin-btn',
    type: 'button',
    text: d['admin.nexioUpdateUpload'],
  })
  const historyList = h('div', { class: 'admin-update-history-list' })
  const historyCount = h('span', { class: 'admin-hint', text: '0 / 10' })
  const status = h('p', { class: 'admin-status', role: 'status' })

  // 高级微调表单：只用于补充更新说明、强制更新开关、镜像地址等可选配置
  const tag = h('input', { class: 'admin-input', type: 'text', placeholder: 'v2.1.0' })
  const name = h('input', { class: 'admin-input', type: 'text', placeholder: d['admin.nexioUpdateNamePlaceholder'] })
  const notes = h('textarea', { class: 'admin-textarea', rows: '5', placeholder: d['admin.nexioUpdateNotesPlaceholder'], maxLength: 4000 })
  const force = h('input', { type: 'checkbox' })
  const prerelease = h('input', { type: 'checkbox' })
  const sha256 = h('input', { class: 'admin-input', type: 'text', placeholder: '64 位十六进制（可选）', spellcheck: 'false' })
  const size = h('input', { class: 'admin-input', type: 'number', placeholder: 'APK 字节大小（可选）', min: '0' })
  const versionCode = h('input', { class: 'admin-input', type: 'number', placeholder: '266', min: '0' })
  const priority = h('input', { class: 'admin-input', type: 'text', value: 'vps,gitee,github,lanzou' })
  const urlInputs: Record<string, HTMLInputElement> = {
    vps: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://zenithliteaura.site/Nexio-Next/releases/v.../app.apk' }),
    gitee: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://gitee.com/.../releases/download/.../app.apk' }),
    github: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://github.com/.../releases/download/.../app.apk' }),
    lanzou: h('input', { class: 'admin-input', type: 'url', placeholder: 'https://...lanzou...' }),
  }
  const save = h('button', { class: 'btn btn--primary admin-btn', type: 'button', text: d['admin.nexioUpdateSaveTweaks'] })
  const clear = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioUpdateClear'] })

  let active: UpdateConfigRow | null = null
  let history: UpdateHistoryEntry[] = []
  let uploading = false

  const apiError = (res: { data: unknown; status: number }): string =>
    (res.data as { error?: string } | null)?.error ?? (res.status ? String(res.status) : '网络错误')

  const setStatus = (text: string, isError = false): void => {
    status.textContent = text
    status.dataset.kind = isError ? 'error' : 'ok'
  }

  const isEntryActive = (entry: UpdateHistoryEntry): boolean =>
    Boolean(active && active.urls?.vps && active.urls.vps === entry.url)

  const fill = (cfg: UpdateConfigRow | null | undefined): void => {
    tag.value = cfg?.tag ?? ''
    name.value = cfg?.name ?? ''
    notes.value = cfg?.notes ?? ''
    force.checked = isBeta ? false : Boolean(cfg?.force)
    prerelease.checked = isBeta ? true : Boolean(cfg?.prerelease)
    prerelease.disabled = isBeta
    force.disabled = isBeta
    if (versionCode) versionCode.value = cfg?.version_code ? String(cfg.version_code) : ''
    sha256.value = cfg?.sha256 ?? ''
    size.value = cfg?.size ? String(cfg.size) : ''
    priority.value = (cfg?.priority ?? ['vps', 'gitee', 'github', 'lanzou']).join(',')
    urlInputs.vps.value = cfg?.urls?.vps ?? ''
    urlInputs.gitee.value = cfg?.urls?.gitee ?? ''
    urlInputs.github.value = cfg?.urls?.github ?? ''
    urlInputs.lanzou.value = cfg?.urls?.lanzou ?? ''
  }

  const renderHistory = (): void => {
    historyCount.textContent = `${history.length} / 10`
    historyList.replaceChildren()
    if (history.length === 0) {
      historyList.append(h('p', { class: 'admin-hint', text: d['admin.nexioUpdateHistoryEmpty'] }))
      return
    }

    for (const entry of history) {
      const current = isEntryActive(entry)
      const activateBtn = h('button', {
        class: 'btn btn--primary admin-btn admin-btn--sm',
        type: 'button',
        text: current ? d['admin.nexioUpdateActivateCurrent'] : d['admin.nexioUpdateActivate'],
      })
      if (current) activateBtn.setAttribute('disabled', '')

      const deleteBtn = h('button', {
        class: 'btn btn--ghost admin-btn admin-btn--sm admin-btn--danger',
        type: 'button',
        text: d['admin.nexioUpdateDelete'],
      })

      activateBtn.addEventListener('click', () => {
        activateBtn.setAttribute('disabled', '')
        setStatus(d['admin.saving'])
        void (async () => {
          const res = await request(`${NEXIO_ADMIN_API}/update/activate`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              id: entry.id,
              ...(isBeta ? { channel: 'beta' } : { channel: 'stable' }),
            }),
          })
          if (!res.ok) {
            setStatus(`${d['admin.saveFailed']}（${apiError(res)}）`, true)
            activateBtn.removeAttribute('disabled')
            return
          }
          const data = res.data as { active?: UpdateConfigRow; history?: UpdateHistoryEntry[] }
          if (data.active) {
            active = data.active
            fill(active)
          }
          if (Array.isArray(data.history)) history = data.history
          renderHistory()
          setStatus(`${d['admin.nexioUpdateActivated']}：${entry.tag}`)
        })()
      })

      deleteBtn.addEventListener('click', () => {
        if (!window.confirm(`${d['admin.nexioUpdateDeleteConfirm']}（${entry.tag}）`)) return
        deleteBtn.setAttribute('disabled', '')
        setStatus(d['admin.saving'])
        void (async () => {
          const res = await request(`${NEXIO_ADMIN_API}/update/history/delete`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              id: entry.id,
              ...(isBeta ? { channel: 'beta' } : { channel: 'stable' }),
            }),
          })
          if (!res.ok) {
            setStatus(`${d['admin.saveFailed']}（${apiError(res)}）`, true)
            deleteBtn.removeAttribute('disabled')
            return
          }
          const data = res.data as { clearedActive?: boolean }
          history = history.filter((x) => x.id !== entry.id)
          if (data.clearedActive) {
            active = null
            fill(null)
          }
          renderHistory()
          setStatus(data.clearedActive
            ? `${d['admin.nexioUpdateDeletedActive']}：${entry.tag}`
            : `${d['admin.nexioUpdateDeleted']}：${entry.tag}`)
        })()
      })

      const head = h('div', { class: 'admin-update-history__head' }, [
        h('strong', { class: 'admin-update-history__tag', text: entry.tag }),
      ])
      if (current) {
        head.append(h('span', { class: 'admin-update-badge', text: d['admin.nexioUpdateCurrentBadge'] }))
      }

      const meta = h('div', {
        class: 'admin-update-history__meta',
        text: `${formatBytes(entry.size)} · ${formatDateTime(entry.created_at)} · SHA-256 ${entry.sha256.slice(0, 16)}…`,
        title: entry.sha256,
      })
      const link = h('a', {
        class: 'admin-update-history__link',
        href: entry.url,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: entry.url,
      })

      historyList.append(h('article', { class: `admin-update-history__item${current ? ' is-active' : ''}` }, [
        h('div', { class: 'admin-update-history__main' }, [
          head,
          meta,
          h('div', { class: 'admin-update-history__meta' }, [link]),
        ]),
        h('div', { class: 'admin-update-history__actions' }, [activateBtn, deleteBtn]),
      ]))
    }
  }

  uploadBtn.addEventListener('click', () => {
    if (uploading) return
    const file = fileInput.files?.[0]
    if (!file) {
      setStatus(d['admin.nexioUpdateChooseFirst'], true)
      return
    }
    const vcText = versionCodeInput?.value.trim() ?? ''
    if (vcText && (!/^\d+$/.test(vcText) || Number(vcText) > 2147483647)) {
      setStatus('version_code 必须是非负整数', true)
      return
    }
    uploading = true
    uploadBtn.setAttribute('disabled', '')
    uploadBtn.textContent = d['admin.nexioUpdateUploading']
    setStatus(d['admin.nexioUpdateUploading'])

    const resetUploadButton = (): void => {
      uploading = false
      uploadBtn.removeAttribute('disabled')
      uploadBtn.textContent = d['admin.nexioUpdateUpload']
    }

    const reader = new FileReader()
    reader.onerror = () => {
      setStatus(`${d['admin.nexioUpdateUploadFailed']}（读取文件失败）`, true)
      resetUploadButton()
    }
    reader.onload = () => {
      void (async () => {
        try {
          const resultStr = String(reader.result || '')
          const base64 = resultStr.slice(resultStr.indexOf(',') + 1)
          const explicitTag = uploadTag.value.trim()
          const res = await request(`${NEXIO_ADMIN_API}/update/upload-apk`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              base64,
              filename: file.name,
              ...(explicitTag ? { tag: explicitTag } : {}),
              channel: isBeta ? 'beta' : 'stable',
              ...(vcText ? { version_code: Number(vcText) } : {}),
            }),
          })
          if (!res.ok) {
            setStatus(`${d['admin.nexioUpdateUploadFailed']}（${apiError(res)}）`, true)
            return
          }
          const data = res.data as { active?: UpdateConfigRow; item?: UpdateHistoryEntry; history?: UpdateHistoryEntry[] }
          if (data.active) {
            active = data.active
            fill(active)
          }
          if (Array.isArray(data.history)) {
            history = data.history
          } else if (data.item) {
            history = [data.item, ...history.filter((x) => x.id !== data.item?.id)]
          }
          fileInput.value = ''
          uploadTag.value = ''
          if (versionCodeInput) versionCodeInput.value = ''
          renderHistory()
          setStatus(`${d['admin.nexioUpdateUploaded']}（${data.active?.tag ?? ''}）`)
        } catch (error) {
          setStatus(`${d['admin.nexioUpdateUploadFailed']}（${error instanceof Error ? error.message : String(error)}）`, true)
        } finally {
          resetUploadButton()
        }
      })()
    }
    reader.readAsDataURL(file)
  })

  save.addEventListener('click', () => {
    void (async () => {
      save.setAttribute('disabled', '')
      setStatus(d['admin.saving'])
      const res = await request(`${NEXIO_ADMIN_API}/update`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(isBeta ? { channel: 'beta' } : { channel: 'stable' }),
          tag: tag.value.trim(),
          name: name.value.trim(),
          notes: notes.value.trim(),
          force: isBeta ? false : force.checked,
          prerelease: isBeta ? true : prerelease.checked,
          ...(versionCode && versionCode.value.trim() ? { version_code: Number(versionCode.value.trim()) } : {}),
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
        if (u) {
          active = u
          fill(u)
        }
        renderHistory()
        setStatus(d['admin.nexioUpdateSaved'])
      } else {
        setStatus(`${d['admin.saveFailed']}（${apiError(res)}）`, true)
      }
      save.removeAttribute('disabled')
    })()
  })

  clear.addEventListener('click', () => {
    void (async () => {
      const delUrl = isBeta ? `${NEXIO_ADMIN_API}/update/beta` : `${NEXIO_ADMIN_API}/update?channel=stable`
      const res = await request(delUrl, { method: 'DELETE' })
      if (res.ok) {
        active = null
        fill(null)
        renderHistory()
        setStatus(d['admin.nexioUpdateCleared'])
      } else {
        setStatus(`${d['admin.saveFailed']}（${apiError(res)}）`, true)
      }
    })()
  })

  const load = async (): Promise<void> => {
    historyList.replaceChildren(h('p', { class: 'admin-hint', text: d['admin.nexioUpdateHistoryLoading'] }))
    const [updRes, histRes] = await Promise.all([
      request(`${NEXIO_ADMIN_API}/${isBeta ? 'update/beta' : 'update?channel=stable'}`),
      request(`${NEXIO_ADMIN_API}/${isBeta ? 'update/beta/history' : 'update/stable/history'}`),
    ])
    let problem = ''
    if (updRes.ok) {
      active = (updRes.data as { update?: UpdateConfigRow | null } | null)?.update ?? null
      fill(active)
    } else {
      problem = apiError(updRes)
    }
    if (histRes.ok) {
      const list = (histRes.data as { history?: UpdateHistoryEntry[] } | null)?.history
      history = Array.isArray(list) ? list : []
    } else {
      problem = problem ? `${problem}；${apiError(histRes)}` : apiError(histRes)
    }
    if (updRes.ok || histRes.ok) {
      renderHistory()
    } else {
      historyList.replaceChildren(h('p', { class: 'admin-hint', text: `${d['admin.nexioUpdateHistoryLoadFailed']}（${problem}）` }))
    }
    if (problem) setStatus(`${d['admin.nexioUpdateHistoryLoadFailed']}（${problem}）`, true)
  }
  renderHistory()
  void load()

  const modeTitle = isBeta
      ? 'Beta 预发布通道 /Nexio-Next/api/update/channel/beta'
      : 'Stable 稳定通道 /Nexio-Next/api/update/channel/stable'
  const modeHint = isBeta
      ? '管理新版 App「Beta 通道」专属下发（Beta 槽位）。上传或切换只更新 Beta 通道，不影响 Stable 正式版（/api/update 与 /channel/stable）。Beta 未配置时 /channel/beta 自动回退返回 Stable 版本。'
      : '管理 Stable 正式版下发。上传或切换会同时更新新 Stable 接口与老接口 /Nexio-Next/api/update（两者完全同源一致），不影响 Beta 预发布版。'

  const endpoints = [
    h('span', { class: 'admin-endpoint-chip' }, [
      h('b', { text: 'Stable' }), document.createTextNode(' /api/update/channel/stable'),
    ]),
    h('span', { class: 'admin-endpoint-chip' }, [
      h('b', { text: 'Beta' }), document.createTextNode(' /api/update/channel/beta'),
    ]),
    h('span', { class: 'admin-endpoint-chip' }, [
      h('b', { text: 'Old' }), document.createTextNode(' /api/update'),
    ]),
  ]

  return h('section', { class: 'admin-block admin-update-block' }, [
    h('h2', { class: 'admin-block__title', text: modeTitle }),
    h('p', { class: 'admin-hint', text: modeHint }),
    h('div', { class: 'admin-update-endpoints' }, endpoints),
    h('div', { class: 'admin-block admin-update-upload', style: 'margin-top:1rem;padding:.9rem' }, [
      h('h3', { class: 'admin-stats-sub', text: d['admin.nexioUpdateUploadTitle'] }),
      h('p', { class: 'admin-hint', text: d['admin.nexioUpdateUploadHint'] }),
      h('div', { class: 'admin-grid admin-grid--tight', style: 'margin-top:.75rem' }, [
        h('div', { class: 'admin-grid', style: 'grid-template-columns:1fr 1fr;gap:.75rem' }, [
          field(d['admin.nexioUpdateTagOptional'], uploadTag),
          field('version_code（选填，如 ' + (isBeta ? '261' : '266') + '）', versionCodeInput),
        ]),
        h('p', { class: 'admin-hint', text: d['admin.nexioUpdateTagAutoHint'] }),
      ]),
      h('div', { class: 'admin-actions', style: 'margin-top:.8rem' }, [fileInput, uploadBtn]),
    ]),
    status,
    h('div', { class: 'admin-block__head admin-update-history-head' }, [
      h('h3', { class: 'admin-stats-sub', text: d['admin.nexioUpdateHistoryTitle'] }),
      historyCount,
    ]),
    historyList,
    h('details', { class: 'admin-update-manual' }, [
      h('summary', { text: d['admin.nexioUpdateManualTitle'] }),
      h('p', { class: 'admin-hint', text: d['admin.nexioUpdateManualHint'] }),
      h('div', { class: 'admin-grid' }, [
        field(d['admin.nexioUpdateTag'], tag),
        field(d['admin.nexioUpdateName'], name),
        ...(versionCode ? [field('version_code（安卓版本号整数）', versionCode)] : []),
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
      h('div', { class: 'admin-actions' }, [save, clear]),
    ]),
  ])
}

export function renderUpdatePanel(d: ReturnType<typeof dict>, options?: { channel?: 'stable' | 'beta' }): HTMLElement {
  const channel = options?.channel ?? 'stable'
  const mode: UpdateMode = channel === 'beta' ? 'dual-beta' : 'dual-stable'
  return h('div', { class: 'admin-nexio-wrap' }, [updateCard(d, mode)])
}

export { ADMIN_API_BASE }
