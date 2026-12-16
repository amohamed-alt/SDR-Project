'use client'

import {useEffect, useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {triggerLabels, triggerSources} from '@/lib/trigger-snapshot'
import type {TriggerReport} from '@/lib/trigger-results'
import type {WorkSession} from './Gate'
import styles from './TriggerResults.module.css'

const stamp = (v:number) => new Date(v).toLocaleString('en-GB',{
  month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Riyadh',
})
const rate = (n:number,total:number) => total ? (100*n/total).toFixed(1)+'%' : '—'
const delta = (n:number) => n>0?'+'+n:String(n)
const measures = [
  ['companies','Companies'],['replied','Replied'],['positive','Positive'],['booked','Booked'],['held','Held'],['qualified','Qualified'],
] as const

function Comparison({report}: {report:TriggerReport}) {
  const {current,previous} = report
  const a = current.totals, b = previous.totals
  const known = a.linkedQualified + a.notQualified
  const oldKnown = b.linkedQualified + b.notQualified
  return <>
    <div className={styles.top}>
      <h3>{report.product} · unique companies</h3>
      <small>Updated {stamp(report.generatedAt)} · Riyadh</small>
    </div>
    <div className={styles.range}>
      <span><b>Current</b> {stamp(current.from)} – {stamp(current.to)}</span>
      <span><b>Previous</b> {stamp(previous.from)} – {stamp(previous.to)}</span>
    </div>
    <div className={styles.tiles}>
      {measures.map(([k,label])=><div key={k}>
        <span>{label}</span><strong>{a[k]}</strong>
        <small>{b[k] || b.companies ? b[k]+' prior · '+delta(a[k]-b[k]) : 'No prior cohort'}</small>
      </div>)}
    </div>
    <div className={styles.summary}>
      <b>What changed?</b>
      <p>Volume · {a.touches} confirmed messages or calls to {a.contacts} people vs {b.touches} to {b.contacts} previously.
        {' '}Booking reach · {rate(a.booked,a.companies)} of companies vs {rate(b.booked,b.companies)}.</p>
      <p>Attendance · {a.linkedHeld} of {a.linkedBookings} linked bookings held vs {b.linkedHeld} of {b.linkedBookings}.
        {' '}{a.upcoming} upcoming · {a.changed} canceled or moved · {a.noShows} no-shows · {a.unverified} to verify.</p>
      <p>Sales decision · {a.linkedQualified} of {known} reviewed meetings qualified ({rate(a.linkedQualified,known)}) vs {b.linkedQualified} of {oldKnown} ({rate(b.linkedQualified,oldKnown)}).
        {' '}{a.pending} held meetings still need feedback vs {b.pending} previously.</p>
      {!!(a.open+b.open)&&<p className={styles.note}>{a.open} current and {b.open} prior touches still have time to receive a reply or booking. Use full windows for comparison.</p>}
      {!!(a.legacy+b.legacy)&&<p className={styles.note}>Some messages predate trigger tracking. Earlier calls may be missing. Compare collection coverage before interpreting changes.</p>}
    </div>
  </>
}

function Results({report,group}: {report:TriggerReport;group:string}) {
  const {current,previous}=report
  const totals=current.totals
  return <>
    <Comparison report={report}/>
    <div className={styles.top}>
      <h3>{group==='used'?'Opening used':'Opening recommended'} · company outcomes</h3>
      <small>{current.multiple} companies in multiple rows · totals deduplicated</small>
    </div>
    {current.groups.length ? <div className={styles.list}>
      {current.groups.map(r=>{
        const old=previous.groups.find(row=>row.key===r.key)
        return <article key={r.key}>
          <div>
            <b>{r.key==='unknown'?'Unattributed':triggerLabels[r.key]}</b>
            <small>{r.sources.map(k=>triggerSources[k]).join(' · ')}{r.latest?' · latest check '+stamp(r.latest):''}</small>
            {(r.key==='job'||r.key==='graduate')&&<small>{r.recentJobs} with a posting dated within 7 days of contact</small>}
            {old&&<small>Prior · {old.companies} companies, {old.held} held, {old.qualified} qualified</small>}
          </div>
          <div className={styles.figures}>
            {measures.map(([k,label])=><span key={k}><b>{r[k]}</b>{label}</span>)}
          </div>
        </article>
      })}
    </div>:<p role="status">No matching confirmed contacts for this period. An empty cohort has no conversion rate.</p>}
    <p>{totals.matched} exact message matches · {totals.declared} rep-confirmed call openings · {totals.unmatched} unclassified · {totals.missing} missing or withheld · {totals.legacy} before tracking. {report.missingCompany} excluded across both periods without a company link.</p>
    <details>
      <summary>How attribution works</summary>
      <p>Connected calls and confirmed Gmail, LinkedIn and WhatsApp messages enter the report. A written opening must match a supported hiring message. A rep can mark a spoken opening when logging a connected call. Automatically reconciled calls without a confirmed script remain unattributed.</p>
      <p>The first hiring suggestion supported by evidence at contact time is the recommendation. An edited message can stay unmatched. Recommendations do not prove what was said.</p>
      <p>Replies use the reported message channel. A booking links to the latest confirmed contact on the same rep, person and company within 14 days. Each receipt can earn one booking. Held requires a completed HubSpot meeting with the expected contact and host. Qualification requires a sales decision. Attendance and feedback reflect the latest available checks.</p>
      <p>Company counts overlap across triggers. The same company counts once per metric in the total. Rates are descriptive. Changes in audience, operator, activity coverage and follow-up time can affect results.</p>
    </details>
  </>
}

function Panel({session}: {session: WorkSession}) {
  const [days,period]=useState('30'), [group,groupBy]=useState('used')
  const [channel,filter]=useState(''), [market,area]=useState('')
  const [mature,full]=useState(false), [version,refresh]=useState(0)
  const [response,save]=useState<{key:string;value:TriggerReport | null}>()
  const params=new URLSearchParams({days,group,mature:mature?'yes':'no'})
  if(channel)params.set('channel',channel)
  if(market)params.set('market',market)
  const url='/api/workspace/trigger-results?'+params
  const key=url+'/'+version+'/'+session.owner
  const report=response?.key===key?response.value:undefined
  useEffect(()=>{
    const ctrl=new AbortController()
    fetch(url,{signal:ctrl.signal,cache:'no-store',headers:session.headers})
      .then(async r=>{
        if(!r.ok)throw Error()
        const data=await r.json()
        if(data.owner!==session.owner || !data.current?.totals || !Array.isArray(data.markets))throw Error()
        if(!ctrl.signal.aborted)save({key,value:data})
      })
      .catch(()=>{if(!ctrl.signal.aborted)save({key,value:null})})
    return ()=>ctrl.abort()
  },[url,key,session.headers,session.owner])
  const markets=[...new Set([...(report?.markets || []),market].filter(Boolean))]
  return <>
    <div className={styles.filters}>
      <label>Compare<select value={days} onChange={e=>period(e.target.value)}>
        {['7','14','30'].map(n=><option key={n} value={n}>{n} days</option>)}
      </select></label>
      <label>Group by<select value={group} onChange={e=>groupBy(e.target.value)}>
        <option value="used">Opening used</option><option value="recommended">Recommended</option>
      </select></label>
      <label>Channel<select value={channel} onChange={e=>{filter(e.target.value);area('')}}>
        <option value="">All channels</option><option value="call">Connected calls</option>
        <option value="email">Email</option><option value="linkedin">LinkedIn</option><option value="whatsapp">WhatsApp</option>
      </select></label>
      <label>Market<select value={market} onChange={e=>area(e.target.value)}>
        <option value="">All markets</option>{markets.map(m=><option key={m}>{m}</option>)}
      </select></label>
      <button type="button" disabled={report===undefined} onClick={()=>refresh(v=>v+1)}><RefreshCw size={14}/> Refresh</button>
    </div>
    <label className={styles.check}><input type="checkbox" checked={mature} onChange={e=>full(e.target.checked)}/> Full response windows only · end both comparisons 14 days earlier</label>
    {report?<Results report={report} group={group}/>:<p role="status">{report===null?'Results unavailable. Refresh or check manager access.':'Checking confirmations and meeting feedback…'}</p>}
  </>
}

export function TriggerResults({session}:{session:WorkSession}) {
  return <section className={styles.panel} aria-label="Trigger results">
    {session.actor==='demo'?<>
      <h3>Trigger results · illustrative example</h3>
      <p>Suppose ten companies received a message about an HR email. Three booked meetings, two attended and one was qualified. The other held meeting is awaiting feedback.</p>
      <p>That is 30% booking reach and one qualified company. The pending review remains open. No live activity or company records are loaded in this preview.</p>
    </>:session.actor==='manager'?<Panel key={session.owner} session={session}/>:<p>Manager access required.</p>}
  </section>
}
