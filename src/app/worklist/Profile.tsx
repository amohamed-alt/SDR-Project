import { useEffect, useState } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import {
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  Mail,
  MapPin,
  Maximize2,
  Phone,
  Plus,
  Star,
  Workflow,
  X,
  CalendarDays,
  RefreshCw,
} from 'lucide-react'
import type { ContactHistory } from '@/lib/workspace-history'
import type { WorkSession } from './Gate'
import { Face, Shine, spring, typeIcon } from './ui'
import { actionLabel, kinds, niceTime, niceDate, type Kind, type Person, type Task } from './queue'
import { hubLink } from './model'

type Props = {
  session: WorkSession
  p: Person
  t: Task
  starred: boolean
  star: () => void
  expand?: () => void
  hide?: () => void
  start: (k: Kind) => void
  complete: () => void
  create: () => void
  notes: string[]
  save: (v: string) => void
  notify: (msg: string) => void
}
export default function Profile({
  p,
  t,
  starred,
  star,
  expand,
  hide,
  start,
  complete,
  create,
  notes,
  save,
  session,
  notify,
}: Props) {
  const [tab, select] = useState('Overview'),
    [text, setText] = useState('')
  const [history, setHistory] = useState<ContactHistory | null>(null),
    [error, setError] = useState(false),
    [retry, request] = useState(0)
  const demo = session.actor === 'demo',
    readOnly = session.preview && !demo
  const [channel, setChannel] = useState(t.type)
  const { contactId, companyId, taskUrl, contactUrl, ownershipConflict, doNotContact } = t.raw
  const record = hubLink(contactUrl || taskUrl)
  const disabled = !!(doNotContact || ownershipConflict || !contactId || !companyId)
  const I = typeIcon[channel]
  useEffect(() => {
    if (tab === 'Overview' || demo || !contactId || !companyId || ownershipConflict) return
    const ctl = new AbortController()
    const params = new URLSearchParams({ contactId, companyId, taskId: t.id })
    fetch('/api/workspace/context?' + params, {
      headers: session.headers,
      signal: ctl.signal,
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const data = await r.json()
        if (!ctl.signal.aborted) {
          setHistory(data)
          setError(false)
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) setError(true)
      })
    return () => ctl.abort()
  }, [tab, t.id, contactId, companyId, ownershipConflict, demo, session, retry])
  async function copy(v: string) {
    try {
      await navigator.clipboard.writeText(v)
      notify('Copied')
    } catch {
      notify('Select the text to copy')
    }
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -5 }}
      transition={{ duration: 0.15 }}
      className="profile"
    >
      <div className="detailhead">
        <h3>Contact details</h3>
        {record && (
          <a href={record} target="_blank" rel="noreferrer" title="View in HubSpot" className="icon hub">
            <ExternalLink size={16} />
          </a>
        )}
        <motion.button
          className={'icon ' + (starred ? 'gold' : '')}
          aria-label={starred ? 'Remove star' : 'Star contact'}
          whileTap={{ rotate: -22, scale: 1.2 }}
          onClick={star}
        >
          <Star size={17} fill={starred ? 'currentColor' : 'none'} />
        </motion.button>
        {expand && (
          <button className="icon" aria-label="Expand profile" onClick={expand}>
            <Maximize2 size={15} />
          </button>
        )}
        {hide && (
          <button className="icon" aria-label="Close details" onClick={hide}>
            <X size={18} />
          </button>
        )}
      </div>
      <div className="profmain">
        <Face id={p.name} size={50} />
        <div>
          <h2 dir="auto">{p.name}</h2>
          <p dir="auto">
            {p.title}
            {p.title && p.company ? ' at ' : ''}
            <b>{p.company}</b>
          </p>
        </div>
      </div>
      {disabled ? (
        <p role="status" className="problem">
          {ownershipConflict
            ? 'Ownership changed. Check HubSpot.'
            : doNotContact
              ? 'Contact restricted. Outreach is paused.'
              : 'Verify the contact and company in HubSpot.'}
        </p>
      ) : (
        <>
          <div className="channels">
            {kinds.map((k) => {
              const Icon = typeIcon[k]
              return (
                <button
                  key={k}
                  aria-pressed={channel === k}
                  onClick={() => setChannel(k)}
                  aria-label={'Choose ' + k}
                  title={k}
                >
                  <Icon size={15} />
                  {channel === k && (
                    <motion.span
                      layoutId={'activeChannel' + (expand ? 'small' : 'full')}
                      transition={spring}
                    />
                  )}
                  <small>{k}</small>
                </button>
              )
            })}
          </div>
        </>
      )}
      <div className="prof-actions">
        <button className="btn primary" disabled={disabled} onClick={() => start(channel)}>
          <I size={16} />
          {actionLabel(channel)}
        </button>
        <button
          className="btn"
          title="Mark complete"
          aria-label="Mark complete"
          onClick={complete}
          disabled={readOnly || ownershipConflict}
        >
          <Check size={18} />
        </button>
        <button
          className="btn"
          title="Schedule follow-up"
          aria-label="Schedule follow-up"
          disabled={readOnly || disabled}
          onClick={create}
        >
          <CalendarPlus size={16} />
        </button>
      </div>
      <LayoutGroup id={expand ? 'inspector' : 'expanded'}>
        <div className="tabs subtabs">
          {['Overview', 'Activity', 'Notes'].map((n) => (
            <button key={n} className={tab === n ? 'here' : ''} onClick={() => select(n)}>
              {n}
              {n === 'Notes' && notes.length > 0 && <small>{notes.length}</small>}
              {tab === n && <motion.i layoutId="subtab" transition={spring} />}
            </button>
          ))}
        </div>
      </LayoutGroup>
      <motion.div
        key={tab}
        className="subbody"
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
      >
        {tab === 'Overview' ? (
          <>
            {(
              [
                [Mail, p.email || 'Email unavailable'],
                [Phone, p.phone || 'Phone unavailable'],
                [MapPin, p.loc || 'Location unavailable'],
                [Workflow, p.seq],
              ] as const
            ).map(([Icon, v], i) => (
              <div className="fact" key={i}>
                <Icon size={16} />
                <span dir="auto">{v}</span>
                {((!i && p.email) || (i === 1 && p.phone)) && (
                  <button className="icon" onClick={() => copy(v)} aria-label={'Copy ' + v}>
                    <Copy size={14} />
                  </button>
                )}
              </div>
            ))}
            <div className="insight">
              <h4>
                <Shine />
                Task brief
              </h4>
              <p dir="auto">{t.raw.subject || 'Review the contact record before reaching out.'}</p>
              {t.raw.context && t.raw.context !== t.raw.subject && <p dir="auto">{t.raw.context}</p>}
            </div>
            {record && (
              <a href={record} target="_blank" rel="noreferrer" className="linkOut">
                Open in HubSpot <ExternalLink size={13} />
              </a>
            )}
          </>
        ) : (
          <>
            {tab === 'Activity' && (
              <div className="history">
                <div>
                  <CalendarDays />
                  <span>
                    <strong>
                      {t.type} · {niceDate(t.day)} {niceTime(t.time)}
                    </strong>
                    <small>{t.raw.subject}</small>
                  </span>
                </div>
                {history && (
                  <>
                    <div>
                      <Phone />
                      <span>
                        <strong>{history.count} contact calls</strong>
                        <small>Last outcome · {history.lastCall?.outcome || history.contact}</small>
                      </span>
                    </div>
                    {history.lastCall && (
                      <article>
                        {new Date(history.lastCall.at).toLocaleString()}
                        <p dir="auto">{history.lastCall.note}</p>
                      </article>
                    )}
                  </>
                )}
              </div>
            )}
            {tab === 'Notes' && (
              <div className="notes">
                <textarea
                  aria-label="Session note"
                  className="text"
                  placeholder="Private note for this session…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button
                  className="btn"
                  disabled={!text.trim()}
                  onClick={() => {
                    save(text.trim())
                    setText('')
                  }}
                >
                  <Plus size={15} />
                  Add session note
                </button>
                <p className="noticeText">
                  Only visible in this tab. Use the activity log for a HubSpot note.
                </p>
                {notes.map((n, i) => (
                  <article dir="auto" key={i}>
                    {n}
                  </article>
                ))}
              </div>
            )}
            {history?.lastNote ? (
              <div className="insight">
                <h4>Latest HubSpot note</h4>
                <p dir="auto">{history.lastNote.note}</p>
              </div>
            ) : history ? (
              <p className="noticeText">
                {history.notesChecked ? 'No HubSpot notes yet.' : 'HubSpot notes unavailable.'}
              </p>
            ) : demo ? (
              <p className="noticeText">Sample contact · No live activity.</p>
            ) : !contactId || !companyId || ownershipConflict ? (
              <p className="noticeText">Cannot verify linked records.</p>
            ) : error ? (
              <button
                className="btn"
                onClick={() => {
                  setError(false)
                  request((n) => n + 1)
                }}
              >
                <RefreshCw size={14} />
                Retry history
              </button>
            ) : (
              <p className="noticeText">Checking HubSpot…</p>
            )}
          </>
        )}
      </motion.div>
    </motion.div>
  )
}
