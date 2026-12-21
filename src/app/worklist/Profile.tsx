import { useEffect, useRef, useState } from 'react'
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
  ChevronRight,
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
import { hasTaskContact, hasWorkContact } from '@/lib/work-contact'
import { reviewTaskNote } from '@/lib/prep-eligibility'
import type { WorkSession } from './Gate'
import { Face, spring, typeIcon } from './ui'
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
import { CallWindow } from './InsightPlan'
import { sizeLabel } from './filters'
import { SaveNote, type createNoteDrafts } from './SaveNote'
import { hubLink } from './model'

type Props = {
  session: WorkSession
  companyStatus?: string
  prep?: Prep
  selectForPrep: () => void
  others: Task[]
  partial: boolean
  openTask: (task: Task) => void
  editStatus: () => void
  tools: () => void
  nextTask?: () => void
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
  nextTask,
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
  companyStatus,
  prep,
  selectForPrep,
  notify,
}: Props) {
  const [tab, select] = useState('Overview')
  const notesArea = useRef<HTMLDivElement>(null)
  function focusNote() {
    notesArea.current?.querySelector('textarea')?.focus()
  }
  useEffect(() => {
    if (tab === 'Notes') focusNote()
  }, [tab])
  const [history, setHistory] = useState<ContactHistory | null>(null),
    [error, setError] = useState(false),
    [retry, request] = useState(0)
  const demo = session.actor === 'demo',
    readOnly = session.preview && !demo
  const [channel, setChannel] = useState(t.type)
  const { contactId, companyId, taskUrl, contactUrl, doNotContact } = t.raw
  const ownershipConflict = !!(t.raw.ownershipConflict || t.raw.ownershipReason)
  const record = demo ? '' : hubLink(contactUrl || taskUrl)
  const verified = hasTaskContact(t.raw)
  const disabled = !!doNotContact || !verified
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
  const linked = hasWorkContact(t.raw)
  const reviewNote = !demo && reviewTaskNote(t.raw)
  const noteOnly = reviewNote && linked && !readOnly && t.raw.owner === session.owner
  const held = t.raw.hiringReview && t.raw.hiringReview.status !== 'released'
  const numbers = linked && !disabled && !t.raw.workspaceChannels?.call && t.raw.phoneDetails?.[0]?.number === p.phone
    ? t.raw.phoneDetails : undefined
  const timeline = (
    <LastTouch
      key={receipts.length + ':' + notes.length}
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
    if (tab === 'Overview' || tab === 'Messages' || demo || !verified)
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
  }, [tab, t.id, contactId, companyId, verified, demo, session, retry, receipts.length])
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
            {p.title && t.raw.company ? ' at ' : ''}
            <b>{t.raw.company}</b>
            {linked && t.raw.contactOnly && !companyStatus && <span>{p.title || t.raw.company ? ' · ' : ''}Contact only</span>}
          </p>
          {companyStatus && <p role="status">{companyStatus}</p>}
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
      {reviewNote && (
        <div role="status" className="problem review-note">
          <strong>Review the contact restriction or wrong number before continuing.</strong>
          <details>
            <summary>Review task note</summary>
            <p dir="auto">{t.raw.context}</p>
          </details>
        </div>
      )}
      {disabled ? (
        <p role="status" className="problem">
          {ownershipConflict
            ? t.raw.ownershipReason || 'Ownership changed. Continue with another task.'
            : doNotContact
              ? 'Contact restricted. Outreach is paused.'
              : 'Verify the contact and company in HubSpot.'}
        </p>
      ) : noteOnly ? null : (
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
      {prep && (t.raw.ats?.linked || t.raw.contactOnly) && (
        <ResearchButton prep={prep} company={t.raw.company} name={p.name}
          select={t.raw.contactOnly ? selectForPrep : undefined} companyStatus={companyStatus} />
      )}
      <div className="prof-actions">
        {noteOnly ? (
          <button className="btn primary" onClick={() => tab === 'Notes' ? focusNote() : select('Notes')}>
            <PencilLine size={16} />
            Write a note
          </button>
        ) : (
          <button className="btn primary" disabled={disabled} onClick={() => start(channel)}>
            <I size={16} />
            {actionLabel(channel)}
          </button>
        )}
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
        <div className="profile-steps">
          <button className="btn contact-tools" onClick={tools}>
            <SlidersHorizontal size={14} />
            Contact tools
          </button>
          {nextTask && <button className="btn contact-tools" aria-label="Next contact task" onClick={nextTask}>
            Next task <ChevronRight size={15} />
          </button>}
        </div>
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
            <div className="direct-contact">
              {(numbers?.length ? numbers : [{label: 'Phone', number: p.phone}]).map(({label, number}) => (
                <div className="fact" key={number || 'missing'}>
                  <Phone size={14} />
                  <span dir="ltr">{number || 'Phone unavailable'}</span>
                  {number && <>
                    <small>{label}</small>
                    <button className="icon" onClick={() => copy(number)} aria-label={'Copy ' + number}>
                      <Copy size={14} />
                    </button>
                  </>}
                </div>
              ))}
              <div className="fact">
                <Mail size={14} />
                <span dir="ltr">{p.email || 'Email unavailable'}</span>
                {p.email && (
                  <button className="icon" onClick={() => copy(p.email)} aria-label={'Copy ' + p.email}>
                    <Copy size={14} />
                  </button>
                )}
              </div>
            </div>
            {timeline}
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
            {held && linked && (
              <p className="problem" role="status">Hiring hooks paused. Review the signal in Contact tools.</p>
            )}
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
            <details className="profile-more">
              <summary>Company details</summary>
              <div className="profile-extra">
                <TaskHiringBrief task={t.raw} />
                {((linked && companyId) || demo) && <CallWindow task={t.raw} session={session} />}
                <div className="fact"><MapPin size={16} /><span dir="auto">{p.loc || 'Location unavailable'}</span></div>
                <div className="fact"><Factory size={16} /><span dir="auto">{t.raw.industry || 'Industry unavailable'}</span></div>
                <div className="fact">
                  <Users size={16} />
                  <span dir="auto">
                    {count !== undefined ? count.toLocaleString('en') + ' employees' : 'Headcount unavailable'}
                    {size && size !== 'Unknown' ? ' · ' + size : ''}
                  </span>
                </div>
              </div>
            </details>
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
                    {history.timeline && <details>
                      <summary>Contact timeline ({history.timeline.length})</summary>
                      {history.incomplete && <p>Some records are unavailable. Check HubSpot for the complete history.</p>}
                      {history.timeline.map((entry,index)=><article key={index}>
                        <strong>{entry.kind}</strong> · {entry.at?new Date(entry.at).toLocaleString():'Unknown date'}
                        <p dir="auto" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{entry.text}</p>
                      </article>)}
                    </details>}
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
              <div className="notes" ref={notesArea}>
                <SaveNote
                  drafts={drafts}
                  task={t.raw}
                  session={session}
                  saved={(value) => {
                    save(value)
                    request((n) => n + 1)
                  }}
                />
                {t.raw.context && !reviewNote && (
                  <details className="task-note">
                    <summary>Task note</summary>
                    <p className="follow-note" dir="auto">{t.raw.context}</p>
                  </details>
                )}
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
            ) : !verified ? (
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
