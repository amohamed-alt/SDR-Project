"use client";
import {useState} from "react";
import {channelName} from "@/lib/channel-preferences";
import type {Channel} from "@/lib/outreach-copy";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import styles from "./WorkspaceTools.module.css";
import local from "./ContactOpening.module.css";

export function ContactStopNotice({task,mode,disabled,lock,channel}:{
 task:WorkspaceTask;channel?:Channel;mode?:ManagerMode;disabled:boolean;lock:(value:boolean)=>void;
}){
 const [status,update]=useState(""),[clear,approve]=useState(false),[done,finish]=useState(false);
 const block=channel?task.workspaceChannels?.[channel]:task.workspaceStop;
 const key=block?.key;
 if(!key)return null;
 async function release(){
  if(disabled||!clear||mode!=="live"||done)return;
  lock(true);
  try{
    const res=await fetch("/api/workspace/contact-stop",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
      body:JSON.stringify({action:"release",key,channel,taskId:task.id,contactId:task.contactId,companyId:task.companyId,permissionVerified:true,confirm:true})});
    if(!res.ok||!(await res.json()).released)throw Error();
    finish(true);
    update("Workspace block released. Refresh the list before any outreach. HubSpot preferences still apply.");
  }catch{update("Release not confirmed. Refresh and check the latest preferences.");}
  finally{lock(false);approve(false)}
 }
 return <div className={local.notice}>
  {!done&&<>
   <strong>{channel?channelName[channel]:"Workspace stop active · all channels"}</strong>
   {!channel&&<small>This person is blocked on team task cards. Record the request in HubSpot separately. No task dates changed.</small>}
   {!channel&&mode!=="simulate"&&task.contactUrl&&<a href={task.contactUrl} target="_blank" rel="noreferrer">Review in HubSpot</a>}
   {channel&&block?.crmBlocked&&<small>Also restricted in HubSpot</small>}
   {mode==="live"&&!block?.crmBlocked&&<details>
    <summary>Manager review{channel&&" · "+channelName[channel]}</summary>
    <label><input type="checkbox" disabled={disabled} checked={clear} onChange={e=>approve(e.target.checked)}/>
     I verified and recorded new permission in HubSpot. Existing channel preferences still apply.</label>
    <button className={styles.secondary} type="button" disabled={!clear||disabled} onClick={release}>{channel?"Release "+channelName[channel]+" restriction":"Release workspace block"}</button>
   </details>}
  </>}
  {status&&<p role="status">{status}</p>}
 </div>;
}
