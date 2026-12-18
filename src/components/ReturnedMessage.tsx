"use client";
import {useEffect,useState} from "react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import type {PendingMessage} from "./ExternalOutreach";
import {keepReview,type ReturnTicket} from "@/lib/channel-review";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import {WorkspaceLog} from "./WorkspaceLog";
import ui from "./WorkspaceTools.module.css";
import s from "./WorkspaceLog.module.css";

type ReadBack={body:string;consent:boolean;handoff:string;expiresAt:number};
type Props={task:WorkspaceTask;mode?:ManagerMode;ticket:ReturnTicket;active?:PendingMessage;busy:boolean;
 lock:(value:boolean)=>void;done:(result:"logged"|"cancelled"|"cleared",reused?:boolean)=>void};

export function ReturnedMessage({task,mode,ticket,active,busy,lock,done}:Props){
 const {channel,receipt,expiresAt}=ticket;
 const label=channel==="whatsapp"?"WhatsApp":"LinkedIn";
 const [value,set]=useState<"expired"|"checking"|"offline"|"changed"|ReadBack>(()=>active??(receipt?"checking":"expired"));
 const [revision,retry]=useState(0);
 const {owner,id,contactId,companyId}=task;
 useEffect(()=>{
   if(!active&&!receipt){
     keepReview({owner,id},mode,channel,0,"");
     return;
   }
   const controller=new AbortController();
   let open=true;
   const expires=window.setTimeout(()=>{open=false;controller.abort();keepReview({owner,id},mode,channel,0,"");set("expired")},Math.max(0,expiresAt-Date.now()));
   const run=async()=>{
    try{
     const res=await fetch("/api/workspace/handoff",{method:"POST",cache:"no-store",redirect:"error",
       headers:{"Content-Type":"application/json",...repHeaders(owner,mode)},
       body:JSON.stringify({action:"recover",receipt,taskId:id,contactId,companyId,channel}),
       signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
     if(!open)return;
     if(!res.ok){set(res.status>=500||res.status===429?"offline":"changed");return}
     const restored=await res.json();
     if(!open)return;
     if(!restored||typeof restored.body!=="string"||!restored.body.trim()||restored.body.length>5000||
       typeof restored.consent!=="boolean"||typeof restored.handoff!=="string"||!restored.handoff||
       restored.expiresAt!==expiresAt||expiresAt<=Date.now()){set("changed");return}
     set(restored);
    }catch{if(open)set("offline")}
   };
   if(!active)void run();
   return ()=>{open=false;controller.abort();clearTimeout(expires)};
 },[revision,active,id,owner,contactId,companyId,mode,channel,receipt,expiresAt]);

 return <section data-message-review={task.id} tabIndex={-1} aria-label={"Review "+label+" message"} className={s.handoff}>
   <strong>{label} was opened · send unconfirmed</strong>
   {typeof value==="object"?<>
     <small>{channel==="linkedin"
       ? "Send a message or an invitation with a note on LinkedIn. If you used Connect without a note, choose “Not sent”."
       : "Send the message in WhatsApp first. If you only opened the chat, choose “Not sent”."}</small>
     {active?.temporary&&<small role="status">Keep this tab open. This draft can’t be restored after a refresh.</small>}
     <WorkspaceLog channel={channel} task={task} managerMode={mode} body={value.body} consent={value.consent}
        handoff={value.handoff} expiresAt={expiresAt} reviewing={!active||active.copyFailed} copyFailed={active?.copyFailed} logged={false} lock={lock} disabled={busy}
        mark={(_,reused)=>done("logged",reused)} cancel={()=>done("cancelled")}/>
   </>:value==="checking"?<small role="status">Checking the recipient and permissions…</small>:<>
      <p role="alert" className={ui.warning}>{value==="offline"?"Can’t verify this draft right now.":value==="changed"?"The record or permission could not be confirmed.":"This draft is unavailable or has expired."} Check {label} and the HubSpot timeline before doing anything else.</p>
      <div className={ui.row}>
       {value==="offline"&&<button className={ui.secondary} type="button" disabled={busy} onClick={()=>{set("checking");retry(r=>r+1)}}>Retry review</button>}
       <button type="button" className={ui.light} disabled={busy} onClick={()=>done("cleared")}>I checked · clear reminder</button>
      </div>
      <small>Clearing the reminder never records an activity. Refresh before continuing if the contact changed.</small>
   </>}
 </section>;
}
