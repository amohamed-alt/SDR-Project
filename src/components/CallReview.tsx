"use client";

import {useEffect,useRef,useState} from "react";
import {ClipboardCheck,LockKeyhole} from "lucide-react";
import type {QualityRow} from "@/lib/quality-monitor";
import {allowedConcern,basisLabel,checks,criteria,flags,grades,concernLabels,gradeLabels,points,practiceLine,
 type Check,type Coaching,type Concern,type Grade,type ReviewEntry,type Observed} from "@/lib/quality-rubric";
import s from "./CallReview.module.css";
import ui from "./WorkspaceTools.module.css";

type Props={row:QualityRow;days:number;onSave:(entry:ReviewEntry)=>void};
type Source=""|"recording"|"transcript"|"insufficient"|"sync";
const blank:Observed["marks"]={reason:"unclear",listening:"unclear",next:"unclear",record:"unclear"};
const bySource=(v?:Coaching):Source=>v?.kind==="observed"?v.source:v?.kind??"";
const countText=(v?:Coaching)=>{
 const p=points(v);
 return p?p.met+" of "+p.count+" observed · "+p.na+" no opportunity · "+p.unclear+" unverified":
  v?.kind==="sync"?"Sync review · no score":"Insufficient evidence · no score";
};

export function reviewBadge(row:QualityRow){
 const r=row.review;
 if(r?.unavailable)return "Review unavailable";
 if(r?.changed)return "Evidence changed";
 if(!r?.review)return "";
 return r.review.kind==="observed"?r.review.flag==="none"?"Reviewed":"Critical review":countText(r.review);
}

function Evaluation({row,days,onSave,close}:Props&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const locked=useRef(false);
 const old=row.review?.review;
 const observed=old?.kind==="observed"?old:undefined;
 const [source,setSource]=useState<Source>(bySource(old));
 const [marks,mark]=useState({...(observed?.marks??blank)});
 const [position,setPosition]=useState(observed?String(observed.position):"");
 const [flag,setFlag]=useState<Concern>(observed?.flag??"none");
 const [heard,confirm]=useState(false),[compared,check]=useState(false);
 const [text,setText]=useState<string>(),[failed,fail]=useState(false);
 const [error,setError]=useState(""),[pending,wait]=useState(false),[stale,block]=useState(false);

 useEffect(()=>{
   const box=dialog.current;
   box?.showModal();
   return ()=>box?.close();
 },[]);
 useEffect(()=>{
  if(source!=="transcript"||text!==undefined)return;
  const stop=new AbortController();
  void (async()=>{
   try{
    const r=await fetch("/api/workspace/quality?days="+days+"&conversation="+row.id,
      {cache:"no-store",signal:AbortSignal.any([stop.signal,AbortSignal.timeout(30000)])});
    if(!r.ok)throw Error();
    const data=await r.json();
    if(stop.signal.aborted)return;
    if(data.basis!==row.basis||!data.text||typeof data.text!=="string"||data.text.split("\n").length!==row.lines)throw Error();
    setText(data.text);
   }catch{if(!stop.signal.aborted)fail(true)}
  })();
  return ()=>stop.abort();
 },[source,days,row.id,row.basis,row.lines,text]);

 const audio=source==="recording",transcript=source==="transcript";
 const grading=audio||transcript;
 const value=Number(position);
 const validAnchor=/^\d{1,5}$/.test(position)&&
  (audio?heard&&value>=0&&value<(row.duration??0):!!text&&value>=1&&value<=row.lines);
 const needsCrm=marks.record==="met"||marks.record==="coach";
 const critical=audio&&checks.some(k=>marks[k]==="coach");
 const review:Coaching|undefined=source==="recording"||source==="transcript"?
  {kind:"observed",source,position:value,flag:critical?flag:"none",marks,checkedRecord:needsCrm&&compared,
   ...(audio&&heard?{heard:true as const}:{})}:
   source?{kind:source}:undefined;
 const valid=!!review&&(!grading||row.answered&&!!points(review)&&validAnchor&&(!needsCrm||compared));

 async function save(){
   if(!valid||!review||stale||locked.current)return;
   locked.current=true;wait(true);setError("");
   try{
     const revision=row.review?.revision??0;
     const res=await fetch("/api/workspace/quality",{method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({days,id:row.id,basis:row.basis,revision,review,confirm:true}),signal:AbortSignal.timeout(25000)});
     if(res.status===409||res.status===404){
       block(true);setError("The call or review changed. Cancel and refresh the monitor before reviewing again.");return;
     }
     if(!res.ok)throw Error();
     const data=await res.json();
     if(data.status!=="saved"||data.entry?.revision!==revision+1||!data.entry.review)throw Error();
     onSave(data.entry);close();
   }catch{block(true);setError("Save unconfirmed. Refresh the monitor to check the latest review.")}
   finally{wait(false);locked.current=false}
 }
 const setMark=(key:Check,v:Grade)=>{
  const updated={...marks,[key]:v};
  mark(updated);
  if(!allowedConcern(flag,updated))setFlag("none");
  if(key==="record")check(false);
 };
 return <dialog ref={dialog} aria-label="Review call evidence" className={s.box}
   onCancel={event=>{event.preventDefault();if(!pending)close()}}>
   <div className={s.heading}><div><small><LockKeyhole size={13}/> Abdullah only</small><h3>Review call evidence</h3></div>
     <span>{row.rep==="daniel"?"Daniel":"Marita"} · {row.duration??"—"}s</span></div>
   <div className={s.fields}>
     <small>Choose what you actually checked. A provider label, AI summary or later meeting cannot earn or lose points.</small>
     <label>Evidence source
      <select value={source} disabled={pending} onChange={e=>{
       const next=e.target.value as Source;
       setSource(next);setPosition("");mark(blank);setFlag("none");confirm(false);check(false);fail(false);
      }}>
       <option value="">Choose evidence</option>
       <option value="recording" disabled={!row.answered}>Original recording heard in Maqsam</option>
       <option value="transcript" disabled={!row.answered||!row.lines}>Maqsam transcript</option>
       <option value="sync">Sync issue only</option>
       <option value="insufficient">Not enough evidence</option>
      </select>
     </label>
     {transcript&&(failed?<p role="alert">Transcript unavailable or changed. Refresh to check the evidence.</p>:
       text?<ol className={s.lines} aria-label="Transcript lines">{text.split("\n").map((line,i)=>
         <li data-active={String(i+1)===position} key={i}><button type="button" disabled={pending} dir="auto"
           onClick={()=>setPosition(String(i+1))}>{line}</button></li>)}</ol>:<small>Reading this conversation…</small>)}
     {grading&&<>
      <div className={s.marker}>
       <label>{audio?"Recording second":"Transcript line"}
        <input type="number" inputMode="numeric" min={audio?0:1} max={audio?Math.max(0,(row.duration??0)-1):row.lines}
          value={position} onChange={e=>{setPosition(e.target.value);confirm(false)}} disabled={pending}/>
       </label>
       {audio?<label className={s.tick}><input type="checkbox" checked={heard} onChange={e=>confirm(e.target.checked)} disabled={pending}/>
          I heard this moment in the original recording.</label>:<small>Select a line above. Check the audio if wording or speaker is uncertain.</small>}
      </div>
      <div className={s.grades}>
       {checks.map(k=><div className={s.item} key={k}>
         <div><b>{criteria[k][0]}</b><small>{criteria[k][1]}</small></div>
         <select aria-label={criteria[k][0]} value={marks[k]} disabled={pending} onChange={e=>setMark(k,e.target.value as Grade)}>
           {grades.map(v=><option value={v} key={v}>{gradeLabels[v]}</option>)}
         </select>
       </div>)}
      </div>
      {needsCrm&&<label className={s.tick}><input type="checkbox" checked={compared} disabled={pending} onChange={e=>check(e.target.checked)}/>
       I compared the CRM activity with this conversation.</label>}
      <label>Critical review
       <select disabled={pending||!critical} value={critical?flag:"none"} onChange={e=>setFlag(e.target.value as Concern)}>
        {flags.map(v=><option disabled={!allowedConcern(v,marks)} value={v} key={v}>{concernLabels[v]}</option>)}
       </select>
      </label>
      <small>{flag!=="none"?"Flag for a human review. This does not stop outreach or alert the rep. Check any opt-out straight away.":
       "A critical concern needs audio and a related coaching point. For contact preferences, review listening or the next step."}</small>
     </>}
     <div className={s.outcome}>
      <b>{!review?"No assessment yet":grading&&!points(review)?"Choose an observed behaviour or leave unscored":countText(review)}</b>
      <small>Only review codes and a reference are saved here. No transcript, client details, HubSpot changes or team messages.</small>
     </div>
     {error&&<p className={ui.warning} role="alert">{error}</p>}
   </div>
   <div className={s.foot}>
    <button type="button" disabled={pending} className={ui.secondary} onClick={close}>Cancel</button>
    <button type="button" className={ui.primary} disabled={!valid||pending||stale} onClick={save}>{pending?"Saving…":"Save private review"}</button>
   </div>
 </dialog>;
}

export function CallReview({row,days,onSave}:Props){
 const [show,open]=useState(false),[ar,arabic]=useState(false);
 const entry=row.review,value=entry?.review;
 if(!row.basis||entry?.unavailable)return <small>Private review unavailable. Refresh before marking this call.</small>;
 const critical=value?.kind==="observed"&&value.flag!=="none";
 const retry=value?.kind==="observed"?checks.find(k=>value.marks[k]==="coach"):undefined;
 return <section className={s.panel} aria-label="Manager coaching">
   <div className={ui.row}>
    <b><ClipboardCheck size={17}/> {entry?.changed?"Evidence changed · review again":value?countText(value):"Private coaching"}</b>
    <button type="button" className={ui.secondary} onClick={()=>open(true)}>{value?"Edit review":"Review evidence"}</button>
   </div>
   {value?.kind==="observed"&&<>
    <small>{basisLabel(value)} · Reviewed by Abdullah</small>
    <div className={s.pills}>{checks.map(k=><span key={k} data-mark={value.marks[k]}>{criteria[k][0]} · {gradeLabels[value.marks[k]]}</span>)}</div>
    {critical&&<strong className={ui.warning}>Critical review · {concernLabels[value.flag]}. Check the evidence before deciding what to do.</strong>}
    {retry&&!critical&&<>
      <div className={ui.row}><strong>Practice example · {criteria[retry][0]}</strong>
        <button type="button" className={ui.light} onClick={()=>arabic(!ar)}>{ar?"English retry":"Arabic retry"}</button>
      </div>
      <p dir={ar?"rtl":"ltr"} lang={ar?"ar":"en"}>{practiceLine(retry,ar?"ar":"en",row.rep)}</p>
      <small>Fictional rehearsal. Only refer to details the buyer actually gave. Respect any request to stop.</small>
    </>}
   </>}
   {entry?.changed&&<small>The earlier marks are excluded until you check the current evidence.</small>}
   {show&&<Evaluation row={row} days={days} onSave={onSave} close={()=>open(false)}/>}
 </section>;
}
