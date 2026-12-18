"use client";
import {useId,useImperativeHandle,useRef,useState,type Ref} from "react";
import {CalendarDays,Copy,MessagesSquare,Sparkles,X} from "lucide-react";
import {caseOptions,forwardLine,liveResponse,responses,sampleText,type BuyerReply,type ExampleId} from "@/lib/conversation-kit";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import type {OutreachLanguage} from "@/lib/outreach-copy";
import {ReplyCoach} from "./ReplyCoach";
import ui from "./WorkspaceTools.module.css";
import s from "./ConversationGuide.module.css";

type Props={
 task:WorkspaceTask; language:OutreachLanguage; example:ExampleId; onSelect:(id:ExampleId)=>void;
 onLocal?:()=>void; onDraft?:()=>void; onEmail?:()=>void; onCalendar?:()=>void; onPause?:()=>void; onStop?:()=>void;
 pending:boolean; paused:boolean; connected:boolean; restricted?:boolean; stopRef?:Ref<()=>void>;
};
export function ConversationGuide({task,language,example,onSelect,onLocal,onDraft,onEmail,onCalendar,onPause,onStop,pending,paused,connected,restricted,stopRef}:Props){
 const dialog=useRef<HTMLDialogElement>(null),heading=useId();
 const [response,setResponse]=useState<BuyerReply|"">("");
 const [confirmed,setConfirmed]=useState(false);
 const [status,setStatus]=useState("");
 const reply=response?liveResponse(task,language,example,response):null;
 const sample=sampleText(task.owner,example,language,task.country),dir=language==="ar"?"rtl":"ltr";
 const stop=response==="stop"||response==="declined";
 useImperativeHandle(stopRef,()=>()=>{
   if(!onStop||pending)return;
   setStatus("");setConfirmed(false);setResponse("stop");dialog.current?.showModal();
 },[onStop,pending]);
 const use=(action:()=>void)=>{dialog.current?.close();action();};
 async function copy(text:string,kind:string){
   if(paused||pending||stop||!text)return;
   try{await navigator.clipboard.writeText(text);setStatus(kind+" copied. Nothing sent.");}
   catch{setStatus("Select the text to copy it.");}
 }
 return <>
  {!restricted&&<button className={ui.secondary} type="button" disabled={pending} aria-haspopup="dialog" onClick={()=>{
   setStatus("");setConfirmed(false);dialog.current?.showModal();
  }}><MessagesSquare size={16} aria-hidden/>Talk track</button>}
  <dialog ref={dialog} className={s.dialog} aria-labelledby={heading}>
    <header><div><small>{task.owner==="daniel"?"Evalufy":"Talentera"} · {language==="ar"?"Arabic":"English"}</small>
      <h2 id={heading}>Conversation guide</h2></div>
      <button className={ui.light} type="button" onClick={()=>dialog.current?.close()} aria-label="Close guide"><X size={18}/></button>
    </header>
    <div className={s.content}>
     {!restricted&&<div>
      <strong>What did they say?</strong>
      <div className={s.choices} role="group" aria-label="Buyer response">
        {responses.map(([key,label])=><button key={key} type="button" data-response={key} aria-pressed={response===key}
         onClick={()=>{setStatus("");setConfirmed(false);setResponse(key===response?"":key)}}>{label}</button>)}
      </div>
     </div>}
     {reply&&(!restricted||response==="stop")&&<div className={stop?s.stop:s.reply}>
      {reply.line&&!(response==="referral"&&confirmed)&&<p dir={dir} lang={language} aria-label="Suggested reply">{reply.line}</p>}
      <strong>{response==="referral"&&confirmed?"Copy only the example they requested.":reply.next}</strong>
      {response==="referral"&&!paused&&<>
        <label className={s.check}><input type="checkbox" checked={confirmed} disabled={pending} onChange={e=>{setConfirmed(e.target.checked);setStatus("")}}/>
         They agreed to forward a short description.</label>
        {confirmed&&<>
         <p aria-label="Line to forward" dir={dir} lang={language}>{forwardLine(task,example,language)}</p>
         <button type="button" className={ui.secondary} disabled={pending}
          onClick={()=>copy(forwardLine(task,example,language),"Line")}><Copy size={15} aria-hidden/>Copy line to forward</button>
        </>}
      </>}
      {response==="interested"&&onCalendar&&<button type="button" className={ui.primary} onClick={()=>use(onCalendar)}>
        <CalendarDays size={16} aria-hidden/>Open scheduler</button>}
      {response==="stop"&&onStop&&<>
       <label className={s.check}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        This person explicitly asked for no further contact on any channel. Block their workspace tasks across the team.</label>
       <button type="button" className={ui.secondary} disabled={!confirmed||pending} onClick={()=>use(onStop)}>Stop outreach for this contact</button>
      </>}
      {(stop||response==="answered")&&onPause&&!(response==="stop"&&onStop)&&<button className={ui.secondary} type="button" onClick={()=>use(onPause)}>Pause this contact</button>}
     </div>}
     {!paused&&!restricted&&(response==="process"||response==="need")&&<details>
       <summary>Rehearse a specific reply</summary>
       <ReplyCoach key={response+"-"+example+"-"+language} owner={task.owner} country={task.country}
        signal={response} language={language} example={example} busy={pending}/>
     </details>}
     {!reply&&!restricted&&<small>{connected?"A connected call does not confirm interest. Choose their response to rehearse the next step.":"Choose a reply or try an example. Selecting a response here never logs an activity."}</small>}
     {!restricted&&(response===""||reply?.canShare||response==="interested"||response==="need"||response==="referral")&&<>
      <label>Work example
       <select value={example} onChange={e=>{setStatus("");setConfirmed(false);onSelect(e.target.value as ExampleId)}}>
        {caseOptions.map(({id,label})=><option key={id} value={id}>{label}</option>)}
       </select>
      </label>
      {response!=="referral"&&response!=="need"&&<div className={s.sample}>
       <div className={s.line}><strong>{task.owner==="daniel"?"Compare two answers":"Interview handover"}</strong><small>Illustration · no AI credits</small></div>
       <p lang={language} dir={dir}>{sample}</p>
      </div>}
      {paused?<small>Outreach paused. Review the reply before resuming any contact.</small>:
       <div className={s.actions}>
        {reply?.canShare&&<>
         <button className={ui.secondary} type="button" disabled={pending} onClick={()=>copy(sample,"Example")}><Copy size={15} aria-hidden/>Copy example</button>
         {onEmail&&<button className={ui.primary} type="button" onClick={()=>use(onEmail)}>Use in email</button>}
        </>}
        {!response&&onLocal&&<button type="button" className={ui.secondary} onClick={()=>use(onLocal)}>Use local drafts · free</button>}
        {!response&&onDraft&&<button type="button" className={ui.secondary} onClick={()=>use(onDraft)}><Sparkles size={15} aria-hidden/>Draft this case</button>}
       </div>}
      <small>{!response&&onDraft?"Draft this case uses one AI request for all channels and skips news. ":""}Use this as a hypothetical example. It does not establish a vacancy or a customer reference.</small>
     </>}
     <div role="status">{status}</div>
    </div>
  </dialog>
 </>;
}
