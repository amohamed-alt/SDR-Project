"use client";
import {useId,useRef,useState} from "react";
import {X} from "lucide-react";
import {channelBlocked,channelName,contactChannels,type StopKeys} from "@/lib/channel-preferences";
import type {Channel} from "@/lib/outreach-copy";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import {ContactStopNotice} from "./ContactStopNotice";
import ui from "./WorkspaceTools.module.css";
import s from "./ConversationGuide.module.css";

type Props={
 task:WorkspaceTask;mode?:ManagerMode;busy:boolean;lock:(v:boolean)=>void;
 onSaved:(keys:StopKeys)=>void;onUncertain:()=>void;
};
const choices:Record<string,Channel[]>={
 "No calls":["call"],"No email":["email"],"No WhatsApp":["whatsapp"],"No LinkedIn":["linkedin"],
 "Email only":["call","whatsapp","linkedin"],"WhatsApp only":["call","email","linkedin"],
 "LinkedIn only":["call","email","whatsapp"],"Calls only":["email","whatsapp","linkedin"],
};
const list=(items:Channel[])=>items.map(k=>channelName[k]).join(", ");
export function ChannelPreferences({task,mode,busy,lock,onSaved,onUncertain}:Props){
 const dialog=useRef<HTMLDialogElement>(null),heading=useId();
 const [choice,choose]=useState(""),[confirmed,confirm]=useState(false);
 const [error,setError]=useState("");
 const active=contactChannels.filter(k=>task.workspaceChannels?.[k]);
 const requested=choices[choice]??[];
 const additional=requested.filter(k=>!active.includes(k));
 const remaining=contactChannels.filter(k=>!requested.includes(k)&&!channelBlocked(task,k));
 async function save(){
   if(busy||!confirmed||!additional.length||mode==="simulate")return;
   lock(true);
   try{
     const res=await fetch("/api/workspace/contact-stop",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
       body:JSON.stringify({action:"restrict",confirm:true,taskId:task.id,contactId:task.contactId,companyId:task.companyId,channels:requested})});
     if(!res.ok)throw Error();
     const {keys}=await res.json();
     if(!keys||Object.keys(keys).length!==requested.length||requested.some(k=>typeof keys[k]!=="string"||!/^[a-f0-9]{32}$/.test(keys[k])))throw Error();
     onSaved(keys);dialog.current?.close();
   }catch{
     setError("Could not verify the change. Keep outreach paused, refresh the list and check the contact in HubSpot.");
   }finally{confirm(false);lock(false)}
 }
 return <>
   <button type="button" disabled={busy} aria-haspopup="dialog" className={ui.light} onClick={()=>{
    choose("");confirm(false);setError("");dialog.current?.showModal();
   }}>Channel preferences</button>
   {active.length>0&&<small>Stopped here · {list(active)}</small>}
   <dialog className={s.dialog} ref={dialog} aria-labelledby={heading} onClose={()=>{if(error)onUncertain()}} onCancel={e=>{if(busy)e.preventDefault()}}>
    <header><div><small>Team workspace · {task.firstName||task.company}</small><h2 id={heading}>Channel preferences</h2></div>
     <button type="button" className={ui.light} disabled={busy} aria-label="Close preferences" onClick={()=>dialog.current?.close()}><X size={18}/></button>
    </header>
    <div className={s.content}>
     <p>Apply the buyer’s request to this HubSpot contact across all team task cards. Use Talk track for a full stop.</p>
     {active.length>0&&<div className={s.sample}><strong>Already stopped</strong>
       {active.map(channel=><ContactStopNotice key={channel} task={task} channel={channel} mode={mode} disabled={busy} lock={lock}/>)}
     </div>}
     <label>Buyer request
       <select value={choice} disabled={busy} onChange={e=>{choose(e.target.value);confirm(false)}}>
         <option value="">Choose what they asked for</option>
         {Object.keys(choices).map(label=><option key={label}>{label}</option>)}
       </select>
     </label>
     {requested.length>0&&<div className={s.stop}>
       <strong>{additional.length?"Stop · "+list(additional):"These restrictions are already active."}</strong>
       {!remaining.length&&<span>Every channel would be blocked. Review existing preferences first.</span>}
       {requested.includes("email")&&<span>Email includes meeting invitations.</span>}
       <span>This never grants permission, resumes outreach or changes task dates.</span>
     </div>}
     <small>Close any open external drafts. Record the request in HubSpot too. Other tools and open tabs may still show the contact.</small>
     <label className={s.check}><input type="checkbox" checked={confirmed} disabled={busy||!additional.length} onChange={e=>confirm(e.target.checked)}/>
      The buyer explicitly requested these restrictions.</label>
     <div className={s.actions}><button type="button" className={ui.primary} disabled={!confirmed||busy||!!error||!additional.length} onClick={save}>Save restrictions</button>
      <button type="button" className={ui.secondary} disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button></div>
     {error&&<p role="alert">{error}</p>}
    </div>
   </dialog>
 </>;
}
