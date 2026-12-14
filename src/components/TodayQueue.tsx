"use client";
import {useState,useEffect,useRef} from "react";
import {ArrowRight,Clock3,CheckCircle2,ShieldCheck,Undo2} from "lucide-react";
import {WorkspaceContact} from "./WorkspaceContact";
import {WorkspaceAssign} from "./WorkspaceAssign";
import {queueLane,orderQueue} from "@/lib/workspace-queue";
import type {WorkspaceTask, WorkspaceTasksResponse} from "@/lib/workspace-task-types";
import type {SdrKey} from "@/lib/sdr-owners";
import type {ManagerMode} from "@/lib/rep-view";
import ui from "./OutreachHome.module.css";
import s from "./TodayQueue.module.css";

const lanes={all:"Ready",followup:"Follow-up",stock:"Managed new",other:"Other"};
type Lane=keyof typeof lanes;
const time=(t:WorkspaceTask)=>t.due?new Date(t.due).toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"}):"—";
const label=(t:WorkspaceTask)=>t.company||[t.firstName,t.lastName].join(" ").trim()||t.subject;
type Props={owner:SdrKey; managerMode?:ManagerMode; today:string; ai:boolean; refresh:()=>void;
  simulationDone:string[];simulateDone:(id:string)=>void;onDirty?:(dirty:boolean)=>void;onPending?:(pending:boolean)=>void};

export function TodayQueue({owner,managerMode,today,ai,refresh,simulationDone,simulateDone,onDirty,onPending}:Props) {
  const simulate=managerMode==="simulate";
  const [pages,setPages]=useState<WorkspaceTask[]>([]),[scan,setScan]=useState<"loading"|"error"|"limited"|"ready">("loading");
  const [clock,setClock]=useState(0), [lane,setLane]=useState<Lane>("all");
  const [focus,setFocus]=useState(""), [skipped,skip]=useState<string[]>([]),[completed,complete]=useState<string[]>([]);
  const [notice,setNotice]=useState(""),[dirty,setDirty]=useState(false),[pending,setPending]=useState(false);
  const top=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const tick=()=>setClock(Date.now());
    const ticker=setInterval(tick,30000);
    async function load(){
      let after="";
      const cursors=new Set<string>();
      for(let i=0;i<10;i++){
        const resp=await fetch("/api/workspace/tasks?owner="+owner+"&scope=today"+(after?"&after="+encodeURIComponent(after):""),
          {cache:"no-store",signal:controller.signal});
        if(!resp.ok)throw Error();
        const data=await resp.json() as WorkspaceTasksResponse;
        if(data.owner!==owner||data.tasks.some(t=>t.owner!==owner))throw Error();
        if(controller.signal.aborted)return;
        tick();
        setPages(prev=>prev.concat(data.tasks));
        if(!data.after){setScan("ready");return}
        if(cursors.has(data.after))throw Error();
        after=data.after;
        cursors.add(after);
      }
      setScan("limited");
    }
    load().catch(()=>{if(!controller.signal.aborted)setScan("error")});
    return ()=>{controller.abort();clearInterval(ticker)};
  },[owner]);
  const {ready,later}=orderQueue(pages,clock);
  const done=simulate?simulationDone.filter(id=>ready.some(t=>t.id===id)):completed;
  const open=ready.filter(t=>!done.includes(t.id));
  const matches=(t:WorkspaceTask)=>lane==="all"||queueLane(t)===lane;
  const queue=open.filter(t=>matches(t)&&!skipped.includes(t.id));
  const parked=open.filter(t=>matches(t)&&skipped.includes(t.id));
  const current=queue.find(t=>t.id===focus)??queue[0];
  // Incoming pages and scheduled tasks should never replace an active draft.
  const activeId=current?.id;
  if(activeId&&activeId!==focus)setFocus(activeId);
  const move=(to:string,confirm=true)=>{
    if(pending || (confirm&&dirty&&!window.confirm("Leave this draft? Unsaved edits will be lost.")))return false;
    setFocus(to);setDirty(false);onDirty?.(false);setNotice("");
    if(top.current&&top.current.getBoundingClientRect().top<0)top.current.scrollIntoView({block:"start"});
    return true;
  };
  const follow=ready.filter(t=>queueLane(t)==="followup"&&!done.includes(t.id)).length;
  return <div className={s.layout} ref={top}>
    <div className={s.request}><WorkspaceAssign owner={owner} manager={false} managerMode={managerMode} today={today} onChanged={()=>setNotice(simulate?"Simulated request · No request sent.":"Request updated. Your current tasks are unchanged.")} lang="en"/></div>
    <div className={s.focus}>
      <section className={s.controls} aria-label="Queue controls">
        <div className={ui.row}>
          <div><h2>Today’s queue</h2><small>{done.length} {simulate?"simulated":"done this session"} · {skipped.length} skipped · {later.length} scheduled</small></div>
          {current&&<button type="button" className={ui.primary} disabled={pending} onClick={()=>{
            if(move(""))skip(p=>[...p,current.id]);
          }}>Next task <ArrowRight size={16}/></button>}
        </div>
        <progress aria-label="Completed this session" max={ready.length+later.length||1} value={done.length}/>
        <div className={s.lanes} role="group" aria-label="Queue type">
          {(Object.keys(lanes) as Lane[]).map(key=>
            <button key={key} aria-pressed={key===lane} disabled={pending} onClick={()=>{if(key!==lane&&move(""))setLane(key)}}>
              {lanes[key]} · {open.filter(t=>(key==="all"||queueLane(t)===key)&&!skipped.includes(t.id)).length}
            </button>)}
        </div>
        <small>{simulate?"Skip a task or simulate completion to advance. Reset to start over.":"Next skips without changing HubSpot. Confirm completion to advance and close a task."}</small>
        {follow>0&&lane!=="followup"&&<small>{follow} follow-up{follow===1?"":"s"} due · review before new calls.</small>}
        {notice&&<p role="status">{notice}</p>}
        {scan==="loading"&&<small role="status">Checking today’s tasks…</small>}
        {(scan==="limited"||scan==="error")&&<div role="alert" className={ui.warning}>
          {scan==="limited"?"Showing the first 500 tasks. Refresh after completing a batch.":"Some tasks could not be loaded. Refresh to verify your queue."}
          <button className={ui.secondary} onClick={refresh}>Reload queue</button>
        </div>}
      </section>
      {current?<WorkspaceContact key={current.id} task={current} ai={ai} canWork={current.owner===owner} managerMode={managerMode}
        onProgress={trials=>setPages(prev=>prev.map(row=>row.id===current.id?{...row,trials}:row))}
        onDirty={value=>{setDirty(value);onDirty?.(value)}} onPending={value=>{setPending(value);onPending?.(value)}} onComplete={()=>{
        setFocus("");setPending(false);setDirty(false);onDirty?.(false);onPending?.(false);
        if(simulate)simulateDone(current.id);
        else complete(list=>[...list,current.id]);
        setNotice((simulate?"Simulated completion · ":"HubSpot confirmed completion · ")+label(current));
        top.current?.scrollIntoView({block:"start"});
      }}/>:scan==="ready"&&<section className={ui.card}>
        <CheckCircle2 size={24}/><h2>{parked.length?"Review skipped tasks":lane!=="all"?"No more tasks in this view":later.length?"You’re caught up for now":"Queue clear"}</h2>
        {parked.length>0?<button className={ui.secondary} onClick={()=>skip(prev=>prev.filter(id=>!parked.some(t=>t.id===id)))}>Resume {parked.length} skipped</button>:
          lane!=="all"?<button className={ui.secondary} onClick={()=>setLane("all")}>Show all ready tasks</button>:
          <p>{later.length?"Your next scheduled task appears at "+time(later[0])+" Riyadh time.":"Refresh for new assignments or request more work."}</p>}
      </section>}
    </div>
    <aside className={s.rail}>
      <section className={ui.card}>
        <div className={ui.row}><h2>Up next</h2><small>Riyadh time</small></div>
        <div className={s.cards}>
          {(current?[current,...queue.filter(t=>t.id!==current.id)]:queue).slice(0,6).map(t=><button key={t.id} className={s.item} disabled={pending} aria-current={current?.id===t.id?"step":undefined}
            onClick={()=>{if(current?.id!==t.id)move(t.id)}}>
            <strong dir="auto">{label(t)}</strong><small>{time(t)} · {lanes[queueLane(t)]} · {t.country||"No market"}</small>
          </button>)}
          {!queue.length&&<small>No tasks ready in this view.</small>}
        </div>
        {skipped.length>0&&<button className={ui.secondary} disabled={pending} onClick={()=>{if(move(skipped[0])){setLane("all");skip([])}}}><Undo2 size={15}/>Return to skipped · {skipped.length}</button>}
      </section>
      <section className={ui.card}>
        <div className={ui.row}><h2>Scheduled · {later.length}</h2><Clock3 size={17}/></div>
        <small><ShieldCheck size={14}/> Rep deadlines stay fixed. These tasks enter the queue when due.</small>
        <div className={s.cards}>{later.map(t=><div className={s.slot} key={t.id}><b>{time(t)}</b><span dir="auto">{label(t)}</span><small>{lanes[queueLane(t)]}</small></div>)}</div>
      </section>
    </aside>
  </div>;
}
