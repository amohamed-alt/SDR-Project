"use client";
import {slotTime} from "@/lib/market-time";
import {useEffect,useRef,useState} from "react";
import {CalendarClock,X} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {hasWorkContact} from "@/lib/work-contact";
import {projectedLoad} from "@/lib/workspace-queue";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import ui from "./WorkspaceTools.module.css";
import s from "./WorkActions.module.css";
import schedule from "./TaskReschedule.module.css";

const dateInRiyadh=(d:Date)=>d.toLocaleDateString("sv-SE",{timeZone:"Asia/Riyadh"});
const timeInRiyadh=(d:Date)=>d.toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"});
type Week={days:{date:string;open:number;calls:number}[];suggested:string|null};
const label=(day:string)=>new Date(day+"T12:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short"});
function validWeek(value:Week){
  const today=dateInRiyadh(new Date());
  return Array.isArray(value?.days)&&value.days.length===7&&value.days.every((d,i)=>
    d?.date===new Date(Date.parse(today+"T00:00:00Z")+(i+1)*86_400_000).toISOString().slice(0,10)&&
    Number.isSafeInteger(d.open)&&Number.isSafeInteger(d.calls)&&d.open>=d.calls&&d.calls>=0)&&
    (value.suggested===null||value.days.some(d=>d.date===value.suggested));
}
export function TaskReschedule({task,mode,disabled,lock,onSaved,onComplete}:{
  task:WorkspaceTask;mode?:ManagerMode;disabled:boolean;lock:(v:boolean)=>void;onSaved:(due:string)=>void;onComplete?:()=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null),posting=useRef(false);
  const [day,setDay]=useState(""),[time,setTime]=useState(""),[error,setError]=useState("");
  const [week,setWeek]=useState<Week|null>(),[next,setNext]=useState(false),[uncertain,hold]=useState("");
  const pending=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const simulate=mode==="simulate";
  const linked=hasWorkContact(task);
  const canPlan=!!(linked&&!simulate&&onComplete&&task.type==="CALL"&&task.phone?.trim()&&
    task.doNotContact===false&&!task.trials?.exhausted&&!task.trials?.wrong&&!task.trials?.replied);
  const load=projectedLoad(week?.days.find(d=>d.date===day),task);
  const lighter=load?.heavy&&week?.days.find(d=>d.date===week.suggested&&d.date!==day&&d.open+1<load.open);
  const frozen=disabled||!!uncertain;
  async function weekLoad(){
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setWeek(undefined);
    try{
      const response=await fetch("/api/workspace/context?week=1",{headers:repHeaders(task.owner,mode),cache:"no-store",
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30_000)])});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!validWeek(data))throw Error();
      if(!controller.signal.aborted)setWeek(data);
    }catch{if(!controller.signal.aborted)setWeek(null)}
  }
  const market=slotTime(task.country,day,time,"Asia/Riyadh");
  const jump=(days:number)=>setDay(dateInRiyadh(new Date(Date.now()+days*86400000)));
  const open=()=>{
    jump(1);setTime(task.due&&Number.isFinite(Date.parse(task.due))?timeInRiyadh(new Date(task.due)):"10:00");
    setError("");setNext(false);dialog.current?.showModal();
    if(linked)void weekLoad();
  };
  async function save(){
    if(frozen||posting.current||next&&!canPlan)return;
    const at=Date.parse(day+"T"+time+":00+03:00");
    if(!Number.isFinite(at)||at<=Date.now()){setError("Choose a future time in Riyadh.");return}
    const due=new Date(at).toISOString();
    if(simulate){dialog.current?.close();onSaved(due);return}
    posting.current=true;lock(true);setError("");
    try{
      const action=next?{action:"nextCall",contactId:task.contactId,companyId:task.companyId}:{action:"reschedule"};
      const res=await fetch("/api/workspace/tasks",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
        body:JSON.stringify({...action,taskId:task.id,expectedDue:task.due,due,confirm:true}),signal:AbortSignal.timeout(next?65000:45000)});
      const result=await res.json();
      if(next){
        if(!res.ok){
          const reason=typeof result?.error==="string"?result.error.slice(0,260):"";
          if(res.status>=500){
            hold(reason.startsWith("The next call exists.")?reason:"The next call or completion is unconfirmed. Refresh and check both tasks before continuing.");
          }else setError(reason||"Review the open tasks and contact in HubSpot before continuing.");
          return;
        }
        if(result.completed!==true||result.taskId!==task.id||result.due!==due||result.nextId===task.id||
          typeof result.nextId!=="string"||!/^[1-9]\d{0,19}$/.test(result.nextId))throw Error();
        dialog.current?.close();onComplete?.();return;
      }
      if(!res.ok||!result.rescheduled||result.taskId!==task.id||Date.parse(result.due)!==at)throw Error();
      dialog.current?.close();onSaved(due);
    }catch{
      if(next)hold("The next call or completion is unconfirmed. Refresh and check both tasks before continuing.");
      else setError("HubSpot did not confirm the new time. Refresh the task before trying again.");
    }
    finally{posting.current=false;lock(false)}
  }
  return <>
    <button type="button" className={ui.secondary} disabled={disabled} onClick={open}><CalendarClock size={16}/>Reschedule</button>
    <dialog ref={dialog} className={ui.dialog+" "+schedule.modal} aria-label="Reschedule task"
      onClose={()=>pending.current?.abort()} onCancel={e=>{if(posting.current)e.preventDefault()}}>
      <form className={ui.card} onSubmit={e=>{e.preventDefault();void save()}}>
        <div className={ui.row}><h2>Reschedule task</h2><button type="button" aria-label="Close reschedule" disabled={disabled} onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
        <strong dir="auto">{task.subject}</strong>
        <p>{task.due?"Current due time · "+dateInRiyadh(new Date(task.due))+" at "+timeInRiyadh(new Date(task.due))+" Riyadh":"No due date set"}</p>
        {canPlan&&<div role="group" aria-label="Task action" className={schedule.choice}>
          <button type="button" aria-pressed={!next} disabled={frozen} onClick={()=>{setNext(false);setError("")}}>Move this task</button>
          <button type="button" aria-pressed={next} disabled={frozen} onClick={()=>{setNext(true);setError("")}}>Done today + schedule next call</button>
        </div>}
        {linked&&<section aria-label="Next 7 days" className={schedule.load}>
          <div className={ui.row}><strong>Next 7 days</strong>
            <small>{week?.suggested?"Suggested · "+label(week.suggested):week?"Choose a day":"Riyadh"}</small></div>
          {week===undefined?<small role="status">Checking HubSpot workload…</small>:!week?
            <small role="status">Workload unavailable. Pick a date manually.</small>:
            <div className={schedule.week}>{week.days.map(d=>
              <button type="button" key={d.date} aria-pressed={d.date===day} data-suggested={d.date===week.suggested} disabled={frozen}
                onClick={()=>setDay(d.date)}>
                <span>{label(d.date)}</span>
                <b>{d.open} open</b><span>{d.calls} calls</span>
                {d.date===week.suggested&&<span>Suggested</span>}
              </button>)}
            </div>}
        </section>}
        <div className={ui.inline}>{["Today","Tomorrow","In a week"].map((label,i)=>
          <button type="button" key={label} disabled={frozen} className={ui.secondary} onClick={()=>jump([0,1,7][i])}>{label}</button>)}</div>
        {load&&<div role="status" className={load.heavy?schedule.heavy:schedule.estimate}>
          <span><strong>{load.heavy?"Busy day · ":""}{load.open} open tasks</strong> · {load.calls} calls after this change</span>
          {load.heavy&&<small>Keep any time you promised. These counts include repeat numbers.</small>}
          {lighter&&<button type="button" className={ui.secondary} disabled={frozen} onClick={()=>setDay(lighter.date)}>
            Choose {label(lighter.date)} · {lighter.open} open now
          </button>}
        </div>}
        <div className={s.dates}>
         <label>Due date<input type="date" required disabled={frozen} min={dateInRiyadh(new Date())} value={day} onChange={e=>setDay(e.target.value)}/></label>
         <label>Time in Riyadh<input type="time" required disabled={frozen} value={time} onChange={e=>setTime(e.target.value)}/></label>
         {market&&<small>Market time · {market}</small>}
        </div>
        <small>{simulate?"Practice only. HubSpot will stay unchanged.":next?
          "HubSpot will create a separate follow-up for the same contact and owner. The current task closes only after the new call is verified. No call will be placed.":
          "Only this "+(task.kind==="followup"?"follow-up":"task")+" will move. It stays open with the same owner."}</small>
        {!simulate&&next&&task.mailReceipt&&task.mailReceipt!=="logged"&&<p role="status" className={ui.warning}>
         Check the original email before closing this task. The next call won’t carry over its Gmail receipt.
        </p>}
        {(uncertain||error)&&<p role="alert">{uncertain||error}</p>}
        <button type="submit" className={ui.primary} disabled={frozen||next&&!canPlan}>
          {simulate?"Simulate reschedule":disabled?"Checking HubSpot…":next?"Confirm done + next call":"Confirm reschedule in HubSpot"}</button>
      </form>
    </dialog>
  </>;
}
