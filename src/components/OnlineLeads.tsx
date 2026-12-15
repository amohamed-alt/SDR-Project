"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowRight,ExternalLink,Globe2,X} from "lucide-react";
import type {SdrKey} from "@/lib/sdr-owners";
import {repLabel} from "@/lib/outreach-copy";
import type {WorkspaceOnlineLeadsResponse} from "@/lib/workspace-task-types";
import ui from "./OutreachHome.module.css";

export function OnlineLeads({owner,openTask,disabled}:{owner:SdrKey;openTask:(id:string)=>boolean;disabled:boolean}){
  const modal=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController|null>(null);
  const [page,setPage]=useState<WorkspaceOnlineLeadsResponse>();
  const [error,setError]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function more(reset=false){
    if(controller.current)return;
    const control=new AbortController();
    controller.current=control;setBusy(true);setError(false);
    let after=reset?null:page?.after;
    try{
      // Keep requests bounded even if every candidate on a page has connected.
      for(let i=0;i<3;i++){
        const params=new URLSearchParams({owner});if(after)params.set("after",after);
        const res=await fetch("/api/workspace/online-leads?"+params,{cache:"no-store",signal:AbortSignal.any([control.signal,AbortSignal.timeout(60000)])});
        if(!res.ok)throw Error();
        const next=await res.json() as WorkspaceOnlineLeadsResponse;
        if(control.signal.aborted)return;
        if(next.owner!==owner||!Array.isArray(next.items)||next.after&&after===next.after)throw Error();
        const replace=reset&&i===0;
        setPage(prev=>!prev||replace?next:{...next,scanned:prev.scanned+next.scanned,
          unverified:prev.unverified+next.unverified,
          items:Array.from(new Map([...prev.items,...next.items].map(row=>[row.contactId,row])).values())});
        after=next.after;
        if(!after||next.items.length)return;
      }
    }catch{if(!control.signal.aborted)setError(true)}
    finally{if(controller.current===control){controller.current=null;setBusy(false)}}
  }
  return <>
    <button type="button" className={ui.secondary} disabled={disabled} onClick={()=>{
      modal.current?.showModal();if(!page)void more(true);
    }}><Globe2 size={15}/>Online leads</button>
    <dialog aria-label="Online leads" className={ui.dialog+" "+ui.online} ref={modal} onClose={()=>{
      controller.current?.abort();controller.current=null;setBusy(false);
    }}>
     <div className={ui.card}>
      <div className={ui.row}><h2>{repLabel(owner,"en")} · Online leads</h2>
       <button type="button" aria-label="Close online leads" onClick={()=>modal.current?.close()}><X size={19}/></button></div>
      <p>Online source · No connected call in HubSpot. Unqualified and blocked contacts are excluded.</p>
      {page&&<div className={ui.inline}><strong>{page.items.length} leads</strong><small>{page.scanned} contacts checked</small>
        {page.unverified>0&&<small>{page.unverified} skipped · incomplete history</small>}</div>}
      {page&&page.items.length>0&&<div className={ui.leadList}>{page.items.map(person=>
        <article key={person.contactId}>
          <div><strong dir="auto">{[person.firstName,person.lastName].filter(Boolean).join(" ")||person.company}</strong>
            <p dir="auto">{[person.title,person.company,person.country].filter(Boolean).join(" · ")}</p>
            <small>{[person.source?.replaceAll("_"," "),person.leadStatus?.replaceAll("_"," "),person.createdAt?.slice(0,10)].filter(Boolean).join(" · ")}</small></div>
          <div className={ui.inline}>
            {person.contactUrl&&<a className={ui.light} href={person.contactUrl} target="_blank" rel="noreferrer">HubSpot <ExternalLink size={14}/></a>}
            {person.taskId?<button className={ui.primary} type="button" onClick={()=>{if(openTask(person.taskId!))modal.current?.close()}}>Open task <ArrowRight size={14}/></button>:<small>No eligible linked task</small>}
          </div>
        </article>)}</div>}
      {!busy&&!error&&page&&!page.items.length&&<p>{page.after?"No matches in the contacts checked so far.":"No eligible online leads found."}</p>}
      {busy&&<p role="status">Checking sources and call history…</p>}
      {error&&<p role="alert">Could not finish checking HubSpot. The list may be incomplete.</p>}
      <div className={ui.row}>
        <button className={ui.secondary} disabled={busy} onClick={()=>void more(true)}>Refresh leads</button>
        {page?.after&&<button className={ui.primary} disabled={busy} onClick={()=>void more()}>Check more contacts</button>}
      </div>
     </div>
    </dialog>
  </>;
}
