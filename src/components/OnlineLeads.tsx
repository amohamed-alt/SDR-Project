"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowRight,ExternalLink,Globe2,X} from "lucide-react";
import {demoReview,type OpenOnlineTask} from "@/lib/demo-reply";
import type {SdrKey} from "@/lib/sdr-owners";
import {repLabel} from "@/lib/outreach-copy";
import type {WorkspaceOnlineLeadsResponse} from "@/lib/workspace-task-types";
import {attentionLabels,formSummary,productReview,possibleRepeats,sortEnquiries} from "@/lib/inbound-evidence";
import local from "./OnlineLeads.module.css";
import ui from "./WorkspaceTools.module.css";

type View="forms"|"all";
type Filter="all"|"demo"|"product"|"repeats"|"activity"|"no-task";
const when=(iso:string)=>new Date(Date.parse(iso)+3*3600000).toISOString().slice(0,19).replace("T"," ")+" Riyadh";


export function OnlineLeads({owner,openTask,disabled}:{owner:SdrKey;openTask:OpenOnlineTask;disabled:boolean}){
  const modal=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController|null>(null);
  const [checkedAt,setCheckedAt]=useState(0);
  const [page,setPage]=useState<WorkspaceOnlineLeadsResponse>();
  const [error,setError]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const [view,changeView]=useState<View>("forms");
  const [filter,setFilter]=useState<Filter>("all");
  async function more(reset=false,scope=view){
    if(controller.current)return;
    const control=new AbortController();
    controller.current=control;setBusy(true);setError(false);
    let after=reset?null:page?.after;
    if(reset){setCheckedAt(Date.now());setPage(undefined);changeView(scope);setFilter("all")}
    try{
      // Keep requests bounded even if every candidate on a page has connected.
      for(let i=0;i<3;i++){
        const params=new URLSearchParams({owner,view:scope});if(after)params.set("after",after);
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
        if(!after||scope==="all"&&next.items.length)return;
      }
    }catch{if(!control.signal.aborted)setError(true)}
    finally{if(controller.current===control){controller.current=null;setBusy(false)}}
  }
  const list=sortEnquiries(page?.items||[],owner);
  const repeats=possibleRepeats(list);
  const choices=[
    ["all","All loaded",list],
    ["demo","Demo forms",list.filter(t=>t.form?.kind==="demo")],
    ["product","Check product",list.filter(t=>productReview(t.form,owner))],
    ["repeats","Possible repeats",list.filter(t=>repeats.has(t.contactId))],
    ["activity","Review activity",list.filter(t=>t.attention?.length||t.priorAttempts)],
    ["no-task","No eligible task",list.filter(t=>!t.taskId)]
  ] as const;
  const visible=choices.find(c=>c[0]===filter)?.[2]??list;
  return <>
    <button type="button" className={ui.secondary} disabled={disabled} onClick={()=>{
      modal.current?.showModal();void more(true);
    }}><Globe2 size={15}/>Online leads</button>
    <dialog aria-label="Online leads" className={ui.dialog+" "+ui.online} ref={modal} onClose={()=>{
      controller.current?.abort();controller.current=null;setBusy(false);
    }}>
     <div className={ui.card}>
      <div className={ui.row}><h2>{repLabel(owner,"en")} · Online leads</h2>
       <button type="button" aria-label="Close online leads" onClick={()=>modal.current?.close()}><X size={19}/></button></div>
      <div className={local.toolbar}>
        <div role="group" aria-label="Online source period">
         <button type="button" disabled={busy} aria-pressed={view==="forms"} onClick={()=>void more(true,"forms")}>Forms · 90 days</button>
         <button type="button" disabled={busy} aria-pressed={view==="all"} onClick={()=>void more(true,"all")}>All online</button>
        </div>
        <select aria-label="Show loaded leads" value={filter} onChange={e=>setFilter(e.currentTarget.value as Filter)}>
          {choices.map(([key,label,items])=><option key={key} value={key}>{label} · {items.length}</option>)}
        </select>
      </div>
      <small>Online source · No connected call found. Check the original request, owner and channel permission before contact.</small>
      {page&&<div className={ui.inline}><strong>{page.items.length} leads</strong><small>{page.scanned} contacts checked</small>
        {page.unverified>0&&<small>{page.unverified} skipped · incomplete history</small>}</div>}
      {page&&repeats.size>0&&<small className={local.caution}>Possible repeats share a full name and company within 15 minutes. Compare both records before replying.</small>}
      {page&&visible.length>0&&<div className={ui.leadList}>{visible.map(person=>
        <article key={person.contactId}>
          <div><strong dir="auto">{[person.firstName,person.lastName].filter(Boolean).join(" ")||person.company}</strong>
            <p dir="auto">{[person.title,person.company,person.country].filter(Boolean).join(" · ")}</p>
            <div className={local.badges}>
              {person.form&&<span>{formSummary(person.form)} · {when(person.form.at)}</span>}
              {productReview(person.form,owner)&&<span data-check>Check product</span>}
              {repeats.has(person.contactId)&&<span data-check>Possible repeat</span>}
              {person.attention?.map(key=><span data-check key={key}>{attentionLabels[key]}</span>)}
              {!!person.priorAttempts&&<span>Prior attempts · {person.priorAttempts}</span>}
            </div>
            <small>{[person.source?.replaceAll("_"," "),person.leadStatus?.replaceAll("_"," "),person.createdAt&&"Created "+person.createdAt.slice(0,10)].filter(Boolean).join(" · ")}</small></div>
          <div className={ui.inline}>
            {person.contactUrl&&<a className={ui.light} href={person.contactUrl} target="_blank" rel="noreferrer">HubSpot <ExternalLink size={14}/></a>}
            {person.taskId?<button className={ui.primary} type="button" disabled={busy} onClick={()=>{
              const review=demoReview(person,owner,{complete:view==="forms"&&!page.after&&!error&&!busy,repeat:repeats.has(person.contactId),checkedAt});
              if(openTask(person.taskId!,review))modal.current?.close();
            }}>Open task <ArrowRight size={14}/></button>:<small>No eligible linked task</small>}
          </div>
        </article>)}</div>}
      {!busy&&!error&&page&&!page.items.length&&<p>{page.after?"No matches in the contacts checked so far.":"No eligible online leads found."}</p>}
      {!busy&&!error&&page?.items.length&&!visible.length?<p>No loaded leads match this filter.</p>:null}
      {page?.after&&<small>Partial list · Check more contacts before relying on totals or repeat checks.</small>}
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
