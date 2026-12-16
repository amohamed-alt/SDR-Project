'use client'
import { useState } from 'react'
import { CalendarClock, BriefcaseBusiness, ChartNoAxesCombined, Building2, Presentation } from 'lucide-react'
import type { WorkSession } from './Gate'
import { dateFrom, type Task } from './queue'
import { CareerCoverage } from './CareerIntel'
import { TeamHiring } from './TeamHiring'
import { TriggerResults } from './TriggerResults'
import { DayPlan } from './InsightPlan'
import { AccountReview, Events } from './OpportunityReview'
import s from './Insights.module.css'
type Props = { session: WorkSession; tasks: Task[]; partial: boolean; onOpen: (t: Task) => void }
const areas = [
  ['Career coverage', BriefcaseBusiness],
  ['Day plan', CalendarClock],
  ['Events', Presentation],
  ['Accounts', Building2],
  ['Trigger results', ChartNoAxesCombined],
] as const
export function Insights({ session, tasks, onOpen, partial }: Props) {
  const [area, setArea] = useState('Career coverage')
  const admin = session.actor === 'manager' || session.actor === 'demo'
  const current = tasks.filter((t) => t.day && t.day <= dateFrom())
  return (
    <div className={s.frame}>
      <div className={s.head}>
        <div>
          <h2>Worklist insights</h2>
          <p>
            Check sources, plan calls and review outcomes.{' '}
            {session.actor === 'demo'
              ? 'Illustrative data only.'
              : session.preview
                ? 'Read-only preview.'
                : ''}
          </p>
        </div>
        <span className={s.tag}>
          {current.length} due tasks {partial ? '· partial' : ''}
        </span>
      </div>
      <div className={s.switches} role="group" aria-label="Insight views">
        {areas.slice(0, admin ? 5 : 3).map(([name, Icon]) => (
          <button key={name} aria-pressed={area === name} onClick={() => setArea(name)}>
            <Icon size={15} />
            {name}
          </button>
        ))}
      </div>
      {partial && (
        <p className={s.warning}>
          The worklist is incomplete. Company checks, commitments and matching tasks may still change.
        </p>
      )}
      {session.actor==='manager'&&area==='Career coverage'&&<TeamHiring session={session}/>}
      <div hidden={area !== 'Career coverage'}>
        <CareerCoverage
          key={session.owner + dateFrom()}
          tasks={current}
          onOpen={onOpen}
          historyKey={session.actor === 'demo' ? '' : 'worklist.quality.v1.' + session.owner}
          today={dateFrom()}
          partial={partial}
        />
      </div>
      <div hidden={area !== 'Day plan'}>
        <DayPlan tasks={tasks} session={session} onOpen={onOpen} />
      </div>
      <div hidden={area !== 'Events'}>
        <Events tasks={tasks} session={session} onOpen={onOpen} />
      </div>
      {admin && (
        <div hidden={area !== 'Accounts'}>
          <AccountReview tasks={tasks} session={session} />
        </div>
      )}
      {admin && area === 'Trigger results' && <TriggerResults session={session} />}
    </div>
  )
}
