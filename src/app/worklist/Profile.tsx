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
  SlidersHorizontal,
  Star,
  Users,
  Factory,
  PencilLine,
  ArrowUpRight,
  CalendarClock,
  Flag,
  X,
  CalendarDays,
  RefreshCw,
} from 'lucide-react'
import type { ContactHistory } from '@/lib/workspace-history'
import { reviewTaskNote } from '@/lib/prep-eligibility'
import type { WorkSession } from './Gate'
import { Face, Shine, spring, typeIcon } from './ui'
import {
  due,
  actionLabel,
  kinds,
  niceTime,
  niceDate,
  type Kind,
  type Person,
  type Task,
  type SessionActivity,
} from './queue'
import LastTouch from './LastTouch'
import { ResearchButton } from './ResearchButton'
import { ContactBrief, type Prep } from './ContactPrep'
import { readyForFocus } from './Outreach'
import { TaskHiringBrief } from '@/components/HiringBrief'
import { CareerJourney } from './CareerIntel'
import { RepTools } from './RepTools'
import { CallWindow } from './InsightPlan'
import { sizeLabel } from './filters'
import { SaveNote, type createNoteDrafts } from './SaveNote'
import { hubLink } from './model'

type Props = {
  session: WorkSession
  prep?: Prep
  selectForPrep: () => void
  others: Task[]
  partial: boolean
  openTask: (task: Task) => void
  editStatus: () => void
  tools: () => void
  p: Person
  t: Task
  receipts: SessionActivity[]
  starred: boolean
  star: () => void
  expand?: () => void
  hide?: () => void
  start: (k: Kind) => void
  complete: () => void
  create: () => void
  notes: string[]
  drafts: ReturnType<typeof createNoteDrafts>
  save: (v: string) => void
  notify: (msg: string) => void
}
export default function Profile({
  p,
  t,
  receipts,
  others,
  partial,
  openTask,
  editStatus,
  tools,
  starred,
  star,
  expand,
  hide,
  start,
  complete,
  create,
  notes,
  drafts,
  save,
  session,
  prep,
  selectForPrep,
  notify,
}: Props) {
  const [tab, select] = useState('Overview')
  const [history, setHistory] = useState<ContactHistory | null>(null),
    [error, setError] = useState(false),
    [retry, request] = useState(0)
  const demo = session.actor === 'demo',
    readOnly = session.preview && !demo
  const [channel, setChannel] = useState(t.type)
  const { contactId, companyId, taskUrl, contactUrl, ownershipConflict, doNotContact } = t.raw
  const record = demo ? '' : hubLink(contactUrl || taskUrl)
  const disabled = !!(doNotContact || ownershipConflict || !contactId || !companyId)
  const I = typeIcon[channel]
  const draftChannel = (
    { Call: 'call', Email: 'email', WhatsApp: 'whatsapp', LinkedIn: 'linkedin' } as const
  )[channel]
  const followups = others.filter((o) => o.followup)
  const next = [
    ...followups.filter((o) => o.raw.due && !due(o)),
    ...followups.filter((o) => !o.raw.due || due(o)),
  ]
  const count = t.raw.employeeCount
  const size = sizeLabel(t.raw)
  const linked = !!(contactId && companyId && t.raw.insights && !ownershipConflict)
  const timeline = (
    <LastTouch
      task={t.raw}
      session={session}
      related={next.map((o) => o.raw)}
      incomplete={partial}
      overview={tab === 'Overview'}
      onReview={!demo && !readOnly && !disabled && linked ? start : undefined}
      onFollowUp={!readOnly && !disabled && linked ? create : undefined}
    />
  )
  const [more, showMore] = useState(false)
  useEffect(() => {
    if (tab === 'Overview' || tab === 'Messages' || demo || !contactId || !companyId || ownershipConflict)
      return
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
      <button
        className="lead-level"
        data-stage={t.raw.leadStatus}
        aria-label="Contact lead status"
        disabled={!linked}
        onClick={editStatus}
      >
        <span>
          <i data-stage={t.raw.leadStatus} />
          Lead status
        </span>
        <b>{t.leadLabel === 'Unknown' ? 'Not set' : t.leadLabel}</b>
        {linked && (readOnly ? <ArrowUpRight size={14} /> : <PencilLine size={14} />)}
      </button>
      {t.raw.leadStatus === 'IN_PROGRESS' && t.raw.inProgressReason && (
        <p className="lead-sub" dir="auto">
          {t.raw.inProgressReason}
        </p>
      )}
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
                  onClick={() => {
                    setChannel(k)
                    if (prep) selectForPrep()
                  }}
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
      {prep && t.raw.ats?.linked && <ResearchButton prep={prep} company={t.raw.company} name={p.name} />}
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
          className="btn follow-cta"
          title="Schedule follow-up"
          aria-label="Schedule follow-up"
          disabled={readOnly || disabled || !linked}
          onClick={create}
        >
          <CalendarPlus size={15} />
          Follow-up
        </button>
      </div>
      {!demo && (
        <button className="btn contact-tools" onClick={tools}>
          <SlidersHorizontal size={14} />
          Contact tools
        </button>
      )}
      <LayoutGroup id={expand ? 'inspector' : 'expanded'}>
        <div className="tabs subtabs">
          {['Overview', 'Messages', 'Activity', 'Notes'].map((n) => (
            <button key={n} className={tab === n ? 'here' : ''} onClick={() => select(n)}>
              {n}
              {n === 'Notes' && notes.length > 0 && <small>{notes.length}</small>}
              {tab === n && <motion.i layoutId="subtab" transition={spring} />}
            </button>
          ))}
        </div>
      </LayoutGroup>
      <motion.div key={tab} className="subbody" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}>
        {tab === 'Messages' ? (
          linked || demo ? (
            timeline
          ) : (
            <p className="noticeText">
              Verify the linked person and company in HubSpot to open their messages.
            </p>
          )
        ) : tab === 'Overview' ? (
          <>
            {!demo && reviewTaskNote(t.raw) && (
              <div role="status" className="problem">
                <strong>Review the contact restriction or wrong number before continuing.</strong>
                <p dir="auto">{t.raw.context}</p>
              </div>
            )}
            {prep?.active && (
              <ContactBrief
                task={t.raw}
                prep={prep}
                choose={selectForPrep}
                channel={
                  readyForFocus(t.raw, session, channel) &&
                  (draftChannel === 'call' || !t.raw.trials?.[draftChannel])
                    ? draftChannel
                    : undefined
                }
              />
            )}
            {timeline}
            <TaskHiringBrief task={t.raw} />
            {(linked || demo) && <CareerJourney task={t.raw} />}
            {(linked || demo) && <CallWindow task={t.raw} session={session} />}
            {(linked || demo) && <RepTools key={t.id} task={t.raw} session={session} />}
            <div className="follow-slot">
              <div className="follow-top">
                <CalendarClock size={15} />
                <strong>{t.followup ? 'Current follow-up' : t.reason}</strong>
                {t.urgent && (
                  <span>
                    <Flag size={11} fill="currentColor" />
                    High
                  </span>
                )}
              </div>
              <p>
                {t.type} · {niceDate(t.day)}
                {t.time ? ' · ' + niceTime(t.time) + ' KSA' : ''}
              </p>
              {t.raw.context && !prep?.active && (
                <p className="follow-note" dir="auto">
                  {t.raw.context}
                </p>
              )}
              {!demo && t.raw.taskUrl && hubLink(t.raw.taskUrl) && (
                <a href={hubLink(t.raw.taskUrl)} rel="noreferrer" target="_blank">
                  View task <ArrowUpRight size={12} />
                </a>
              )}
              <div className="next-label">
                {next.length
                  ? 'Other follow-ups · ' + next.length
                  : partial
                    ? 'Checking other follow-ups…'
                    : 'No other open follow-ups'}
              </div>
              {next.slice(0, more ? next.length : 2).map((o) => (
                <button key={o.id} onClick={() => openTask(o)}>
                  <span>
                    {o.type} · {niceDate(o.day)} {niceTime(o.time)}
                  </span>
                  <ArrowUpRight size={13} />
                </button>
              ))}
              {next.length > 2 && (
                <button onClick={() => showMore((v) => !v)}>
                  {more ? 'Show less' : 'Show all follow-ups'}
                </button>
              )}
            </div>
            {(
              [
                [Mail, p.email || 'Email unavailable'],
                [Phone, p.phone || 'Phone unavailable'],
                [MapPin, p.loc || 'Location unavailable'],
                [Factory, t.raw.industry || 'Industry unavailable'],
                [
                  Users,
                  (count !== undefined
                    ? count.toLocaleString('en') + ' employees'
                    : 'Headcount unavailable') + (size && size !== 'Unknown' ? ' · ' + size : ''),
                ],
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
              {t.raw.lastContacted && Number.isFinite(Date.parse(t.raw.lastContacted)) && (
                <p>
                  Last contacted ·{' '}
                  {new Date(t.raw.lastContacted).toLocaleDateString('en-GB', {
                    timeZone: 'Asia/Riyadh',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              )}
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
                {receipts.map(({ time, channel }, i) => {
                  const Icon = typeIcon[channel]
                  return (
                    <div key={i}>
                      <Icon />
                      <span>
                        <strong>
                          {channel} · {time}
                        </strong>
                        <small>{demo ? 'Practice session' : 'Logged in HubSpot this session'}</small>
                      </span>
                    </div>
                  )
                })}
                <div>
                  <CalendarDays />
                  <span>
                    <strong>
                      Task · {t.type} · {niceDate(t.day)} {niceTime(t.time)}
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
                <SaveNote
                  drafts={drafts}
                  task={t.raw}
                  session={session}
                  saved={(value) => {
                    save(value)
                    request((n) => n + 1)
                  }}
                />
                {notes.map((n, i) => (
                  <article dir="auto" key={i}>
                    {n}
                  </article>
                ))}
              </div>
            )}
            {history?.lastNote && notes[0] === history.lastNote.note ? null : history?.lastNote ? (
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
