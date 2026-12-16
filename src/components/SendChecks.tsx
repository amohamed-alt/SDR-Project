"use client";
import {useEffect,useId,useMemo,useRef,useState} from "react";
import {MessageSquareWarning} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import type {ManagerMode} from "@/lib/rep-view";
import {reviewEvent,reviewList} from "@/lib/channel-review";
import ui from "./OutreachHome.module.css";
import s from "./SendChecks.module.css";

type Props={
 owner:WorkspaceTask["owner"];tasks:readonly WorkspaceTask[];mode?:ManagerMode;
 incomplete:boolean;busy:boolean;later?:readonly WorkspaceTask[];
 openTask:(id:string)=>boolean;
};

export function SendChecks(props:Props){
 if(props.mode==="simulate")return null;
 return <ActiveChecks key={[props.mode||"rep",props.owner].join(".")} {...props}/>;
}
function ActiveChecks({owner,tasks,mode,incomplete,busy,later,openTask}:Props){
 const id=useId(),dialog=useRef<HTMLDialogElement>(null);
 const [open,setOpen]=useState(false),[time,update]=useState(()=>({now:Date.now()}));
 useEffect(()=>{
  const refresh=()=>update({now:Date.now()});
  window.addEventListener(reviewEvent,refresh);
  window.addEventListener("focus",refresh);
  const clock=open?window.setInterval(refresh,10000):undefined;
  return ()=>{
   window.removeEventListener(reviewEvent,refresh);
   window.removeEventListener("focus",refresh);
   window.clearInterval(clock);
  };
 },[open]);
 const result=useMemo(()=>reviewList(tasks,owner,mode,time.now),[tasks,owner,mode,time]);
 const items=result.items;
 if(!items.length&&!open)return result.available?null:<small role="status">Tab reminders unavailable. Check WhatsApp and LinkedIn directly.</small>;
 function jump(taskId:string){
  if(busy||!openTask(taskId))return;
  dialog.current?.close();
  window.requestAnimationFrame(()=>{
   const target=document.querySelector<HTMLElement>("[data-message-review]");
   if(target?.dataset.messageReview===taskId){
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"center"});
   }
  });
 }
 return <>
  <button type="button" className={s.badge} disabled={busy} aria-haspopup="dialog"
   onClick={()=>{update({now:Date.now()});setOpen(true);dialog.current?.showModal()}}>
    <MessageSquareWarning size={15} aria-hidden="true"/>Check sends · {items.length}
  </button>
  <dialog ref={dialog} aria-labelledby={id} className={s.popup} onClose={()=>setOpen(false)}>
   <header className={ui.row}><h2 id={id}>Check sends</h2><button type="button" className={ui.secondary} onClick={()=>dialog.current?.close()}>Close</button></header>
   <p>This tab · loaded tasks, even when filtered out. Opening an app doesn’t confirm a send. Check the conversation before logging.</p>
   {incomplete&&<p role="status" className={ui.warning}>Partial list. Some tasks haven’t loaded.</p>}
   {!result.available&&<p role="status" className={ui.warning}>Can’t read all reminders. Check both apps directly.</p>}
   {items.length>0?<ul>
    {items.map(({id:taskId,channel,expiresAt})=>{
     const task=tasks.find(t=>t.id===taskId&&t.owner===owner);
     if(!task)return null;
     const person=[task.firstName,task.lastName].filter(Boolean).join(" ")||task.company||"task";
     const waits=later?.some(t=>t.id===taskId);
     const minutes=Math.ceil((expiresAt-time.now)/60000);
     return <li key={taskId+"."+channel}>
      <div className={s.top}><strong>{channel==="whatsapp"?"WhatsApp":"LinkedIn"}</strong>
       <small>{minutes>0?minutes+" min left to check the draft":"Draft unavailable or expired"}</small></div>
      <div className={s.line}>
       <div><strong dir="auto">{person}</strong>{task.company&&person!==task.company&&<small dir="auto">{task.company}</small>}</div>
       <button type="button" className={ui.secondary} disabled={busy||waits} aria-label={"Review "+person+" · "+(channel==="whatsapp"?"WhatsApp":"LinkedIn")}
         onClick={()=>jump(taskId)}>Review</button>
      </div>
      {waits?<small>Scheduled for later. Check the app now and keep the original time.</small>:
       task.trials?.replied&&<small>Outreach paused. Check the reply first.</small>}
     </li>;
    })}
   </ul>:<p>No more reminders in this list. Other tabs and closed tasks aren’t included.</p>}
   <small>Review opens the task. It never sends a message or changes HubSpot.</small>
  </dialog>
 </>;
}
