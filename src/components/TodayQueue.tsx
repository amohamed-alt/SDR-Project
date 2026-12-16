"use client";
import {reflectTrials,reflectStop} from "@/lib/trial-sequence";
import {useState,useEffect,useMemo,useRef} from "react";
import {ArrowRight,Clock3,CheckCircle2,Undo2} from "lucide-react";
import {WorkspaceContact} from "./WorkspaceContact";
import {SendChecks} from "./SendChecks";
import {WorkspaceAssign} from "./WorkspaceAssign";
import {OnlineLeads} from "./OnlineLeads";
import {useTaskStream} from "./useTaskStream";
import {queueCapacity,numberStatus} from "@/lib/queue-capacity";
import {queueLane,orderQueue,priorityReason} from "@/lib/workspace-queue";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import type {SdrKey} from "@/lib/sdr-owners";
import type {ManagerMode} from "@/lib/rep-view";
import ui from "./OutreachHome.module.css";
import s from "./TodayQueue.module.css";

const lanes={all:"Ready",followup:"Follow-up",stock:"Managed new",other:"Other"};
type Lane=keyof typeof lanes|"numbers"|"replies";
const quantity=(n:number,noun:string)=>n+" "+noun+(n===1?"":"s");
const riyadh=(at:number)=>new Date(at).toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"});
const time=(t:WorkspaceTask)=>Number.isFinite(Date.parse(t.due))?riyadh(Date.parse(t.due)):"—";
const label=(t:WorkspaceTask)=>t.company||[t.firstName,t.lastName].join(" ").trim()||t.subject;
type Props={owner:SdrKey; managerMode?:ManagerMode; today:string; ai:boolean; refresh:()=>void;
  openOnlineTask:import("@/lib/demo-reply").OpenOnlineTask;simulationDone:string[];simulateDone:(id:string)=>void;
  onDirty?:(dirty:boolean)=>void;onPending?:(pending:boolean)=>void};

export function TodayQueue({owner,managerMode,today,ai,refresh,openOnlineTask,simulationDone,simulateDone,onDirty,onPending}:Props) {
  const simulate=managerMode==="simulate";
  const stream=useTaskStream(owner,"today",0,true,managerMode);
  const {data,scan}=stream;
  const [clock,setClock]=useState(()=>Date.now()), [lane,setLane]=useState<Lane>("all");
  const [focus,setFocus]=useState(""), [skipped,skip]=useState<string[]>([]);
  const [handled,remember]=useState<Pick<WorkspaceTask,"phone"|"contactId">[]>([]);
  const [scheduled,schedule]=useState<Record<string,string>>({});
  const [notice,setNotice]=useState(""),[dirty,setDirty]=useState(false),[pending,setPending]=useState(false);
  const top=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const ticker=setInterval(()=>setClock(Date.now()),30000);
    return ()=>clearInterval(ticker);
  },[]);
  const {ready,later,simulated}=useMemo(()=>{
    const tasks=data?.tasks||[];
    const visible=simulate?tasks.filter(t=>!simulationDone.includes(t.id)):tasks;
    // Managed stock normally runs immediately. An explicit new time wins
    // until the task is due, then the original lane becomes available again.
    const timed=visible.map(t=>{
      if(!t.managedNew||(!t.manualDue&&scheduled[t.id]!==t.due))return t;
      const waiting=Date.parse(t.due)>clock;
      return {...t,manualDue:waiting,repScheduled:!waiting};
    });
    return {...orderQueue(timed,clock,true),simulated:tasks.length-visible.length};
  },[data,clock,simulate,simulationDone,scheduled]);
  const done=stream.completed+simulated;
  const remaining=Math.max(0,(data?.total??0)-simulated);
  const total=remaining+done+stream.moved;
  const deferred=new Set(skipped);
  const cap=queueCapacity(ready,later,deferred,clock,handled);
  const shortcut=lane==="numbers"||lane==="replies";
  const matches=(t:WorkspaceTask)=>lane==="numbers"?cap.queue.has(t.id):lane==="replies"?cap.replies.has(t.id):lane==="all"||queueLane(t)===lane;
  const available=ready.filter(t=>!deferred.has(t.id));
  const queue=available.filter(matches);
  const parked=ready.filter(t=>matches(t)&&deferred.has(t.id));
  // A newly due task, reply hold or submitted outcome must never replace
  // the current card while a rep is still writing or logging.
  const active=shortcut?available.find(t=>t.id===focus):undefined;
  const current=active??queue.find(t=>t.id===focus)??queue[0];
  const firstSkipped=ready.find(t=>deferred.has(t.id));
  const dueCallback=cap.callbacks&&scan==="ready"?available.find(t=>cap.queue.has(t.id)&&priorityReason(t)==="Scheduled callback"):undefined;
  // Incoming pages and scheduled tasks should never replace an active draft.
  if(current&&current.id!==focus)setFocus(current.id);
  const resetFocus=(to:string)=>{
    setFocus(to);setDirty(false);onDirty?.(false);setNotice("");
    list.current?.scrollTo(0,0);
    if(top.current&&top.current.getBoundingClientRect().top<0)top.current.scrollIntoView({block:"start"});
  };
  const move=(to:string)=>{
    if(pending || (dirty&&!window.confirm("Leave this draft? Unsaved edits will be lost.")))return false;
    resetFocus(to);
    return true;
  };
  const finish=(due?:string)=>{
    if(!current)return;
    if(current.type==="CALL"&&current.phone)remember(list=>[...list,{contactId:current.contactId,phone:current.phone}]);
    resetFocus("");setPending(false);onPending?.(false);
    if(simulate&&!due)simulateDone(current.id);
    else if(due){
      stream.finish(current.id,due);
      if(current.managedNew)schedule(prev=>({...prev,[current.id]:due}));
    }else stream.finish(current.id);
    const action=due?"reschedule":"completion";
    setNotice((simulate?"Simulated ":"HubSpot confirmed ")+action+" · "+label(current));
  };
  function choose(next:Lane){
    if(next!==lane&&move(""))setLane(next);
  }
  return <div className={s.layout} ref={top}>
    <section className={s.controls} aria-label="Queue controls">
      <div className={ui.row}>
        <h2>Today’s queue</h2>
        {data&&<SendChecks onReceipt={stream.recordMail} owner={owner} mode={managerMode} tasks={data.tasks} later={later} incomplete={scan!=="ready"} busy={pending}
          openTask={id=>{
           if(current?.id===id)return true;
           if(!ready.some(t=>t.id===id)||!move(id))return false;
           setLane("all");skip(old=>old.filter(item=>item!==id));return true;
          }}/>}
        {current&&<button type="button" className={ui.primary} disabled={pending} onClick={()=>{
          if(move(""))skip(p=>[...p,current.id]);
        }}>Next task <ArrowRight size={16}/></button>}
      </div>
      {data&&<div className={s.progress}>
        <div className={ui.row}>
          <strong>{remaining} left</strong>
          <small>{done} {simulate?"simulated":"done this session"}{stream.moved?" · "+stream.moved+" moved":""} · {skipped.length} skipped</small>
        </div>
        <progress aria-label={simulate?"Simulated this session":"Completed this session"} max={total||1} value={done}/>
      </div>}
      {data&&<div className={s.lanes} role="group" aria-label="Queue type">
        {(Object.keys(lanes) as (keyof typeof lanes)[]).map(key=>
          <button key={key} type="button" aria-pressed={key===lane} disabled={pending} onClick={()=>choose(key)}>
            {lanes[key]} · {key==="all"?available.length:available.filter(t=>queueLane(t)===key).length}
          </button>)}
      </div>}
      {data&&<section aria-label="Call coverage" className={s.coverage}>
        <div className={s.lanes}>
          <button type="button" aria-pressed={lane==="numbers"} disabled={pending||scan!=="ready"||!cap.now} onClick={()=>choose("numbers")}>
            Distinct calls · {scan==="ready"?cap.now:"–"}</button>
          <button type="button" aria-pressed={lane==="replies"} disabled={pending||scan!=="ready"||!cap.replies.size} onClick={()=>choose("replies")}>
            Review replies · {scan==="ready"?cap.replies.size:"–"}</button>
        </div>
        <details>
          <summary>{scan==="ready"?quantity(cap.numbers,"distinct number")+" on open calls · "+cap.now+" now · "+cap.timed+" later · "+cap.held+" held":"Partial list · wait for all tasks"}</summary>
          <small>Left counts open tasks. The morning target counts different numbers on open calls across all lanes. It falls as tasks close. Logged calls are counted separately.</small>
          <small>Held numbers need review or were handled or skipped here. Later numbers have a time today.{cap.nextTimed!==undefined?" Next at "+riyadh(cap.nextTimed)+" Riyadh time.":""}</small>
          <small>{cap.callbacks} callbacks in the shortcut · {cap.later} tasks for later · {quantity(cap.missing,"missing number")} · {quantity(cap.duplicates,"duplicate number")}</small>
          <small>{cap.paused} paused · {cap.review} to review · {cap.reserved} reserved for review · {cap.repeats} same buyer · {cap.handled} handled here · {cap.skipped} parked · {cap.other} other tasks</small>
          <small>Distinct calls takes one task per person and number. Check the name on a shared line. Future follow-ups, holds and skipped contacts stay out of this shortcut. Review replies shows one card per person and company. Your original tasks stay open.</small>
        </details>
      </section>}
      {dueCallback&&current?.id!==dueCallback.id&&<button type="button" className={ui.secondary} disabled={pending}
        onClick={()=>{if(move(dueCallback.id))setLane("numbers")}}><Clock3 size={15}/>Due callback · {time(dueCallback)} Riyadh</button>}
      <div className={s.request}>
        <OnlineLeads owner={owner} openTask={openOnlineTask} disabled={pending}/>
        <WorkspaceAssign owner={owner} manager={false} managerMode={managerMode} today={today} onChanged={()=>setNotice(simulate?"Simulated request · No request sent.":"Request updated. Your current tasks are unchanged.")} lang="en"/>
      </div>
      {notice?<small role="status">{notice}</small>:current&&<small>{simulate?"Practice only. HubSpot stays unchanged.":"Next skips this task and leaves it open in HubSpot."}</small>}
      {skipped.length>0&&<button className={ui.secondary} disabled={pending} onClick={()=>{if(move(firstSkipped?.id||"")){setLane("all");skip([])}}}><Undo2 size={15}/>Return to skipped · {skipped.length}</button>}
      {scan==="loading"&&<small role="status">Checking today’s tasks…{data?" "+data.tasks.length+" of "+data.total+" loaded":""}</small>}
      {scan==="error"&&<div role="alert" className={ui.warning}>
        Some tasks could not be loaded. Refresh to verify your queue.
        <button className={ui.secondary} disabled={pending} onClick={()=>{if(move(""))refresh()}}>Reload queue</button>
      </div>}
    </section>
    <div className={ui.side+" "+s.focus}>
      {current?<WorkspaceContact onReceipt={stream.recordMail} key={current.id} task={current} siblings={data?.tasks} ai={ai} canWork={current.owner===owner} managerMode={managerMode}
        onStop={(key,channels)=>stream.update(data=>({...data,tasks:reflectStop(data.tasks,current.contactId,key,channels)}))}
        onProgress={trials=>stream.update(d=>({...d,tasks:reflectTrials(d.tasks,current,trials)}))}
        onDirty={value=>{setDirty(value);onDirty?.(value)}} onPending={value=>{setPending(value);onPending?.(value)}}
        onComplete={()=>finish()} onReschedule={finish}/>:scan==="ready"&&<section className={ui.card}>
        <CheckCircle2 size={24}/><h2>{parked.length?"Review skipped tasks":lane!=="all"?"No more tasks in this view":later.length?"You’re caught up for now":"Queue clear"}</h2>
        {parked.length>0?<button className={ui.secondary} onClick={()=>skip(prev=>prev.filter(id=>!parked.some(t=>t.id===id)))}>Resume {parked.length} skipped</button>:
          lane!=="all"?<button className={ui.secondary} onClick={()=>setLane("all")}>Show all ready tasks</button>:
          <p>{later.length?"Your next scheduled task appears at "+time(later[0])+" Riyadh time.":"Refresh for new assignments or request more work."}</p>}
      </section>}
    </div>
    {data&&<aside className={s.rail}>
      <section className={s.upNext}>
        <div className={ui.row}><h2>{lane==="numbers"?"Distinct calls":lane==="replies"?"Replies to review":"Up next"}</h2><small>Riyadh time</small></div>
        <div className={s.cards} ref={list}>
          {(current?[current,...queue.filter(t=>t.id!==current.id)]:queue).map(t=><button type="button" key={t.id} className={s.item} disabled={pending} aria-current={current?.id===t.id?"step":undefined}
            onClick={()=>{if(current?.id!==t.id)move(t.id)}}>
            <strong dir="auto">{label(t)}</strong><small>{priorityReason(t)}{numberStatus(cap,t.id)?" · "+numberStatus(cap,t.id):""} · {time(t)} · {lanes[queueLane(t)]} · {t.country||"No market"}</small>
          </button>)}
          {!queue.length&&scan==="ready"&&<small>No tasks ready in this view.</small>}
        </div>
      </section>
      {later.length>0&&<section className={s.later}>
        <div className={ui.row}><h2>Scheduled · {later.length}</h2><Clock3 size={17}/></div>
        <div className={s.cards} tabIndex={0} aria-label="Scheduled in Riyadh time" role="region">
          {later.map(t=><div className={s.slot} key={t.id}><b>{time(t)}</b><span dir="auto">{label(t)}</span><small>{t.manualDue||scheduled[t.id]===t.due?"Rescheduled":lanes[queueLane(t)]}</small></div>)}
        </div>
      </section>}
    </aside>}
  </div>;
}
