"use client";

import {useEffect,useRef,useState} from "react";
import {ClipboardList,ExternalLink,RefreshCw} from "lucide-react";
import {reviewLabels,reviewOwners,type ReviewOwner,type ReviewReport,type ReviewView,type Verdict} from "@/lib/workspace-review-types";
import {hubspotRecordUrl} from "@/lib/config";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import s from "./InventoryReview.module.css";

const endpoint="/api/workspace/review";
const stamp=(iso:string)=>new Date(iso).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",dateStyle:"medium",timeStyle:"short"});
const pageSize=30;
function Report({report}:{report:ReviewReport}){
  const [owner,setOwner]=useState<ReviewOwner|"all">("all");
  const [unknown,onlyUnknown]=useState(true);
  const [filter,setFilter]=useState("all");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(0);
  const {team,byOwner}=report;
  const focused=owner==="all"?team:byOwner[owner];
  const rows=report.rows.flatMap(row=>{
    if(filter!=="all"&&!(filter==="noConnected"?row.noConnected:filter==="strict"?row.strict:
      filter==="eligible"?row.eligible:row.verdict===filter))return [];
    const tasks=row.tasks.filter(t=>(owner==="all"||t.owner===owner)&&(!unknown||t.kind==="unknown"));
    if(!tasks.length||![row.name,row.companyId,...tasks.map(t=>t.id)].join(" ").toLowerCase().includes(search.toLowerCase().trim()))return [];
    return [{...row,tasks}];
  });
  const taskCount=rows.reduce((n,row)=>n+row.tasks.length,0);
  const options=Object.entries(reviewLabels) as [Verdict,string][];
  return <>
    <div className={s.row}><strong>Last completed review</strong><small>{stamp(report.startedAt)} – {stamp(report.finishedAt)} Riyadh</small></div>
    {report.outdated&&<p role="status">Previous classification shown while task ownership is checked again.</p>}
    {report.changed>0&&<p role="alert">The open queue changed during this review. Counts cover verified rows at scan time. Run another review before planning.</p>}
    <div className={s.stats}>
      {([["Team",team],["Marita",byOwner.marita],["Daniel",byOwner.daniel]] as const).map(([name,c])=>
        <article key={name}>
          <strong>{name} · {c.tasks} open tasks</strong>
          <p>{c.followups} follow-ups · {c.newTasks} new · {c.unclassified} unclassified</p>
          <b>{c.noConnected} of {c.companies} companies with no connected call</b>
          <p>{c.attempted} attempted without a connection · {c.connected} connected · {c.incompleteCalls} unresolved</p>
          <p>{c.strict} untouched · {c.eligible} eligible managed accounts</p>
          <small>{c.notesOnly} notes only · {c.conflicts} ownership conflicts · {c.missingLinks} tasks without a clear company</small>
        </article>)}
    </div>
    <p>Unclassified means the task label did not say first call or follow-up. The evidence filters below show account history. Every original task stays in place.</p>
    <p>Each company counts once in Team. Shared companies appear under both owners. Calls include all linked contacts, including contacts without open tasks.</p>
    <p>Untouched requires no recorded attempts, activity, notes or protected follow-up. Eligible also requires managed tasks with one SDR. All results are read-only.</p>
    {team.maqsamUnknown>0&&<p role="alert">Maqsam evidence was uncertain for {team.maqsamUnknown} companies. HubSpot alone shows {team.hubspotNoConnected} without a confirmed connection. Uncertain calls stay out of the verified total.</p>}
    <div className={s.row}>
      <label>Owner<select value={owner} onChange={e=>{setOwner(e.currentTarget.value as ReviewOwner|"all");setPage(0)}}>
        <option value="all">Both SDRs</option>{reviewOwners.map(k=><option key={k} value={k}>{SDR_OWNERS[k].shortName}</option>)}
      </select></label>
      <label>Evidence<select value={filter} onChange={e=>{setFilter(e.currentTarget.value);setPage(0)}}>
        <option value="all">All results</option>
        <option value="noConnected">No connected call</option><option value="strict">Untouched</option>
        <option value="eligible">Eligible managed accounts</option>
        {options.map(([k,label])=><option key={k} value={k}>{label}</option>)}
      </select></label>
      <label>Search<input value={search} type="search" placeholder="Company or task ID" onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
      <label className={s.check}><input type="checkbox" checked={unknown} onChange={e=>{onlyUnknown(e.target.checked);setPage(0)}}/>Unclassified only</label>
    </div>
    {unknown&&<div className={s.chips} aria-label="Unclassified task evidence">
      {options.map(([k,label])=>focused.unclassifiedByResult[k]>0&&
        <button key={k} type="button" aria-pressed={filter===k} onClick={()=>{setFilter(filter===k?"all":k);setPage(0)}}>{label} · {focused.unclassifiedByResult[k]}</button>)}
    </div>}
    <div className={s.row}>
      <strong>{taskCount} matching tasks · {rows.length} groups</strong>
      {rows.length>pageSize&&<div className={s.row}>
        <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <small>{page+1} / {Math.ceil(rows.length/pageSize)}</small>
        <button type="button" disabled={(page+1)*pageSize>=rows.length} onClick={()=>setPage(page+1)}>Next groups</button>
      </div>}
    </div>
    {rows.length>0&&<div className={s.list}>
      {rows.slice(page*pageSize,(page+1)*pageSize).map(row=>
        <article key={row.companyId||"task-"+row.tasks[0].id}>
          <div className={s.row}>
            {row.companyId?<a href={hubspotRecordUrl("company",row.companyId)} target="_blank" rel="noreferrer">
              <bdi>{row.name}</bdi><ExternalLink size={14}/></a>:<strong>{row.name}</strong>}
            <strong>{reviewLabels[row.verdict]}</strong>
          </div>
          <small>Company calls · {row.companyCalls}　Contact calls · {row.contactCalls}　Maqsam · {row.maqsam}</small>
          {row.reasons.length>0&&<p>{row.reasons.join(" · ")}</p>}
          <small>{row.tasks.map(t=>SDR_OWNERS[t.owner].shortName+" #"+t.id+" ("+(t.kind==="unknown"?"unclassified":t.kind)+")").join(" · ")}</small>
        </article>)}
    </div>}
  </>;
}

export function InventoryReview(){
  const [view,setView]=useState<ReviewView>({latest:null,progress:null});
  const [running,setRunning]=useState(false),[error,setError]=useState("");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  function pause(){
    active.current?.abort();active.current=null;setRunning(false);
  }
  async function run(restart=false){
    if(active.current)return;
    const controller=new AbortController();
    active.current=controller;setRunning(true);setError("");
    const load=async(action?:"start"|"continue"|"restart"):Promise<ReviewView>=>{
      for(let attempt=0;attempt<5;attempt++){
        if(controller.signal.aborted)break;
        // After a lost restart response, read the checkpoint. Never replay
        // the manager's request to restart a scan from the beginning.
        const command=attempt&&action==="restart"?undefined:action;
        const response=await fetch(endpoint,{
          cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(65000)]),
          ...(command?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:command})}:{}),
        }).catch(()=>null);
        if(controller.signal.aborted)break;
        if(response?.ok){
          const data=await response.json() as ReviewView;
          if(controller.signal.aborted||!("progress" in data))throw Error("Interrupted");
          setView(prev=>({progress:data.progress,latest:data.latest??prev.latest}));
          return data;
        }
        if(attempt===4||response&&response.status<500&&![429,409].includes(response.status))break;
        const wait=Math.min(60000,Math.max(2000*2**attempt,Number(response?.headers.get("Retry-After"))*1000||0));
        setError("Temporary delay. Resuming the saved review in "+Math.ceil(wait/1000)+" seconds.");
        await new Promise(resolve=>setTimeout(resolve,wait));
        if(!controller.signal.aborted)setError("");
      }
      throw Error("Review unavailable");
    };
    try{
      let step=await load();
      if(restart)step=await load("restart");
      else if(!step.latest&&!step.progress)step=await load("start");
      while(step.progress&&!step.progress.mismatch&&!controller.signal.aborted)step=await load("continue");
    }catch{
      if(!controller.signal.aborted)setError("Could not finish the current batch. Resume from the last saved checkpoint.");
    }finally{if(active.current===controller){active.current=null;setRunning(false)}}
  }
  const {latest,progress}=view;
  return <details className={s.box} onToggle={e=>{
    if(e.currentTarget!==e.target)return;
    if(e.currentTarget.open)void run();else pause();
  }}>
    <summary><ClipboardList size={17}/>Review open tasks and net-new companies</summary>
    <div className={s.body}>
      <div className={s.row}>
        <p>Marita and Daniel · HubSpot and saved Maqsam history. This check leaves tasks and follow-ups unchanged.</p>
        {running?<button type="button" onClick={pause}>Pause review</button>:progress?.mismatch?
          <button type="button" onClick={()=>void run(true)}>Run again</button>:
          <button type="button" onClick={()=>void run(!progress&&!error&&!!latest)}><RefreshCw size={14}/>
            {progress||error?"Resume review":latest?"Run again":"Start review"}</button>}
      </div>
      {progress&&<div role="status">
        {progress.mismatch?<p role="alert">The queue changed. Run again to check the new task and ownership links.</p>:
          progress.refreshing?<p>Checking task labels against the worklist · {progress.scanned} tasks</p>:
          progress.stage==="companies"?
          <><p>{progress.checked} of {progress.companies} companies checked · {progress.scanned} open tasks · {progress.unclassified} unclassified{progress.verifying?" · "+progress.verifying+" links to confirm in this batch":""}</p>
            {!!progress.verifying&&<p>Verifying {progress.verifying} missing HubSpot associations in this batch…</p>}
            <progress aria-label="Companies checked" max={progress.companies||1} value={progress.checked}/></>:
          <p>Reading {SDR_OWNERS[progress.stage].shortName}’s queue · {progress.scanned} open tasks · {progress.unclassified} unclassified so far</p>}
      </div>}
      {running&&!progress&&<p role="status">Checking saved reviews…</p>}
      {error&&<p role="alert">{error}</p>}
      {latest&&<Report key={latest.finishedAt} report={latest}/>}
    </div>
  </details>;
}
