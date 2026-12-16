import { useState, useEffect } from 'react'
import { Search, ArrowUpRight, CheckCircle2 } from 'lucide-react'
import type { ActivityRow } from '@/lib/types'
import type { SdrSummary } from '@/lib/sdr-comparison'
import type { WorkSession } from './Gate'
import { Modal, Face, Badge } from './ui'
import { fetchCompleted, niceDate, type Task, type Person, type SessionActivity } from './queue'
import { hubLink } from './model'
export function Results({
  tasks,
  people,
  close,
  jump,
}: {
  tasks: Task[]
  people: Map<string, Person>
  close: () => void
  jump: (t: Task) => void
}) {
  const [text, query] = useState(''),
    [i, highlight] = useState(0)
  const options = tasks
    .filter((t) => {
      const p = people.get(t.pid)!
      return [p.name, p.company, p.phone, p.email, p.title, t.type, t.raw.subject]
        .join(' ')
        .toLowerCase()
        .includes(text.toLowerCase().trim())
    })
    .slice(0, 60)
  return (
    <Modal title="Search workspace" close={close} cls="searchbox">
      <div className="field">
        <Search size={18} />
        <input
          data-focus
          value={text}
          placeholder="Search contacts, companies and tasks…"
          aria-label="Search contacts"
          onChange={(e) => {
            query(e.target.value)
            highlight(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && options[i]) jump(options[i])
            if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault()
              const idx = (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
              highlight(idx)
              document.getElementById('res' + idx)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </div>
      <div className="results">
        {options.map((t, index) => {
          const p = people.get(t.pid)!
          return (
            <button
              key={t.id}
              id={'res' + index}
              className={'contact ' + (index === i ? 'sel' : '')}
              onClick={() => jump(t)}
            >
              <Face id={p.name} size={34} />
              <span>
                <strong>{p.name}</strong>
                <small>
                  {p.company} · {niceDate(t.day)}
                </small>
              </span>
              <Badge type={t.type} />
              <ArrowUpRight size={16} />
            </button>
          )
        })}
        {!options.length && <div className="empty">No matching records</div>}
      </div>
    </Modal>
  )
}
export function Records({
  session,
  report,
  activity,
  logged,
  localDone,
  error,
  pending,
}: {
  session: WorkSession
  report: SdrSummary | null
  activity: boolean
  logged: SessionActivity[]
  localDone: Task[]
  error: string
  pending: boolean
}) {
  const [slice, show] = useState<{ rows: ActivityRow[]; total: number } | null>(null),
    [offset, page] = useState(0),
    [failed, fail] = useState(false)
  const demo = session.actor === 'demo'
  useEffect(() => {
    if (!report || demo) return
    const c = new AbortController()
    async function load(r: SdrSummary) {
      try {
        const v = await fetchCompleted(session, c.signal, r, offset)
        if (!c.signal.aborted) {
          show(v)
          fail(false)
        }
      } catch {
        if (!c.signal.aborted) fail(true)
      }
    }
    void load(report)
    return () => c.abort()
  }, [report, session, demo, offset])
  return (
    <section className="panel activity">
      {activity && (
        <>
          <h2>Logged in this session</h2>
          {logged.length === 0 && (
            <p className="noticeText">Your confirmed activity receipts will appear here.</p>
          )}
          {logged.map(({ time, t, channel }, i) => (
            <div className="contact" key={i}>
              <CheckCircle2 color="#15855b" size={18} />
              <span>
                <strong>
                  {t.raw.firstName} {t.raw.lastName} · {t.raw.company}
                </strong>
                <small>
                  {time} · {channel} · {demo ? 'Practice session' : 'Logged in HubSpot'}
                </small>
              </span>
            </div>
          ))}
        </>
      )}
      <h2>Tasks completed today</h2>
      {localDone
        .filter((t) => !slice?.rows.some((a) => a.id === t.id))
        .map((t) => (
          <div className="contact" key={t.id}>
            <CheckCircle2 size={17} />
            <span>
              {t.raw.subject}
              <small>Completed this session</small>
            </span>
          </div>
        ))}
      {demo ? (
        <p className="noticeText">Local preview · Live activity history is unavailable.</p>
      ) : pending ? (
        <p className="noticeText">Loading report…</p>
      ) : error || failed ? (
        <p className="problem">
          {error || 'The dashboard snapshot has changed. Refresh to check completed tasks.'}
        </p>
      ) : slice ? (
        <>
          {slice.rows.map((a) => {
            const url = hubLink(a.relatedContactUrl || a.url)
            return (
              <a key={a.id} className="contact" href={url || undefined} target="_blank" rel="noreferrer">
                <CheckCircle2 size={18} color="#168b65" />
                <span>
                  <strong>{a.subject}</strong>
                  <small>
                    {[a.relatedContactName, a.metricAt && new Date(a.metricAt).toLocaleString()]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {url && <ArrowUpRight size={16} />}
              </a>
            )
          })}
          {!slice.total && !localDone.length && <p className="noticeText">No tasks completed today.</p>}
          {slice.total > 100 && (
            <div className="actions">
              <button
                className="btn"
                disabled={!offset}
                onClick={() => {
                  show(null)
                  page(offset - 100)
                }}
              >
                Previous
              </button>
              <button
                className="btn"
                disabled={offset + 100 >= slice.total}
                onClick={() => {
                  show(null)
                  page(offset + 100)
                }}
              >
                Next
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="noticeText">Verifying records…</p>
      )}
    </section>
  )
}
