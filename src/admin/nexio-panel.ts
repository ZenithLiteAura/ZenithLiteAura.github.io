import { ADMIN_API_BASE } from './admin-shared'
import { h } from '../dom'
import { dict } from '../i18n'

type FeedbackRow = {
  id: string
  type: 'bug' | 'feature'
  title: string
  content: string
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

const NEXIO_ADMIN_API = ADMIN_API_BASE + 'nexio'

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

function nexioSection(d: ReturnType<typeof dict>, notify: Notify): HTMLElement {
  const list = h('div', { class: 'admin-nexio-list' })
  const reload = h('button', { class: 'btn btn--ghost admin-btn', type: 'button', text: d['admin.nexioRefresh'] })

  const renderRows = (records: FeedbackRow[]): void => {
    if (!records.length) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: d['admin.nexioEmpty'] }))
      return
    }
    list.replaceChildren(
      ...records.map((record) => {
        const status = h('select', { class: 'admin-input admin-select' })
        for (const key of ['open', 'reviewing', 'in_progress', 'fixed', 'released', 'closed']) {
          const label = d[('admin.nexioStatus.' + key) as keyof typeof d]
          status.append(h('option', { value: key, text: label }))
        }
        status.value = record.status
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

        update.addEventListener('click', () => {
          void (async () => {
            notify(d['admin.saving'])
            const result = await request(`${NEXIO_ADMIN_API}/feedback/update`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                id: record.id,
                status: status.value,
                summary: summary.value.trim(),
                version: version.value.trim(),
                status_note: note.value.trim(),
                roadmap: publicBox.checked,
              }),
            })
            if (result.ok) {
              notify(d['admin.saved'])
              void load()
            } else {
              notify(`${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）`, true)
            }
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

        return h('article', { class: 'admin-block admin-nexio-item' }, [
          h('div', { class: 'admin-nexio-top' }, [
            h('strong', { text: record.title }),
            h('span', { class: 'admin-hint mono', text: `${record.type} · ${record.id} · ${record.created_at}` }),
          ]),
          h('p', { class: 'admin-nexio-content', text: record.content }),
          h('div', { class: 'admin-grid' }, [
            field(d['admin.nexioSummary'], summary),
            field(d['admin.nexioVersion'], version),
            field(d['admin.nexioNote'], note),
            field(d['admin.nexioToRoadmap'], h('label', { class: 'admin-check' }, [publicBox, h('span', { text: d['admin.nexioToRoadmap'] })])),
          ]),
          h('div', { class: 'admin-actions' }, [field('状态', status), update, remove]),
        ])
      }),
    )
  }

  const load = async (): Promise<void> => {
    const result = await request(`${NEXIO_ADMIN_API}/feedback?kind=fb`)
    if (!result.ok) {
      list.replaceChildren(h('p', { class: 'admin-hint', text: `${d['admin.saveFailed']}（${(result.data as { error?: string } | null)?.error ?? result.status}）` }))
      return
    }
    const records = (result.data as { records?: FeedbackRow[] } | null)?.records ?? []
    renderRows(records)
  }

  reload.addEventListener('click', () => void load())
  void load()

  return h('section', { class: 'admin-block' }, [
    h('h2', { class: 'admin-block__title', text: d['admin.sectionNexio'] }),
    h('p', { class: 'admin-hint', text: d['admin.nexioHint'] }),
    list,
    h('div', { class: 'admin-actions' }, [reload]),
  ])
}

export { ADMIN_API_BASE }
export function renderNexioSection(d: ReturnType<typeof dict>, notify: Notify): HTMLElement {
  return nexioSection(d, notify)
}
