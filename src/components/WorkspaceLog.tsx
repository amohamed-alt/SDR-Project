"use client";
import {useRef,useState} from "react";
import {CheckCircle2,BookCheck} from "lucide-react";
import type {Channel} from "@/lib/outreach-copy";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import ui from "./OutreachHome.module.css";
import s from "./WorkspaceLog.module.css";

const names={whatsapp:"WhatsApp",linkedin:"LinkedIn",call:"call"};
export function WorkspaceLog({task,channel,body,consent,disabled,lock,logged,mark,managerMode}:{
  task:WorkspaceTask;channel:Exclude<Channel,"email">;body:string;consent:boolean;
  managerMode?:ManagerMode;
  disabled:boolean;lock:(pending:boolean)=>void;logged:boolean;mark:()=>void;
}){
  const [outcome,choose]=useState(""),[error,report]=useState("");
  const pending=useRef(false);
  const call=channel==="call";
  const simulate=managerMode==="simulate";
  if(!task.companyId||!task.contactId||(call&&(task.type!=="CALL"||!task.phone)))return null;
  if(logged)return <div className={s.box} role="status"><CheckCircle2 size={16}/> {call?"Call":names[channel]} {simulate?"log simulated. HubSpot is unchanged.":"logged in HubSpot"}</div>;
  const ready=call?!!outcome:!!body.trim()&&body.length<=5000&&(channel!=="whatsapp"||consent);
  async function submit(){
    if(pending.current||disabled||!ready)return;
    if(simulate){mark();return;}
    pending.current=true;
    lock(true);report("");
    const payload={taskId:task.id,companyId:task.companyId,contactId:task.contactId,channel,confirm:true,
      ...(call?{outcome}:{body,consent})};
    try{
      const r=await fetch("/api/workspace/activity",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,managerMode)},body:JSON.stringify(payload)});
      const data=await r.json();
      if(r.ok&&data.logged)mark();
      else report(data.error||"Check the HubSpot timeline. Logging was not confirmed.");
    }catch{report("Connection interrupted. Check the HubSpot timeline before retrying.")}
    finally{pending.current=false;lock(false)}
  }
  return <div className={s.box}>
    <div className={ui.row}>
      {call?<label>Call outcome
        <select aria-label="Call outcome" disabled={disabled} value={outcome} onChange={e=>choose(e.target.value)}>
          <option value="">Select outcome</option><option value="connected">Connected</option>
          <option value="no_answer">No answer</option><option value="busy">Busy</option>
          <option value="voicemail">Left voicemail</option><option value="wrong_number">Wrong number</option>
        </select></label>:<strong>{simulate?names[channel]+" activity":"Sent in "+names[channel]+"?"}</strong>}
      <button className={ui.secondary} type="button" disabled={!ready||disabled} onClick={submit}><BookCheck size={16}/>
        {simulate?"Simulate "+names[channel]+" log":call?"Log call in HubSpot":"I sent it · Log in HubSpot"}
      </button>
    </div>
    <small>{simulate?"Practice only. No activity will be saved to HubSpot.":call?"Only log completed attempts. Check for a Maqsam entry first.":"Match this draft to what you sent. This logs the text once and keeps the task open."}</small>
    {error&&<p className={ui.warning} role="alert">{error}</p>}
  </div>;
}
