"use client";
import {useRef,useState} from "react";
import {CalendarClock,X} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import ui from "./OutreachHome.module.css";
import s from "./WorkActions.module.css";

const dateInRiyadh=(d:Date)=>d.toLocaleDateString("sv-SE",{timeZone:"Asia/Riyadh"});
const timeInRiyadh=(d:Date)=>d.toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"});
export function TaskReschedule({task,mode,disabled,lock,onSaved}:{
  task:WorkspaceTask;mode?:ManagerMode;disabled:boolean;lock:(v:boolean)=>void;onSaved:(due:string)=>void;
}){
  const dialog=useRef<HTMLDialogElement>(null),posting=useRef(false);
  const [day,setDay]=useState(""),[time,setTime]=useState(""),[error,setError]=useState("");
  const simulate=mode==="simulate";
  const jump=(days:number)=>setDay(dateInRiyadh(new Date(Date.now()+days*86400000)));
  const open=()=>{
    jump(1);setTime(task.due&&Number.isFinite(Date.parse(task.due))?timeInRiyadh(new Date(task.due)):"10:00");
    setError("");dialog.current?.showModal();
  };
  async function save(){
    if(disabled||posting.current)return;
    const at=Date.parse(day+"T"+time+":00+03:00");
    if(!Number.isFinite(at)||at<=Date.now()){setError("Choose a future time in Riyadh.");return}
    const due=new Date(at).toISOString();
    if(simulate){dialog.current?.close();onSaved(due);return}
    posting.current=true;lock(true);setError("");
    try{
      const res=await fetch("/api/workspace/tasks",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
        body:JSON.stringify({action:"reschedule",taskId:task.id,expectedDue:task.due,due,confirm:true}),signal:AbortSignal.timeout(45000)});
      const result=await res.json();
      if(!res.ok||!result.rescheduled||result.taskId!==task.id||Date.parse(result.due)!==at)throw Error();
      dialog.current?.close();onSaved(due);
    }catch{setError("HubSpot did not confirm the new time. Refresh the task before trying again.")}
    finally{posting.current=false;lock(false)}
  }
  return <>
    <button type="button" className={ui.secondary} disabled={disabled} onClick={open}><CalendarClock size={16}/>Reschedule</button>
    <dialog ref={dialog} className={ui.dialog} aria-label="Reschedule task" onCancel={e=>{if(posting.current)e.preventDefault()}}>
      <form className={ui.card} onSubmit={e=>{e.preventDefault();void save()}}>
        <div className={ui.row}><h2>Reschedule task</h2><button type="button" aria-label="Close reschedule" disabled={disabled} onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
        <strong dir="auto">{task.subject}</strong>
        <p>{task.due?"Current due time · "+dateInRiyadh(new Date(task.due))+" at "+timeInRiyadh(new Date(task.due))+" Riyadh":"No due date set"}</p>
        <div className={ui.inline}>{["Today","Tomorrow","In a week"].map((label,i)=>
          <button type="button" key={label} disabled={disabled} className={ui.secondary} onClick={()=>jump([0,1,7][i])}>{label}</button>)}</div>
        <div className={s.dates}>
         <label>Due date<input type="date" required disabled={disabled} min={dateInRiyadh(new Date())} value={day} onChange={e=>setDay(e.target.value)}/></label>
         <label>Time in Riyadh<input type="time" required disabled={disabled} value={time} onChange={e=>setTime(e.target.value)}/></label>
        </div>
        <small>{simulate?"Practice only. HubSpot will stay unchanged.":"Only this "+(task.kind==="followup"?"follow-up":"task")+" will move. It stays open with the same owner."}</small>
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className={ui.primary} disabled={disabled}>{simulate?"Simulate reschedule":disabled?"Checking HubSpot…":"Confirm reschedule in HubSpot"}</button>
      </form>
    </dialog>
  </>;
}
