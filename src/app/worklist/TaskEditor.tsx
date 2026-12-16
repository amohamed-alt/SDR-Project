import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Flag, Search } from 'lucide-react'
import { dateKey, kinds, niceDate, type Person, dateFrom, type Kind, type Task } from './queue'
import { Face, Modal, spring, typeIcon } from './ui'

export type Plan = Pick<Task, 'pid' | 'type' | 'day' | 'time' | 'urgent' | 'note'>
type Props = {
  existing?: Task
  initialPid?: string
  onSave: (t: Plan) => void
  close: () => void
  people: Person[]
  busy: boolean
  failure: string
  owner: string
}
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const fullFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' })

function Calendar({ value, select }: { value: string; select: (day: string) => void }) {
  const [cursor, setCursor] = useState(() => new Date(value + 'T12:00:00'))
  const year = cursor.getFullYear(),
    month = cursor.getMonth()
  const start = new Date(year, month, 1).getDay()
  const count = new Date(year, month + 1, 0).getDate()
  const grid = useRef<HTMLDivElement>(null)
  function move(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (!(e.key in delta)) return
    e.preventDefault()
    const next = new Date(year, month, i + delta[e.key])
    setCursor(next)
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus(),
    )
  }
  return (
    <motion.div className="te-calendar" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
      <div className="te-month">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setCursor(new Date(year, month - 1, 1))}
        >
          <ChevronLeft size={16} />
        </button>
        <strong aria-live="polite">{monthFormat.format(cursor)}</strong>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => setCursor(new Date(year, month + 1, 1))}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div ref={grid} className="te-grid">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((s) => (
          <span key={s}>{s}</span>
        ))}
        {Array.from({ length: count }, (_, i) => {
          const d = new Date(year, month, i + 1),
            key = dateKey(d)
          return (
            <button
              type="button"
              key={key}
              aria-label={fullFormat.format(d)}
              style={i === 0 ? { gridColumnStart: start + 1 } : undefined}
              tabIndex={cursor.getDate() === i + 1 ? 0 : -1}
              onKeyDown={(e) => move(e, i + 1)}
              aria-pressed={key === value}
              aria-current={key === dateFrom() ? 'date' : undefined}
              onClick={() => select(key)}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
    </motion.div>
  )
}

export function TaskEditor({
  existing,
  initialPid,
  onSave,
  close,
  people,
  busy,
  failure,
  owner,
}: Props) {
  const today = dateFrom(),
    tomorrow = dateFrom(1)
  const [pid, setPid] = useState(existing?.pid ?? initialPid)
  const [type, setType] = useState<Kind>(existing?.type ?? 'Call')
  const [day, setDay] = useState(existing?.day ?? tomorrow)
  const [time, setTime] = useState(existing?.time ?? '10:00')
  const [urgent, setUrgent] = useState(existing?.urgent ?? false)
  const [note, setNote] = useState(existing?.note ?? '')
  const [query, setQuery] = useState(''),
    [active, setActive] = useState(0)
  const [open, setOpen] = useState(false),
    [calendar, setCalendar] = useState(false)
  const [error, setError] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLButtonElement>(null)
  const id = useId(),
    selected = people.find((p) => p.id === pid)
  const matches = people.filter((p) =>
    [p.name, p.company, p.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  function choose(key: string) {
    setPid(key)
    setError(false)
    setQuery('')
    setOpen(false)
    setActive(0)
  }
  function searchKeys(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      setQuery('')
      return
    }
    if (e.key === 'Enter' && open) {
      e.preventDefault()
      if (matches[active]) choose(matches[active].id)
      return
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const n = matches.length,
      next = open && n ? (active + (e.key === 'ArrowUp' ? -1 : 1) + n) % n : 0
    setOpen(true)
    setActive(next)
    requestAnimationFrame(() =>
      document.getElementById(id + 'opt' + next)?.scrollIntoView({ block: 'nearest' }),
    )
  }
  function selectDay(key: string) {
    setDay(key)
    setCalendar(false)
  }
  const other = day !== today && day !== tomorrow
  return (
    <Modal title={existing ? 'Reschedule task' : 'New follow-up'} close={close}>
      <form
        className="te-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!pid) {
            setError(true)
            setOpen(true)
            input.current?.focus()
            return
          }
          onSave({
            pid,
            type,
            day,
            time,
            urgent,
            note: note.trim() || undefined,
          })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && calendar && !e.defaultPrevented) {
            e.stopPropagation()
            setCalendar(false)
            picker.current?.focus()
          }
        }}
      >
        <fieldset
          style={{ padding: 0, margin: 0, border: 0, display: 'grid', gap: 14, minWidth: 0 }}
          disabled={!!existing || busy}
        >
          <div className="te-contact">
            <label className="te-label" htmlFor={id + 'contact'}>
              Contact
            </label>
            <div
              className="te-search"
              onClick={() => {
                input.current?.focus()
                setOpen(true)
              }}
            >
              {!open && selected ? <Face id={selected.name} size={30} /> : <Search size={17} />}
              <input
                ref={input}
                id={id + 'contact'}
                type="text"
                autoComplete="off"
                role="combobox"
                aria-expanded={open}
                aria-required="true"
                aria-invalid={error}
                aria-autocomplete="list"
                aria-controls={open ? id + 'options' : undefined}
                aria-activedescendant={open && matches[active] ? id + 'opt' + active : undefined}
                placeholder="Search by name or company"
                value={open ? query : (selected?.name ?? '')}
                onKeyDown={searchKeys}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                  setOpen(true)
                  setQuery(e.target.value)
                  setActive(0)
                }}
                onBlur={() => {
                  setOpen(false)
                  setQuery('')
                  setActive(0)
                }}
              />
              {!open && selected && <span>{selected.company}</span>}
              <ChevronDown size={15} style={{ transform: open ? 'rotate(180deg)' : '' }} />
            </div>
            {open && (
              <motion.div
                role="listbox"
                aria-label="Contacts"
                id={id + 'options'}
                className="te-list"
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
                onMouseDown={(e) => e.preventDefault()}
              >
                {matches.map((p, i) => (
                  <div
                    key={p.id}
                    role="option"
                    id={id + 'opt' + i}
                    aria-selected={pid === p.id}
                    className={i === active ? 'te-highlight' : ''}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(p.id)}
                  >
                    <Face id={p.name} size={33} />
                    <div>
                      <strong>{p.name}</strong>
                      <small>
                        {p.title} · {p.company}
                      </small>
                    </div>
                    {pid === p.id && <Check size={16} />}
                  </div>
                ))}
                {!matches.length && <p role="status">No contacts match your search.</p>}
              </motion.div>
            )}
            {error && <small role="alert">Choose a contact to continue.</small>}
          </div>
          <div>
            <span className="te-label">Task type</span>
            <div className="te-types" role="group" aria-label="Task type">
              {kinds.map((k) => {
                const Icon = typeIcon[k]
                return (
                  <button key={k} type="button" aria-pressed={type === k} onClick={() => setType(k)}>
                    {type === k && (
                      <motion.span className="te-active" layoutId={id + 'kind'} transition={spring} />
                    )}
                    <Icon size={16} />
                    {k}
                  </button>
                )
              })}
            </div>
          </div>
        </fieldset>
        <div>
          <div className="te-schedule">
            <div>
              <span className="te-label">Due date</span>
              <div className="te-days">
                {[today, tomorrow].map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={day === d && !calendar}
                    onClick={() => selectDay(d)}
                  >
                    {niceDate(d)}
                  </button>
                ))}
                <button
                  ref={picker}
                  type="button"
                  aria-label="Pick date"
                  aria-expanded={calendar}
                  aria-pressed={other || calendar}
                  onClick={() => setCalendar(!calendar)}
                >
                  <CalendarDays size={15} />
                  {other ? niceDate(day) : 'Pick'}
                </button>
              </div>
            </div>
            <label>
              <span className="te-label">Time</span>
              <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          {calendar && (
            <Calendar
              value={day}
              select={(key) => {
                selectDay(key)
                picker.current?.focus()
              }}
            />
          )}
        </div>
        <button
          disabled={!!existing || busy}
          className="te-priority"
          type="button"
          role="switch"
          aria-checked={urgent}
          onClick={() => setUrgent(!urgent)}
        >
          <Flag size={16} fill={urgent ? 'currentColor' : 'none'} />
          High priority
          <span>
            <motion.i animate={{ x: urgent ? 15 : 0 }} transition={spring} />
          </span>
        </button>
        <label>
          <span className="te-label">
            Note <em>Optional</em>
          </span>
          <textarea
            disabled={!!existing || busy}
            maxLength={500}
            rows={2}
            placeholder="Add details for this task…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="noticeText">
          HubSpot · {owner} · Riyadh time.{' '}
          {existing
            ? 'Only the due date and time change. This task stays open with its notes. No new task is created.'
            : 'This creates a separate task with the note above. The current task stays open.'}
          {existing?.raw.trials?.connected && ' A connected call is already logged. Choose New follow-up for another call.'}
        </div>
        {failure && (
          <div role="alert" className="problem">
            {failure}
          </div>
        )}
        <div className="te-footer">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className="btn primary">
            {busy ? 'Saving…' : existing ? 'Reschedule in HubSpot' : 'Create in HubSpot'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
