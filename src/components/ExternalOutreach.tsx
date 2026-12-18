"use client";
import {useRef,useState} from "react";
import {ExternalLink,Linkedin,MessageCircle} from "lucide-react";
import {keepReview} from "@/lib/channel-review";
import {maqsamPhone} from "@/lib/maqsam-phone";
import {safeLinkedInProfileUrl} from "@/lib/linkedin-profile";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {WorkspaceLog} from "./WorkspaceLog";
import ui from "./WorkspaceTools.module.css";
import s from "./WorkspaceLog.module.css";
import action from "./ExternalAction.module.css";

export type PendingMessage={handoff:string;expiresAt:number;body:string;destination:string;consent:boolean;temporary?:boolean;copyFailed?:boolean};
type Props={
  task:WorkspaceTask; channel:"whatsapp"|"linkedin"; href:string; body:string; managerMode?:ManagerMode;
  disabled:boolean; lock:(value:boolean)=>void; logged:boolean; mark:(reused?:boolean)=>void;
  remember:(value:PendingMessage)=>void;
};

// A button keeps middle-click and the link context menu from skipping the
// recipient check or opening a conversation without a return ticket.
export function ExternalAction({channel,onOpen}:{channel:Props["channel"];onOpen?:()=>void}){
  const linked=channel==="linkedin";
  const Icon=linked?Linkedin:MessageCircle;
  return <button type="button" className={action.launch} data-channel={channel}
    disabled={!onOpen} onClick={onOpen}>
    <Icon size={17} aria-hidden/>
    {linked?"Copy & open LinkedIn":"Open WhatsApp"}
    <ExternalLink size={14} aria-hidden/>
  </button>;
}

async function copyLinkedIn(body:string){
  try{
    await navigator.clipboard.writeText(body);
    return true;
  }catch{return false;}
}

export function ExternalOutreach({task,channel,href,body,managerMode,disabled,lock,logged,mark,remember}:Props){
  const ordered=useRef(false);
  const [error,setError]=useState("");
  const linked=channel==="linkedin",name=linked?"LinkedIn":"WhatsApp";
  const destination=linked?safeLinkedInProfileUrl(task.linkedin):maqsamPhone(task.phone,task.country);
  const consent=!linked&&task.whatsappOptIn;
  const reason=managerMode==="simulate"?"Preview only. External apps are disabled.":
    linked&&!destination.startsWith("https://www.linkedin.com/in/")?"Add a LinkedIn member profile in HubSpot first.":
    !destination?"Add a valid phone number in HubSpot first.":
    !linked&&!consent?"Confirm existing consent to open WhatsApp.":
    !body.trim()?"Enter a message first.":
    !href?"Check the draft and contact permissions.":disabled?"Please wait…":"";
  async function open(){
    if(reason||ordered.current||logged)return;
    // Start copying while the original document is still focused.
    const copy=linked?copyLinkedIn(body):true;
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
        body:JSON.stringify({taskId:task.id,contactId:task.contactId,companyId:task.companyId,channel,destination,consent,draft:body}),
        signal:AbortSignal.timeout(25000)});
      const data=await res.json();
      if(!res.ok||!data.handoff||!Number.isFinite(data.expiresAt)||data.expiresAt<=Date.now()){
        tab.close();setError(data.error||"Refresh the worklist and check the contact’s details.");return;
      }
      const copied=await copy;
      if(tab.closed){setError("The tab was closed. Nothing was logged.");return;}
      tab.location.replace(href);
      const saved=keepReview(task,managerMode,channel,data.expiresAt,data.receipt);
      remember({body,destination,consent,handoff:data.handoff,expiresAt:data.expiresAt,temporary:!saved,copyFailed:!copied});
    }catch{
      tab.close();setError("Could not open "+name+". Check the connection and try again.");
    }finally{lock(false);ordered.current=false;}
  }

  return <div className={s.handoff}>
    {!logged&&<ExternalAction channel={channel} onOpen={reason?undefined:open}/>}
    {!logged&&<small>{reason||(managerMode==="live"?"Check the sending account. ":"")+
      (linked?"On the profile, choose Connect → Add a note or Message. Paste, send, then return to log LinkedIn.":
        "Review the prefilled chat, send in WhatsApp, then return to log WhatsApp.")}</small>}
    {error&&<small role="alert" className={ui.warning}>{error}</small>}
    {logged&&<WorkspaceLog task={task} channel={channel} body={body}
      consent={consent} disabled={disabled} lock={lock} logged managerMode={managerMode}
      mark={(_,reused)=>mark(reused)}/>}
  </div>;
}
