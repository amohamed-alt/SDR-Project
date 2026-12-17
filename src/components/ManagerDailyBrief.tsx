"use client";

import {useEffect,useState} from "react";
import {ArrowUpRight,CalendarCheck,RefreshCw} from "lucide-react";
import type {ManagerBrief} from "@/lib/manager-daily-brief";
import type {MeetingReview,MeetingSummary} from "@/lib/meeting-feedback";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import {worklistHref} from "@/lib/worklist-entry";
import s from "./ManagerDailyBrief.module.css";

const reps=["marita","daniel"] as const;
type Row=ManagerBrief["team"][number];
const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"});
const fmt=(n:number|null)=>n==null?"—":n.toLocaleString("en-US");
function coach(r:Row,current:boolean){
  if(r.preference)return "Review contact preferences before another touch. Check the original wording in Quality & sync.";
  if(r.timing)return "Check the timing cues in Quality & sync. Confirm whether the buyer requested a specific callback.";
  if(r.negative)return "Review a flagged conversation together. Check the buyer’s objection and how the rep responded.";
  if(!current||r.logged===null||r.connected===null||r.dials===null)return "Refresh reporting before coaching from today’s totals.";
  if(r.dials>r.logged)return "Check unmatched calls in Quality & sync before following up. Different totals can reflect timing.";
  if(r.connected>0&&r.booked===0)return "Review one connected call. Did the buyer agree to a concrete next step?";
  if(r.logged>=r.target)return "Call target reached. Prioritize promised callbacks and meeting follow-ups.";
  return "Check the latest reply and agreed callback time before starting another call.";
}

function RepCard({rep,row,current,detail}:{rep:typeof reps[number];row:Row;current:boolean;detail:ManagerBrief["detail"][number]}){
  const window=row.bestHour,p=row.lemlist;
  return <article className={s.card}>
    <div className={s.line}>
      <h4>{SDR_OWNERS[rep].shortName}</h4>
      <a href={worklistHref({rep,signin:"manager",scope:"today"})}>Open {SDR_OWNERS[rep].shortName}’s queue <ArrowUpRight size={14}/></a>
    </div>
    <div className={s.row}>
      <span><b>{fmt(row.dials)}</b>Dialed</span><span><b>{fmt(row.answered)}</b>Answered</span>
      <span><b>{fmt(row.logged)} / {row.target}</b>Logged</span><span><b>{fmt(row.connected)}</b>Connected</span>
      <span><b>{fmt(row.booked)}</b>Booked</span>
    </div>
    <p>{coach(row,current)}</p>
    <small>Call review cues · {fmt(row.preference)} preference · {fmt(row.timing)} timing · {fmt(row.negative)} negative</small>
    <div className={s.fact}><b>Hour to test</b>
      {window?<span>{String(window.hour).padStart(2,"0")}:00 Riyadh · {window.answered} of {window.dials} answered</span>:
        <span>No clear comparison yet</span>}</div>
    {!!detail?.markets?.length&&<details>
      <summary>Compare by dialing code</summary>
      {detail.markets.map(m=><small key={m.market}>{m.market} · {String(m.hour).padStart(2,"0")}:00 Riyadh · {m.answered} of {m.dials} answered</small>)}
    </details>}
    <div className={s.fact}><b>lemlist</b>
      {p?<span>{p.found} found today · {p.credits} credits<br/>
        Saved numbers · {fmt(p.dialed)} dialed · {fmt(p.answered)} answered · {fmt(p.booked)} with a later booking<br/>
        HubSpot · {fmt(detail?.lemlistConnected??null)} connected numbers</span>:
        <span>Lookup ledger unavailable</span>}</div>
  </article>;
}

const endTime=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit"});
function recoveryList(rows:MeetingReview[]){
  // Collapse by contact across both reps. A moved, completed or upcoming slot
  // never suggests a duplicate invitation, even if it belongs to the other SDR.
  const latest=new Map<string,MeetingReview>();
  for(const item of rows){
    if(!Number.isFinite(item.end)||!/^https:\/\/(?:[\w-]+\.)*hubspot\.com\/contacts\/\d+\/record\/0-1\/\d+(?:\?|$)/i.test(item.contactUrl))continue;
    const person=item.contactUrl.split("?")[0];
    const previous=latest.get(person);
    if(!previous||item.end>previous.end||(item.end===previous.end&&item.status!=="noShows"))latest.set(person,item);
  }
  return Array.from(latest.values()).filter(r=>r.status==="noShows"&&r.end<=Date.now()).sort((a,b)=>b.end-a.end);
}
function MeetingRecovery(){
  const [result,setResult]=useState<{rows:MeetingReview[];unverified:number}>();
  const [status,setStatus]=useState("idle");
  async function check(){
    setResult(undefined);setStatus("loading");
    try{
      const response=await fetch("/api/workspace/meeting-reviews",{cache:"no-store"});
      if(!response.ok)throw Error();
      const report:MeetingSummary=await response.json();
      if(!Array.isArray(report.rows)||!Number.isSafeInteger(report.unverified))throw Error();
      setResult({rows:recoveryList(report.rows),unverified:report.unverified});
      setStatus("ready");
    }catch{setStatus("failed")}
  }
  return <section aria-label="Meeting recovery" className={s.recovery}>
    <div className={s.line}>
      <b>Meeting recovery · Workspace bookings</b>
      <button type="button" disabled={status==="loading"} onClick={check}>{status==="loading"?"Checking bookings…":"Check no-shows"}</button>
    </div>
    {status==="failed"&&<small role="status">Could not verify meeting outcomes. Try again.</small>}
    {result&&<>
      <small role="status">Latest known booking marked as a no-show · {result.rows.length} {result.rows.length===1?"contact":"contacts"} · {result.unverified} unverified</small>
      {result.rows.length>0&&<>
        <p>Check the latest reply, outreach permissions and calendar first. If the buyer still wants to meet, offer two times with the original host.</p>
        <div className={s.reviews}>{result.rows.map(item=><div className={s.line} key={item.key}>
          <div><b dir="auto">{item.company}</b><small>{item.owner==="daniel"?"Daniel":"Marita"} · {item.host} · {endTime.format(item.end)} Riyadh</small></div>
          <a href={item.contactUrl} target="_blank" rel="noreferrer">Review contact <ArrowUpRight size={14}/></a>
        </div>)}</div>
      </>}
    </>}
  </section>;
}

function Summary({data}:{data:ManagerBrief}){
  const [a,b]=data.team;
  const total=(field:"logged"|"connected"|"booked")=>{
    const x=a[field],y=b[field];
    return x===null||y===null?"—":fmt(x+y);
  };
  const hooks=data.hooks30,example=data.example;
  return <>
    <div className={s.line}>
      <strong>{total("logged")} / {a.target+b.target} logged · {total("connected")} connected · {total("booked")} meetings booked</strong>
      <small>{data.day} · {time.format(data.generatedAt)} Riyadh</small>
    </div>
    {!data.maqsamCurrent&&<p className={s.alert} role="status">Maqsam history is missing or delayed. Dial and answer counts may be incomplete.</p>}
    <div className={s.pair}>{reps.map((rep,i)=><RepCard key={rep} rep={rep} row={data.team[i]} current={data.maqsamCurrent} detail={data.detail?.[i]}/>)}</div>
    <div className={s.fact}><b>Hooks · 30 days</b>
      {!hooks?<span>Outcome data unavailable</span>:!hooks.sent?<span>No tracked SDR messages yet</span>:
        <span>{hooks.sent} sent · {hooks.replies} replies · {hooks.positive} positive · {hooks.meetings} booked · {hooks.held} held · {hooks.noShows} no-shows · {hooks.unverified} unverified</span>}
    </div>
    {example&&<small>Hook to review · {example.label} ({example.channel}) · {example.sent} sent · {example.positive} positive · {example.meetings} booked · {example.held} held</small>}
    <MeetingRecovery/>
    <details>
      <summary>What counts and how to read the signals</summary>
      <small>Today in Riyadh. Dialed and answered use outbound Maqsam calls. Answered requires a completed call with positive duration.
        Logged and connected use HubSpot call records and their dispositions. Bookings use the SDR booking marker or creator and the booking date.
        A dash means unavailable. Totals can differ across systems.</small>
      <small>Call cues are prompts to review available Maqsam transcripts, summaries and tags. A missing cue never confirms a clean call.
        Hours compare answer rates over the previous 28 full days. Each qualifying hour needs 20 calls across three days and ten numbers.
        One attempt per number, day and hour. At least two qualifying hours are required.</small>
      <small>Credits are estimated for successful lookups started today. Saved numbers count distinct numbers found in this SDR’s ledger,
        dialed today after lookup. HubSpot matches require an explicit outbound number. Incomplete destination evidence leaves that count blank.
        A later booking requires an answered call and the same matched contact and SDR.
        Hook counts follow tracked sends over 30 days. Examples require ten recipients, complete response windows and isolated company touches.
        Other interactions may also have contributed to each booking.</small>
    </details>
  </>;
}

export function ManagerDailyBrief(){
  const [revision,refresh]=useState(0);
  const [state,update]=useState<{data?:ManagerBrief;failed?:boolean}>({});
  useEffect(()=>{
    const c=new AbortController();
    fetch("/api/workspace/daily-brief",{signal:c.signal,cache:"no-store"}).then(async res=>{
      if(!res.ok)throw Error();
      const data=await res.json();
      if(!data?.day||!Number.isFinite(data.generatedAt)||!Array.isArray(data.team)||data.team.length!==2||data.team.some((r:Row)=>!r?.target))throw Error();
      if(!c.signal.aborted)update({data});
    }).catch(()=>{if(!c.signal.aborted)update({failed:true})});
    return ()=>c.abort();
  },[revision]);
  return <section className={s.brief} aria-label="Manager daily brief">
    <div className={s.line}>
      <h3><CalendarCheck size={18}/> Daily brief</h3>
      <button disabled={!state.data&&!state.failed} onClick={()=>{update({});refresh(x=>x+1)}}><RefreshCw size={14}/> Refresh brief</button>
    </div>
    {state.failed?<p role="status">Daily brief unavailable. Refresh to retry.</p>:
      state.data?<Summary data={state.data}/>:<small role="status">Checking call and meeting records…</small>}
  </section>;
}
