"use client";
import {useEffect,useEffectEvent,useRef,useState} from "react";
import { supportsTaskCall } from "@/lib/workspace-call-source";
import {recordedCalls} from "@/lib/trial-sequence";
import {hasTaskContact} from "@/lib/work-contact";
import {privateBriefText} from "@/lib/private-brief";
import {CheckCircle2,BookCheck,Copy} from "lucide-react";
import type {Channel} from "@/lib/outreach-copy";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {hiringBrief} from "@/lib/recruiting-brief";
import {isTrigger,triggerLabels} from "@/lib/trigger-snapshot";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import ui from "./WorkspaceTools.module.css";
import s from "./WorkspaceLog.module.css";
import type {CommentState} from "./CallComment";

const names={whatsapp:"WhatsApp",linkedin:"LinkedIn",call:"call"};
type InternalComment={text:string;change:(text:string)=>void;retry:boolean;partial:()=>void};
const presets=["Profile sent","Brochure sent","Pricing shared","Meeting requested","Waiting for reply","Follow up later","Not interested"];
function WhatsAppComment({note,disabled}:{note:InternalComment;disabled:boolean}){
  const lines=note.text.split("\n");
  return <div className={s.internalNote}>
    <label className={s.comment}>
      <span>Internal comment <small>Optional · HubSpot only</small></span>
      <textarea aria-label="Internal comment" dir="auto" maxLength={1000} value={note.text}
        placeholder="What did you share or agree on?" rows={2} readOnly={note.retry}
        disabled={disabled} onChange={event=>note.change(event.target.value)}/>
    </label>
    {!note.retry&&<div role="group" aria-label="Quick comments" className={ui.categories}>
      {presets.map(text=>{
        const picked=lines.includes(text);
        const next=picked?lines.filter(line=>line!==text).join("\n")
          :note.text+(note.text&&!note.text.endsWith("\n")?"\n":"")+text;
        return <button type="button" key={text} aria-pressed={picked} disabled={disabled||next.length>1000}
          onClick={()=>note.change(next)}>{text}</button>;
      })}
    </div>}
    {note.text.length>850&&<small>{1000-note.text.length} characters left</small>}
  </div>;
}
export function WorkspaceLog({task,channel,body,consent,disabled,lock,logged,mark,managerMode,dialedAt=0,handoff,expiresAt,cancel,reviewing=false,copyFailed,comment,internalComment}:{
  comment?:CommentState;
  internalComment?:InternalComment;
  task:WorkspaceTask;channel:Exclude<Channel,"email">;body:string;consent:boolean;
  managerMode?:ManagerMode;dialedAt?:number;handoff?:string;expiresAt?:number;cancel?:()=>void;reviewing?:boolean;copyFailed?:boolean;
  disabled:boolean;lock:(pending:boolean)=>void;logged:boolean;mark:(outcome?:string,reused?:boolean,commentSaved?:boolean)=>void;
}){
  const [outcome,choose]=useState(""),[error,report]=useState("");
  const [used,selectHook]=useState("");
  const hooks=channel==="call" ? hiringBrief(task)?.hooks.filter(isTrigger) : undefined;
  const pending=useRef(false);
  const [sentText,editSent]=useState(body);
  const review=useRef<HTMLDetailsElement>(null);
  const [copyState,setCopyState]=useState(copyFailed?"failed":copyFailed===false?"copied":"");
  const call=channel==="call";
  const simulate=managerMode==="simulate";
  const reconcile=call&&!simulate&&!logged&&!!dialedAt&&hasTaskContact(task);
  const [sync,setSync]=useState<"waiting"|"checking"|"pending"|"unknown">("waiting");
  const [provider,setProvider]=useState("");
  const [retry,recheck]=useState(0);
  const matched=useEffectEvent((outcome?:string,activityId?:string)=>{
    comment?.matched(activityId);
    mark(outcome);
  });
  useEffect(()=>{
    if(!reconcile)return;
    const controller=new AbortController();
    const {signal}=controller;
    let checking=false;
    async function check(){
      if(checking||signal.aborted||pending.current)return;
      checking=true;
      setSync("checking");
      try{
        const response=await fetch("/api/workspace/call?taskId="+encodeURIComponent(task.id),{
          method:"GET",cache:"no-store",headers:repHeaders(task.owner,managerMode),signal,
        });
        const result=await response.json();
        if(signal.aborted)return;
        if(response.ok && ["connected","no_answer","busy","voicemail","wrong_number"].includes(result.outcome)){
          setProvider(result.outcome==="no_answer"?"No answer":result.outcome==="busy"?"Busy":result.outcome==="wrong_number"?"Wrong number":result.outcome==="voicemail"?"Voicemail":"Connected");
          choose(previous=>previous||result.outcome);
        }
        if(response.ok&&result.status==="logged")matched(result.outcome,result.activityId);
        else setSync(response.ok&&result.status==="pending"?"pending":"unknown");
      }catch{if(!signal.aborted)setSync("unknown");}
      finally{checking=false;}
    }
    // Bounded checks while this task is open. Never post an inferred
    // outcome, automatically re-dial, or poll the contact's entire history indefinitely.
    const age=Date.now()-dialedAt;
    const delays=[12_000,60_000,180_000,660_000].filter(at=>at>age).map(at=>at-age);
    if(retry||age>=12_000)delays.unshift(0);
    const timers=delays.map(delay=>window.setTimeout(check,delay));
    return ()=>{controller.abort();timers.forEach(timer=>window.clearTimeout(timer));};
  },[reconcile,dialedAt,task.id,task.owner,managerMode,retry]);
  if(!hasTaskContact(task)||(call&&(!supportsTaskCall(task)||!task.phone)))return null;
  if(logged)return <div className={s.box} role="status"><CheckCircle2 size={16}/> {call?"Call":names[channel]} {simulate?"log simulated. HubSpot is unchanged.":"logged in HubSpot"}{call&&provider&&<strong> · Maqsam · {provider}</strong>}</div>;
  const internal=!call&&privateBriefText(sentText);
  const note=channel==="whatsapp"&&!simulate&&handoff?internalComment:undefined;
  const commentText=note?.text.trim();
  const callOpening=call&&outcome==="connected"&&isTrigger(used)&&hooks?.includes(used)?used:undefined;
  const ready=call?!!outcome&&sync!=="checking":(simulate||!!handoff)&&!internal&&!!sentText.trim()&&sentText.length<=5000&&(channel!=="whatsapp"||consent);
  async function copyLinkedIn(){
    if(!ready||disabled||pending.current||!expiresAt||expiresAt<=Date.now())return;
    try{
      await navigator.clipboard.writeText(sentText);
      setCopyState("copied");
    }catch{
      if(review.current)review.current.open=true;
      setCopyState("failed");
    }
  }
  async function submit(){
    if(pending.current||disabled||!ready)return;
    if(simulate){if(call)comment?.finish();mark(outcome);return;}
    if(!call&&(!expiresAt||expiresAt<=Date.now())){report("Confirmation expired. Check the conversation and HubSpot timeline before continuing.");return;}
    pending.current=true;
    lock(true);report("");
    const previous=recordedCalls(task.trials);
    const payload={taskId:task.id,companyId:task.companyId,contactId:task.contactId,channel,confirm:true,
      ...(call?{outcome,...(comment?.dirty?{comment:comment.text.trim()}:{}),...(previous?{attempt:previous+1}:{})}:{body:sentText,consent,handoff}),
      ...(commentText?{internalComment:commentText}:{})};
    try{
      const r=await fetch("/api/workspace/activity",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,managerMode),
        ...(callOpening?{"x-workspace-call-trigger":callOpening}:{})},body:JSON.stringify(payload)});
      const data=await r.json();
      if(commentText&&data.logged===true&&data.commentSaved!==true){
        note?.partial();
        report(data.error||"WhatsApp logged. Retry the internal comment without resending.");
      }
      else if(r.ok&&data.logged===true){
        if(call)comment?.finish();
        mark(outcome,data.reused,!!commentText&&data.commentSaved===true);
      }
      else report(data.error||"Check the HubSpot timeline. Logging was not confirmed.");
    }catch{report("Connection interrupted. Check the HubSpot timeline before retrying.")}
    finally{pending.current=false;lock(false)}
  }
  return <div className={s.box}>
    {reconcile&&<div className={ui.row}>
      {provider&&<strong>Maqsam · {provider}</strong>}
      <small role="status">{sync==="checking"?"Checking HubSpot…":sync==="unknown"?"Could not verify the call. Review the contact timeline.":
        sync==="pending"?"No matching HubSpot call yet.":"Watching HubSpot for this call."}</small>
      <button className={ui.light} type="button" disabled={disabled||sync==="checking"} onClick={()=>recheck(n=>n+1)}>Check HubSpot</button>
    </div>}
    {channel==="linkedin"&&!simulate&&handoff&&<div className={ui.row}>
      <button className={ui.light} type="button" disabled={!ready||disabled} onClick={copyLinkedIn}>
        <Copy size={16} aria-hidden/> Copy LinkedIn text
      </button>
      {copyState==="copied"&&<small role="status">Text copied. Paste it in LinkedIn.</small>}
      {copyState==="failed"&&<small role="alert" className={ui.warning}>Couldn’t copy. Select and copy the text below.</small>}
    </div>}
    {note&&<WhatsAppComment note={note} disabled={disabled}/>}
    <div className={ui.row}>
      {call?<label>Call outcome
        <select aria-label="Call outcome" disabled={disabled} value={outcome} onChange={e=>choose(e.target.value)}>
          <option value="">Select outcome</option><option value="connected">Connected</option>
          <option value="no_answer">No answer</option><option value="busy">Busy</option>
          <option value="voicemail">Left voicemail</option><option value="wrong_number">Wrong number</option>
        </select></label>:!note?.retry&&<strong>{simulate?names[channel]+" activity":"Did you send this to "+(task.firstName||task.company)+" on "+names[channel]+"?"}</strong>}
      {call&&outcome==="connected"&&!!hooks?.length&&<label>Opening used
        <select aria-label="Call opening used" value={used} disabled={disabled} onChange={e=>selectHook(e.target.value)}>
          <option value="">Other or unknown</option>
          {hooks.map(k=><option key={k} value={k}>{triggerLabels[k]}</option>)}
        </select></label>}
      <button className={call||simulate?ui.secondary:ui.primary} type="button" disabled={!ready||disabled} onClick={submit}><BookCheck size={16} aria-hidden/>
        {note?.retry?"Retry saving comment":simulate?"Simulate "+names[channel]+" log":"Log "+names[channel]+" in HubSpot"}
      </button>
      {!call&&!simulate&&!note?.retry&&<button type="button" className={ui.light} disabled={disabled} onClick={cancel}>Not sent</button>}
    </div>
    {!call&&!simulate&&<details ref={review} open={reviewing||undefined}><summary>{note?.retry?"Review logged text":"Review or edit the sent text"}</summary>
      <textarea aria-label="Sent text" value={sentText} disabled={disabled} readOnly={note?.retry} maxLength={5000} rows={4}
        dir="auto" onChange={event=>{editSent(event.target.value);setCopyState("")}}/>
    </details>}
    {!note?.retry&&<small>{simulate?"Practice only. No activity will be saved to HubSpot.":call?"After the call, log the outcome only if Maqsam hasn’t logged it.":"If you edited the message, update the text here before logging it. The task stays open."}</small>}
    {internal&&<p role="alert" className={ui.warning}>Remove the private sales brief. Include only what you actually sent.</p>}
    {error&&<p className={ui.warning} role="alert">{error}</p>}
  </div>;
}
