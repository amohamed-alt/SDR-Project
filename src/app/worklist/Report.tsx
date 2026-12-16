'use client'

import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import {
  ArrowUpRight,
  CheckCheck,
  CircleAlert,
  Clock3,
  Flame,
  Layers,
  LoaderCircle,
  TimerReset,
} from 'lucide-react'
import { SDR_OWNERS, type SdrKey } from '../../lib/sdr-owners'
import type { DailyActivityDatum } from '../../lib/types'
import type { SdrSummary } from '../../lib/sdr-comparison'
import { dateFrom, kinds, type Kind, type Task } from './queue'
import { ReviewPanel } from './ReviewPanel'
import { typeIcon } from './ui'
import s from './Report.module.css'

type Props = {
  tasks: Task[]
  openTask: (task: Task) => void
  manager: boolean
  report: SdrSummary | null
  open: number
  overdue: number
  urgent: number
  started: number
  partial: boolean
  show: (v: 'Worklist' | 'Overdue' | 'High priority' | 'Started' | 'Completed') => void
  owner: string
  loading: boolean
  error: string
}
const indicators = [
  ['calls', 'Calls'],
  ['connected', 'Connected'],
  ['tasksCompleted', 'Tasks done'],
  ['meetingsBooked', 'Booked'],
] as const
const channels = {
  Call: ['calls', '#087a50', 'Calls'],
  Email: ['outgoingEmailsLogged', '#8852c9', 'Outgoing email'],
  LinkedIn: ['linkedinMessages', '#176fc5', 'LinkedIn'],
  WhatsApp: ['whatsAppMessages', '#249667', 'WhatsApp'],
} as const
const fmt = new Intl.NumberFormat('en-US')
const number = (n: number | undefined) => (n === undefined ? '—' : fmt.format(n))
const label = (key: string, weekday = false) =>
  new Date(key + 'T12:00:00Z').toLocaleDateString(
    'en-US',
    weekday
      ? { weekday: 'short', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', timeZone: 'UTC' },
  )
const timestamp = (v: string) =>
  new Date(v).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Riyadh',
  })

type Datum = DailyActivityDatum | undefined
function sum(days: Datum[], key: keyof DailyActivityDatum) {
  let count = 0
  for (const day of days) {
    const value = day?.[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
    count += value
  }
  return count
}
function channelValue(days: Datum[], kind: Kind) {
  // WhatsApp and LinkedIn use the same communication records. A missing
  // coverage signal makes a zero inconclusive on both channels.
  if (kind === 'WhatsApp' && days.some((day) => day?.linkedinMessages === undefined)) return undefined
  if (kind === 'Email' && days.every((day) => day?.outgoingEmailsLogged === undefined))
    return sum(days, 'emailsSent')
  return sum(days, channels[kind][0])
}

export default function Report({
  tasks,
  openTask,
  manager,
  report,
  open,
  overdue,
  urgent,
  started,
  partial,
  show,
  owner,
  loading,
  error,
}: Props) {
  const [metric, setMetric] = useState<(typeof indicators)[number][0]>('calls')
  const [selection, select] = useState('')
  const [hover, setHover] = useState('')
  const reduce = useReducedMotion()
  const reps = Object.hasOwn(SDR_OWNERS, owner) ? SDR_OWNERS[owner as SdrKey] : undefined
  const snapshot = report?.meta
  const dates = Array.from({ length: 7 }, (_, i) => dateFrom(i - 6))
  const end = dates[6]
  const days = dates.map((date) => report?.dailyActivities.find((d) => d.date === date))
  const selected = dates.includes(selection) ? selection : ''
  const range = selected ? [days[dates.indexOf(selected)]] : days
  const title = selected ? label(selected) : label(dates[0]) + ' – ' + label(end)
  const status = loading
    ? 'Updating…'
    : snapshot
      ? 'Updated ' + timestamp(snapshot.generatedAt)
      : 'No snapshot'
  const cards = [
    ['Worklist', 'Worklist', open, Layers, '#087a50'],
    ['Overdue', 'Overdue', overdue, Clock3, '#d44352'],
    ['High priority', 'High priority', urgent, Flame, '#c26420'],
    ['Started', 'Started', started, TimerReset, '#3077c7'],
    ['Completed', 'Done today', days[6]?.tasksCompleted, CheckCheck, '#087a50'],
  ] as const
  const max = Math.max(1, ...days.map((d) => d?.[metric] ?? 0))
  const channelCounts = kinds.map((kind) => channelValue(range, kind))
  const maxChannel = Math.max(1, ...channelCounts.map((n) => n ?? 0))
  const calls = sum(range, 'calls'),
    connected = sum(range, 'connected')
  const connectionRate =
    calls && connected !== undefined ? Math.round((1000 * connected) / calls) / 10 : undefined
  const caption = indicators.find(([k]) => k === metric)?.[1]
  const active = hover || selected
  return (
    <div className={s.report}>
      <div className={s.header}>
        <div>
          <h2>{snapshot?.isDemo ? 'Local preview' : reps?.name || snapshot?.ownerName || owner}</h2>
          <p>
            {snapshot?.isDemo ? 'Preview data' : 'HubSpot'} · Riyadh time · {status}
          </p>
        </div>
        {loading && <LoaderCircle aria-label="Updating" className={s.loader} size={18} />}
      </div>
      {error && (
        <p className={s.warning} role="status">
          <CircleAlert size={16} />
          {error}
        </p>
      )}
      {partial && (
        <p className={s.warning} role="status">
          <CircleAlert size={16} />
          Open task counts cover the loaded rows only.
        </p>
      )}
      <div className={s.kpis}>
        {cards.map(([target, name, value, Icon, color]) => (
          <button className={s.tile} key={target} onClick={() => show(target)}>
            <span>
              <Icon color={color} size={17} />
              {name}
              <ArrowUpRight size={15} />
            </span>
            <b>{number(value)}</b>
          </button>
        ))}
      </div>
      <ReviewPanel tasks={tasks} openTask={openTask} manager={manager} owner={owner} />
      {report ? (
        <>
          <div className={s.row}>
            <h2>
              Activity <small>{title}</small>
            </h2>
            <div className={s.segment}>
              <button aria-pressed={selected === end} onClick={() => select(end)}>
                Today
              </button>
              <button aria-pressed={!selected} onClick={() => select('')}>
                Last 7 days
              </button>
            </div>
          </div>
          <div className={s.panels}>
            <section className={s.panel} aria-label="Daily activity">
              <div className={s.metrics}>
                {indicators.map(([key, name]) => (
                  <button key={key} onClick={() => setMetric(key)} aria-pressed={metric === key}>
                    {name}
                    <strong>{number(sum(range, key))}</strong>
                  </button>
                ))}
              </div>
              <div className={s.chart} role="group" aria-label={caption + ' by day'}>
                {dates.map((date, index) => {
                  const value = days[index]?.[metric]
                  return (
                    <button
                      className={s.column}
                      key={date}
                      aria-pressed={date === selected}
                      aria-label={label(date) + ' · ' + caption + ' · ' + (value ?? 'Unavailable')}
                      onMouseEnter={() => setHover(date)}
                      onMouseLeave={() => setHover('')}
                      onClick={() => select(date === selected ? '' : date)}
                    >
                      <span className={s.bar}>
                        <motion.span
                          className={s.fill}
                          data-dim={!!active && active !== date}
                          initial={reduce ? false : { height: 0 }}
                          animate={{ height: ((value ?? 0) / max) * 100 + '%' }}
                          transition={{ duration: reduce ? 0 : 0.36, ease: 'easeOut' }}
                        >
                          <b>{number(value)}</b>
                        </motion.span>
                      </span>
                      <span>{label(date, true)}</span>
                    </button>
                  )
                })}
              </div>
              <p className={s.hint}>
                {hover
                  ? label(hover) + ' · ' + caption + ' · ' + number(days[dates.indexOf(hover)]?.[metric])
                  : 'Select a day to see its activity. Booked counts meetings by creation date.'}
              </p>
            </section>
            <section className={s.panel}>
              <div className={s.channelHead}>
                <h3>Channel activity</h3>
                <span>{title}</span>
              </div>
              {kinds.map((kind, index) => {
                const Icon = typeIcon[kind],
                  count = channelCounts[index]
                const [, color, name] = channels[kind]
                return (
                  <div className={s.channel} key={kind}>
                    <span style={{ color }}>
                      <Icon size={16} />
                    </span>
                    {kind === 'Email' && range.every((d) => d?.outgoingEmailsLogged === undefined)
                      ? 'Emails sent'
                      : name}
                    <strong>{number(count)}</strong>
                    <div>
                      <motion.i
                        style={{ background: color }}
                        initial={reduce ? false : { width: 0 }}
                        animate={{ width: ((count ?? 0) / maxChannel) * 100 + '%' }}
                        transition={{ duration: reduce ? 0 : 0.45, ease: 'easeOut' }}
                      />
                    </div>
                  </div>
                )
              })}
              <div className={s.rate}>
                <span>Call connection rate</span>
                <strong>{connectionRate === undefined ? '—' : connectionRate + '%'}</strong>
              </div>
            </section>
          </div>
          <p className={s.caption}>
            Task counts above show the current queue. Activity counts use{' '}
            {snapshot?.isDemo ? 'local preview data' : 'HubSpot logs'} from {label(dates[0])} to{' '}
            {label(end)}. A dash means unavailable.
          </p>
          {!!snapshot?.warnings?.length && (
            <details className={s.warning}>
              <summary>Source warnings ({snapshot.warnings.length})</summary>
              {snapshot.warnings.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </details>
          )}
        </>
      ) : (
        <div className={s.panel} role="status">
          {loading ? 'Loading activity…' : 'Activity is unavailable for this workspace.'}
        </div>
      )}
    </div>
  )
}
