"use client";

import {useEffect,useRef,useState} from "react";
import {Clock3,RefreshCw,UsersRound,ArrowUpRight} from "lucide-react";
import type {TeamSnapshot} from "@/lib/team-presence";
import {checkTeamQueues,type TeamQueues} from "@/lib/team-attention";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import {worklistHref} from "@/lib/worklist-entry";
import {LeadInventory} from "./LeadInventory";
import {ManagerDailyBrief} from "./ManagerDailyBrief";
import {TeamOwnership} from "./TeamOwnership";
import s from "./TeamView.module.css";

type Usage={day:string;model:string;configured:boolean;workspace:number;workspaceDailyLimit:number|null;
  monthly?:{month:string;limitUsd:number;usedUsd:number;availableUsd:number;heldUsd:number;blocked:boolean;status:string};
  workspaceCacheHits:number;workspacePromptTokens:number;workspaceCompletionTokens:number;workspaceMeasured:number;workspaceFailed:number};
const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"});
function duration(ms:number){
  const m=Math.floor(ms/60000);
  return m>=60?Math.floor(m/60)+"h "+m%60+"m":m?m+"m":ms?"<1m":"Just opened";
}
async function read<T,>(path:string,signal:AbortSignal):Promise<T>{
  const r=await fetch("/api/workspace/"+path,{cache:"no-store",signal});
  if(!r.ok)throw Error("Unavailable");
  return r.json();
}
function Budget({data}:{data:Usage}){
  const cap=data.workspaceDailyLimit;
  const m=data.monthly;
  const cost=data.model==="gpt-6-luna"&&data.workspaceMeasured>0?
    (data.workspacePromptTokens*0.10+data.workspaceCompletionTokens*0.50)/1_000_000:null;
  return <section className={s.usage} aria-label="AI usage">
    <div className={s.heading}><h3>AI drafts · {data.day}</h3><small>{data.configured?data.model:"Provider offline"}</small></div>
    {m&&m.status!=="storage"&&m.status!=="unpriced"?<>
      <div className={s.heading}>
        <strong>OpenAI · {m.month} · ${m.usedUsd.toFixed(2)} of ${m.limitUsd} allocated</strong>
        <small>${m.availableUsd.toFixed(2)} left · includes ${m.heldUsd.toFixed(2)} reserved in the allocation</small>
      </div>
      <progress aria-label="Monthly OpenAI allocation" style={{width:"100%",accentColor:"#067458"}} max={m.limitUsd} value={m.usedUsd}/>
      {(m.blocked||m.availableUsd<=m.limitUsd*0.2)&&<p className={s.warn}>{m.blocked?"Monthly limit reached. Saved and local drafts are available.":"20% or less remains this month."}</p>}
      <small>Shared dashboard text usage since tracking started. Riyadh calendar month. External providers and usage outside the dashboard are separate.</small>
    </>:<small>Monthly allocation unavailable. Check storage and model pricing.</small>}
    <div className={s.metrics}>
      <div><b>{data.workspace}{cap!=null?" / "+cap:""}</b>New requests</div>
      <div><b>{data.workspaceCacheHits}</b>Saved drafts reused</div>
      <div><b>{data.workspaceFailed}</b>Failed attempts</div>
      <div><b>{cost===null?"—":cost<0.001?"<$0.001":"$"+cost.toFixed(3)}</b>Estimated token cost</div>
    </div>
    {cap!==null&&cap>=0&&data.workspace>=cap*0.8&&<p className={s.warn}>{data.workspace>=cap?"New AI drafts are paused.":"Near the daily draft limit."} Saved and local drafts remain available.</p>}
    <small>{data.workspaceMeasured} measured responses · {data.workspacePromptTokens.toLocaleString("en-US")} input / {data.workspaceCompletionTokens.toLocaleString("en-US")} output tokens.
    {cost!==null?" Standard Luna rates before discounts.":""} Excludes searches and other tools. Account balance is separate.</small>
  </section>
}

export function TeamView({quality,changed}:{quality:()=>void;changed:()=>void}){
  const [snapshot,setSnapshot]=useState<TeamSnapshot>(),[usage,setUsage]=useState<Usage>();
  const [day,setDay]=useState(""),[revision,refresh]=useState(0);
  const [status,setStatus]=useState("loading"),[aiFailed,failAI]=useState(false);
  const [queues,setQueues]=useState<TeamQueues>(),[scan,setScan]=useState("idle");
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    const c=new AbortController();
    let fetching=false;
    async function load(){
      if(fetching||document.hidden)return;
      fetching=true;
      try{
        const data=await read<TeamSnapshot>("team-presence",c.signal);
        if(c.signal.aborted)return;
        if(!Array.isArray(data.visits)||!data.today)throw Error();
        setSnapshot(data);setStatus("ready");
        const ai=await read<Usage>("ai-check",c.signal).catch(()=>undefined);
        if(!c.signal.aborted){failAI(!ai||typeof ai.workspaceMeasured!=="number");setUsage(ai)}
      }catch{
        if(!c.signal.aborted){setSnapshot(undefined);setUsage(undefined);setStatus("error");setQueues(undefined);controller.current?.abort()}
      }finally{fetching=false}
    }
    void load();
    const timer=setInterval(load,60000);
    document.addEventListener("visibilitychange",load);
    return ()=>{c.abort();clearInterval(timer);document.removeEventListener("visibilitychange",load)};
  },[revision]);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function check(){
    controller.current?.abort();
    const c=controller.current=new AbortController();
    setScan("loading");setQueues(undefined);
    try{
      const result=await checkTeamQueues((owner,after)=>{
        const params=new URLSearchParams({owner,scope:"today",...(after?{after}:{})});
        return read("tasks?"+params,c.signal);
      });
      if(!c.signal.aborted){setQueues(result);setScan("ready")}
    }catch{if(!c.signal.aborted)setScan("error")}
  }
  const dates=Array.from(new Set(snapshot?[snapshot.today,...snapshot.visits.map(v=>v.day)]:[]));
  const selected=dates.includes(day)?day:snapshot?.today;
  const rows=snapshot?.visits.filter(v=>v.day===selected)??[];
  return <section className={s.wrap} aria-label="Team View">
    <div className={s.heading}>
      <h2><UsersRound size={19}/>Team View</h2>
      <div>{snapshot&&<select aria-label="Activity date" value={selected} onChange={e=>setDay(e.target.value)}>
        {dates.map(d=><option key={d} value={d}>{d===snapshot.today?"Today · ":""}{d}</option>)}
      </select>}
      <button onClick={()=>refresh(v=>v+1)}><RefreshCw size={14}/>Refresh activity</button></div>
    </div>
    {status==="loading"?<p role="status">Loading verified visits…</p>:!snapshot?
      <p className={s.warn}>Activity is unavailable. Check the manager session and refresh.</p>:<>
      <div className={s.scroll}>
        <table><caption>Signed-in activity · Riyadh time</caption>
          <thead><tr>{["Person","Access","Last area","First seen","Last seen","Active time","Visits"].map(t=><th key={t}>{t}</th>)}</tr></thead>
          <tbody>{rows.map(v=><tr key={v.role+v.label}>
            <td><strong>{v.label}</strong></td><td><span className={s.tag}>{v.role}</span></td>
            <td data-label="Last area">{v.area}</td><td data-label="First seen">{time.format(v.first)}</td>
            <td data-label="Last seen">{snapshot.now-v.last<60000&&<span className={s.active}>Recent </span>}{time.format(v.last)}</td>
            <td data-label="Active time">{duration(v.activeMs)}</td><td data-label="Visits">{v.visits}</td>
          </tr>)}</tbody>
        </table>
        {!rows.length&&<p>No verified visits recorded for this day.</p>}
      </div>
      <small>Estimated foreground time only. Counting pauses after 90 seconds of inactivity. Recent means seen within a minute. Visits restart after 30 minutes away. Last {snapshot.daysKept} days available.</small>
      <TeamOwnership/>
      <section className={s.attention}>
        <div className={s.heading}>
          <h3><Clock3 size={17}/>Needs attention</h3>
          <div><LeadInventory initial="marita" onChanged={()=>{setQueues(undefined);setScan("idle");changed()}}/>
          <button onClick={quality}>Quality &amp; sync</button>
          <button className={s.primary} disabled={scan==="loading"} onClick={check}>{scan==="loading"?"Checking…":"Check today’s queues"}</button></div>
        </div>
        {scan==="error"&&<p role="alert" className={s.warn}>Both queues could not be verified. Retry the check before redistributing.</p>}
        {queues?<><div className={s.pair}>{queues.cards.map(({owner,open,callable,issues,counters})=>
          <div key={owner} className={s.rep}>
            <div className={s.heading}><h4>{SDR_OWNERS[owner].shortName}</h4>
              <a href={worklistHref({rep:owner,signin:"manager",scope:"today"})}>Open queue <ArrowUpRight size={14}/></a></div>
            <p>{open} open · {callable} distinct callable {callable===1?"number":"numbers"}</p>
            <small>Ownership {counters.conflicts} · Due callbacks {counters.callbacks} · Replies {counters.replies} · Email checks {counters.receipts} · Contact checks {counters.recovery+counters.missing}</small>
            {issues.length?<details><summary>Review {issues.length} {issues.length===1?"flag":"flags"}</summary>
              <div className={s.list}>{issues.map(issue=><a key={issue.id+issue.reason} href={worklistHref({rep:owner,signin:"manager",scope:"today"})+"&task="+encodeURIComponent(issue.id)}>
                <b dir="auto">{issue.name}</b><span>{issue.reason}</span></a>)}</div></details>:<p>No flags in the checked tasks.</p>}
          </div>)}</div><small>Checked at {time.format(queues.checkedAt)} · Open tasks due today. Counts exclude shared companies, shared numbers and blocked calls. Completed calls are tracked separately.</small></>:
          <small>Check both reps for overlapping companies, missing numbers, callbacks and replies. This check never moves tasks.</small>}
      </section>
      <ManagerDailyBrief/>
      {aiFailed?<p className={s.warn}>AI usage is unavailable.</p>:usage&&<Budget data={usage}/>}
    </>}
  </section>
}
