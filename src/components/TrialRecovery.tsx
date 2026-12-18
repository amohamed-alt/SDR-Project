"use client";
import {useEffect,useState} from "react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import {recoverySuggestion} from "@/lib/recovery-role";
import ui from "./WorkspaceTools.module.css";

type ResponseData={error?:string;options?:{id:string;label:string;detail:string}[];createdId?:string};
export function TrialRecovery({task,wrong,mode,disabled,lock}:{
 task:WorkspaceTask;wrong:boolean;mode?:ManagerMode;disabled:boolean;lock:(v:boolean)=>void;
}){
 const [data,setData]=useState<ResponseData>({}),[busy,setBusy]=useState(false);
 const [find,setFind]=useState(wrong&&mode!=="simulate");
 const [choice,select]=useState("");
 const body={taskId:task.id,contactId:task.contactId,companyId:task.companyId};
 const chosen=data.options?.find(item=>item.id===choice);
 useEffect(()=>{
   if(!find||mode==="simulate")return;
   const controller=new AbortController();
   fetch("/api/workspace/trials",{method:"POST",signal:controller.signal,
     headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
     body:JSON.stringify({action:"find",taskId:task.id,contactId:task.contactId,companyId:task.companyId})})
    .then(async r=>{
      const result:ResponseData=await r.json();
      if(!r.ok||!Array.isArray(result.options))throw Error(result.error||"No verified replacement.");
      if(!controller.signal.aborted)setData(result);
    }).catch(e=>{if(!controller.signal.aborted){setFind(false);setData({error:e.message})}});
   return ()=>controller.abort();
 },[task.id,task.owner,task.contactId,task.companyId,find,mode]);
 async function create(){
   if(!chosen||busy||disabled||mode==="simulate")return;
   setBusy(true);lock(true);
   try {
     const r=await fetch("/api/workspace/trials",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
       body:JSON.stringify({...body,action:"create",choice,confirm:true})});
     const result:ResponseData=await r.json();
     if(!r.ok||!result.createdId)throw Error(result.error||"Check HubSpot before trying again.");
     setData(result);
   }catch(e){setData({error:e instanceof Error?e.message:"Check HubSpot before trying again."});setFind(false);select("")}
   finally{setBusy(false);lock(false)}
 }
 return <section className={ui.card} aria-label="Contact recovery">
   <strong>{wrong?"Wrong number · Dialing stopped":"All trials done · 3 unsuccessful calls"}</strong>
   {mode==="simulate"?<small>Simulation · Contact lookup is off.</small>:data.createdId?
     <p role="status">HubSpot confirmed task {data.createdId}. You can now complete the original task.</p>:<>
    <small>Check existing HubSpot records first. No paid lookup. Verify the new number before calling.</small>
    {!find?<button type="button" className={ui.secondary} disabled={disabled} onClick={()=>{setData({});setFind(true)}}>
      {wrong?"Find a better number":"Get another contact"}</button>:!data.options?<p role="status">Checking the company’s HubSpot contacts…</p>:
      data.options.length===0?<p>No eligible contact. Review the company in HubSpot.</p>:<>
      {data.options.some(item=>recoverySuggestion(item.detail,task.owner))&&
        <small>Suggested by job title. Confirm who makes the decision.</small>}
      <div className={ui.list} role="group" aria-label="Eligible alternatives">
        {data.options.map(item=>{
          const fit=recoverySuggestion(item.detail,task.owner);
          return <button type="button" key={item.id} aria-pressed={item.id===choice} disabled={busy||disabled} className={ui.secondary}
            onClick={()=>select(item.id)}>
            <span><bdi>{item.label}</bdi> · <bdi>{item.detail}</bdi></span>
            {fit&&<span><strong>{fit.role}</strong> · {fit.why}</span>}
          </button>;
        })}
      </div>
      {chosen&&<><small>New task for {task.owner} · {chosen.label} · This leaves the original task open.</small>
        <button type="button" disabled={busy||disabled} className={ui.primary} onClick={create}>{busy?"Creating…":"Confirm new HubSpot task"}</button></>}
    </>}
    {data.error&&<p role="alert" className={ui.warning}>{data.error}</p>}
   </>}
 </section>
}
