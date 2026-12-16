'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, RefreshCw } from 'lucide-react'
import { reviewQueue, reviewOutcomes, type ReviewGroup } from '../../lib/worklist-review'
import { replyRate } from '../../lib/hook-guidance'
import type { HookRow } from '../../lib/workspace-hooks'
import type { Task } from './queue'
import styles from './ReviewPanel.module.css'

const groups = [
  ['next', 'Follow-up review', 'Open the original task to check replies and existing commitments.'],
  ['online', 'Online leads', '24h from contact creation to first CRM engagement. This can include starting a task. Confirm a human reply separately.'],
  ['data', 'CRM checks', 'Check the first issue shown on each task before acting. No records are changed.'],
  ['roles', 'One contact', 'Only one linked person in the loaded tasks for this company. Ask who evaluates and who approves. A title alone cannot confirm the decision-maker.'],
] as const

export function ReviewPanel({ tasks, openTask, manager, owner }: {
  tasks: Task[]
  openTask: (task: Task) => void
  manager: boolean
  owner: string
}) {
  const [now, update] = useState(() => Date.now())
  const [selected, select] = useState<ReviewGroup>()
  const [limit, show] = useState(5)
  const [opened, expand] = useState(false)
  useEffect(() => {
    const timer = window.setInterval(() => update(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const {result, sla} = reviewQueue(tasks, now)
  const active = selected && result[selected]
  return (
    <section className={styles.review} aria-label="End-of-day review">
      <div className={styles.top}>
        <h3>End-of-day review</h3><small>Current open tasks · loaded rows only</small>
      </div>
      <div className={styles.pills}>
        {groups.map(([id, label]) =>
          <button type="button" key={id} aria-expanded={selected === id} onClick={()=>{
            show(5)
            select(current => current === id ? undefined : id)
          }}>
            <span>{label}</span><b>{result[id].length}</b>
          </button>
        )}
      </div>
      {active && (
        <div className={styles.content}>
          <p>{groups.find(([id]) => id === selected)?.[2]}</p>
          {selected === 'online' &&
            <div className={styles.tally}>
              <span>{sla.met} within 24h</span><span>{sla.late} over 24h</span><span>{sla.unknown} unknown</span>
            </div>}
          {!active.length && <small>No matching rows in this queue.</small>}
          {active.slice(0, limit).map(({ task, reason }) => (
            <button type="button" key={task.id} className={styles.record} onClick={() => openTask(task)}>
              <bdi>{[task.raw.firstName,task.raw.lastName].filter(Boolean).join(' ') || 'Check contact'} · {task.raw.company || 'Check company'}</bdi>
              <span>{reason}</span><ArrowUpRight size={14} aria-hidden />
            </button>
          ))}
          {active.length > limit &&
            <button className={styles.more} type="button" onClick={()=>show(limit + 10)}>Show more ({active.length - limit})</button>}
        </div>
      )}
      {manager && <>
        <button className={styles.toggle} type="button" aria-expanded={opened} onClick={()=>expand(!opened)}>
          <span>Reply signals &amp; email A/B results</span>
          <ChevronDown size={16} aria-hidden/>
        </button>
        {opened && <ManagerResults key={owner} owner={owner}/>}
      </>}
    </section>
  )
}

function ManagerResults({owner}: {owner: string}) {
  const [single, select] = useState(false)
  const [version, refresh] = useState(0)
  return <div className={styles.content}>
    <div className={styles.top}>
      <label><input type="checkbox" checked={single} onChange={e => select(e.target.checked)} /> Isolated sends with a full 14-day window</label>
      <button type="button" onClick={()=>refresh(v=>v+1)} className={styles.more}><RefreshCw size={13}/> Refresh results</button>
    </div>
    <OutcomeRows key={version + '/' + single} single={single} owner={owner}/>
  </div>
}

function OutcomeRows({owner,single}: {owner: string; single: boolean}) {
  const [rows, set] = useState<HookRow[] | null>()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/workspace/hooks' + (single ? '?window=full&company=single' : ''),
      {signal: controller.signal, cache:'no-store'})
      .then(async response => {
        if (!response.ok) throw Error()
        const data = await response.json()
        if (!Array.isArray(data.rows)) throw Error()
        if (!controller.signal.aborted) set(data.rows)
      })
      .catch(()=>{ if (!controller.signal.aborted) set(null) })
    return () => controller.abort()
  }, [single])
  if (!rows) return <p role="status">{rows === null ? 'Manager results unavailable. Refresh to try again.' : 'Checking confirmed sends and outcomes…'}</p>
  const {signals, compare} = reviewOutcomes(rows,owner)
  return <>
    <p>Last 30 days · this workspace · all logged message channels. Labels reflect rep reviews. A price request alone does not establish an objection.</p>
    <div className={styles.tally}>
      <span>{signals.replies} replies</span><span>{signals.price} price only</span>
      <span>{signals.declined} declined</span><span>{signals.need} named a need</span>
      <span>{signals.meeting} asked to meet</span><span>{signals.unknown} unlabelled</span>
    </div>
    {signals.declined > 0 && <p>Keep refusals paused. Review the original request before any next step.</p>}
    <h4>Email CTA test · A offers an example, B asks about the process</h4>
    {!compare.length && <p>No matching test sends. In Hooks &amp; CTA, choose the assigned test question on an eligible outbound email.</p>}
    {compare.map(({lang,operator,arms}) => (
      <div key={lang+operator} className={styles.cohort}>
        <strong>{lang.toUpperCase()} · {operator === 'manager' ? 'Manager' : 'SDR'}</strong>
        {(['A','B'] as const).map(arm=>{
          const row = arms[arm]
          const rate = row && replyRate(row)
          return <div key={arm} className={styles.line}>
            <b>{arm}</b>
            {row ? <span>{row.sent} sent · {row.fullWindow} aged 14 days · {row.replies} replies{rate != null ? ' ('+rate+'%)' : ''} · {row.positive} positive · {row.held} meetings held · {row.unverified} to verify</span>
              : <span>No matching sends</span>}
          </div>
        })}
      </div>
    ))}
    <small>
      Company ID sets the assignment. Only confirmed in-app Gmail sends with the opted-in question and matching copy count.
      Reply rates require 20 distinct, isolated companies with complete history per row. Other copy and audiences can differ. These figures cannot establish a winner.
    </small>
  </>
}
