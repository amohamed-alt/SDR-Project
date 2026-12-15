"use client";
import {useRef,useState} from "react";
import {ExternalLink} from "lucide-react";
import {maqsamPhone} from "@/lib/maqsam-phone";
import {safeLinkedInProfileUrl} from "@/lib/linkedin-profile";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {WorkspaceLog} from "./WorkspaceLog";
import ui from "./OutreachHome.module.css";
import s from "./WorkspaceLog.module.css";

export type PendingMessage={handoff:string;expiresAt:number;body:string;destination:string};
type Props={
  task:WorkspaceTask; channel:"whatsapp"|"linkedin"; href:string; body:string; managerMode?:ManagerMode;
  disabled:boolean; lock:(value:boolean)=>void; logged:boolean; mark:(reused?:boolean)=>void;
  message?:PendingMessage; remember:(value?:PendingMessage)=>void;
};

export function ExternalOutreach({task,channel,href,body,managerMode,disabled,lock,logged,mark,message,remember}:Props){
  const ordered=useRef(false);
  const [error,setError]=useState("");
  const linked=channel==="linkedin",name=linked?"LinkedIn":"WhatsApp";
  const destination=linked?safeLinkedInProfileUrl(task.linkedin):maqsamPhone(task.phone,task.country);
  const consent=!linked&&task.whatsappOptIn;
  const opened=message?.destination===destination?message:undefined;
  async function open(){
    if(disabled||ordered.current||!href||!destination||logged||managerMode==="simulate")return;
    // Start copying while the original document is still focused.
    const copy=linked?navigator.clipboard?.writeText(body).then(()=>true,()=>false):true;
    // Reserve the tab inside the click so blocked popups cannot unlock a log.
    const tab=window.open("about:blank","_blank");
    if(!tab){setError("Allow pop-ups for this site and try again. Nothing was logged.");return;}
    ordered.current=true;lock(true);setError("");
    try{
      tab.opener=null;
      tab.document.title="Checking "+name+" recipient";
      tab.document.body.textContent="Checking the recipient in HubSpot…";
      const referrer=tab.document.createElement("meta");
      referrer.name="referrer";referrer.content="no-referrer";tab.document.head.append(referrer);
      const res=await fetch("/api/workspace/handoff",{method:"POST",cache:"no-store",redirect:"error",
        headers:{"Content-Type":"application/json",...repHeaders(task.owner,managerMode)},
        body:JSON.stringify({taskId:task.id,contactId:task.contactId,companyId:task.companyId,channel,destination,consent}),
        signal:AbortSignal.timeout(25000)});
      const data=await res.json();
      if(!res.ok||!data.handoff||!Number.isFinite(data.expiresAt)||data.expiresAt<=Date.now()){
        tab.close();setError(data.error||"Refresh the worklist and check the contact’s details.");return;
      }
      const copied=await copy;
      if(tab.closed){setError("The tab was closed. Nothing was logged.");return;}
      tab.location.replace(href);
      remember({body,destination,handoff:data.handoff,expiresAt:data.expiresAt});
      if(!copied)setError("Copy the draft manually before sending it in LinkedIn.");
    }catch{
      tab.close();setError("Could not open "+name+". Check the connection and try again.");
    }finally{lock(false);ordered.current=false;}
  }

  return <div className={s.handoff}>
    {!logged&&!opened&&!disabled&&<a className={ui.primary} href={href} target="_blank" rel="noreferrer"
      onClick={event=>{event.preventDefault();void open();}}>
      {linked?"Copy & open profile":"Open WhatsApp"} <ExternalLink size={16} aria-hidden/>
    </a>}
    {(!logged&&!opened)&&<small>{disabled?"Please wait…":(managerMode==="live"?"Check the sending account. ":"")+
      (linked?"Paste and send in LinkedIn, then confirm here.":"Send in WhatsApp, then confirm here.")}</small>}
    {error&&<small role="alert" className={ui.warning}>{error}</small>}
    {(opened||logged)&&<WorkspaceLog task={task} channel={channel} body={opened?.body??body}
      consent={consent} disabled={disabled} lock={lock} logged={logged} managerMode={managerMode}
      handoff={opened?.handoff} expiresAt={opened?.expiresAt} cancel={()=>{remember();setError("");}}
      mark={(_,reused)=>{remember();setError("");mark(reused);}}/>}
  </div>;
}
