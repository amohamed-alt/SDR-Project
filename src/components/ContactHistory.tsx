"use client";
import {useEffect,useState} from "react";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {hasWorkContact} from "@/lib/work-contact";
import type {ContactHistory as History} from "@/lib/workspace-history";
import css from "./ContactHistory.module.css";

export function useHistory(task:WorkspaceTask,mode?:ManagerMode){
 const {owner,id,companyId,contactId}=task;
 const linked=hasWorkContact(task);
 const [history,set]=useState<History|null>();
 useEffect(()=>{
   if(!linked)return;
   const ctl=new AbortController();
   const timer=setTimeout(async()=>{
    try{
     const q=new URLSearchParams({taskId:id,companyId,contactId});
     const r=await fetch("/api/workspace/context?"+q,{headers:repHeaders(owner,mode),cache:"no-store",signal:ctl.signal});
     if(!r.ok)throw Error();
     const data=await r.json();
     if(!ctl.signal.aborted)set(data.contact&&data.company?data:null);
    }catch{if(!ctl.signal.aborted)set(null)}
   },220);
   return ()=>{clearTimeout(timer);ctl.abort()};
 },[owner,id,companyId,contactId,linked,mode]);
 return history;
}
const labels:Record<string,string>={unknown:"history incomplete",none:"no calls linked",connected:"connected",attempted:"no connection"};
const date=(at:number)=>at?new Date(at).toLocaleDateString("en-GB",{timeZone:"Asia/Riyadh",day:"numeric",month:"short",year:"numeric"}):"Date unknown";
export function ContactHistory({history:h,unknown,contactOnly}:{history:History|null|undefined;unknown:boolean;contactOnly?:boolean}){
 if(!h)return <small role="status">{h===null?"History unavailable. Check before calling.":"Checking HubSpot call history…"}</small>;
 const latest=h.lastCall,note=h.lastNote;
 const feedback=[latest?.note,note?.note].filter(Boolean).join(" ");
 const caution=/\b(rude|angry|complaint|unhappy|do not (call|contact)|stop calling|not interested|upset)\b|غير مهتم|لا تتصل|منزعج|مضايق|مش مهتم/i.test(feedback);
 const callback=/call(?:ed)? (me |us )?(?:back|after|later|tomorrow)|after (?:a |the |my )?meeting|reschedule|بعد الاجتماع|كلمني|اتصل لاحق/i.test(feedback);
 return <div className={css.box} aria-label="Contact history">
  <div className={css.line}>
   <b>Contact · {labels[h.contact]}{h.count?" ("+h.count+")":""}</b>
   {!contactOnly&&<span>Company-linked calls · {labels[h.company]}</span>}
   {caution?<strong>Review feedback before calling</strong>:callback?<strong>Check the callback request</strong>:null}
  </div>
  {latest&&<div><b>{latest.outcome} · {date(latest.at)}</b> <bdi>{latest.note||"No call note"}</bdi></div>}
  {note&&note.note!==latest?.note&&<div><b>Note · {date(note.at)}</b> <bdi>{note.note}</bdi></div>}
  {!h.notesChecked&&<div>Notes could not be verified.</div>}
  {unknown&&<div>The task didn’t specify first call or follow-up. Its schedule is protected.</div>}
 </div>;
}
