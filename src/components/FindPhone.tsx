"use client";
import {useEffect,useEffectEvent,useRef,useState} from "react";
import {CheckCircle2,Copy,ExternalLink,PhoneCall,Search,X} from "lucide-react";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import {isNumberOwner} from "@/lib/workspace-numbers";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import {personProfile,phonePrice,type PhoneAnswer,type ProfileDetails} from "@/lib/phone-lookup";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import ui from "./WorkspaceTools.module.css";
import s from "./PhoneCredits.module.css";

type Props={task:WorkspaceTask;mode?:ManagerMode;disabled:boolean;lock:(busy:boolean)=>void;onVerifiedPhone?:(number:string)=>void};
type Action="check"|"find"|"poll"|"create"|"fill";
const blank={firstName:"",lastName:"",title:""};
const busyText={check:"Checking HubSpot and saved results…",find:"Starting one phone lookup…",
  poll:"Checking the same lookup…",create:"Creating and checking the contact…",fill:"Saving and checking the phone…"};

export function FindPhone(props:Props){
  const {task,mode}=props;
  if(mode==="simulate"||!isNumberOwner(task.owner)||!task.ats?.linked||task.doNotContact||task.ownershipConflict||
     !task.companyId||!task.contactId)return null;
  return <ProfileLookup key={[task.owner,task.id,task.contactId,task.companyId,task.linkedin,mode].join("/")} {...props}/>;
}

function ProfileLookup({task,mode,disabled,lock,onVerifiedPhone}:Props){
  const dialog=useRef<HTMLDialogElement>(null),posting=useRef(false);
  const rep=SDR_OWNERS[task.owner].shortName;
  const [open,display]=useState(false);
  const [input,edit]=useState(personProfile(task.linkedin));
  const profile=personProfile(input);
  const [busy,working]=useState<Action>();
  const [error,warn]=useState(""),[copied,setCopied]=useState(false);
  const [person,setPerson]=useState<ProfileDetails>(blank);
  const [answer,show]=useState<PhoneAnswer>();
  const [polls,count]=useState(0);
  const confirmed=answer?.status==="created"||answer?.status==="updated"||answer?.status==="existing";
  async function request(action:Action){
    if(!profile||posting.current||disabled)return;
    posting.current=true;working(action);lock(true);warn("");setCopied(false);
    const base={action,taskId:task.id,companyId:task.companyId,contactId:task.contactId,profile};
    const body=action==="create"?{...base,lookupId:answer?.lookupId,confirm:true,...person}:
      action==="fill"?{...base,lookupId:answer?.lookupId,confirm:true,existingId:answer?.contactId}:
      action==="find"?{...base,confirmCost:phonePrice}:base;
    try{
      const res=await fetch("/api/workspace/phones",{method:"POST",headers:{"Content-Type":"application/json",...repHeaders(task.owner,mode)},
        cache:"no-store",redirect:"error",signal:AbortSignal.timeout(55_000),body:JSON.stringify(body)});
      const data=await res.json();
      if(!res.ok||!data.budget||data.profile!==profile){
        if(action!=="poll")show(undefined);
        warn(data.error||"Could not check this profile. Check HubSpot and saved results again.");return;
      }
      show(data);count(n=>action==="poll"?n+1:0);
      if(data.person)setPerson(data.person);
      else if(data.status==="found"||data.status==="ready")setPerson(blank);
    }catch{
      if(action!=="poll")show(undefined);
      warn("Connection interrupted. Check the saved result before trying another lookup.");
    }finally{posting.current=false;working(undefined);lock(false);}
  }
  const poll=useEffectEvent(()=>{void request("poll");});
  useEffect(()=>{
    if(!open||busy||answer?.status!=="pending"||polls>=5||error)return;
    const timer=window.setTimeout(poll,[2000,3500,5500,8500,12000][polls]);
    return ()=>window.clearTimeout(timer);
  },[open,answer?.status,polls,busy,error]);
  function reset(value:string){edit(value);show(undefined);warn("");setPerson(blank);setCopied(false);count(0);}
  const budget=answer?.budget;
  const start=()=>{
    display(true);dialog.current?.showModal();
    if(profile&&!answer)void request("check");
  };
  const canBuy=budget?.enabled&&budget.remaining>=phonePrice;
  return <div className={s.launch}>
    <button type="button" className={ui.secondary} disabled={disabled} onClick={start}>
      <Search size={15} aria-hidden/>Find phone from LinkedIn
    </button>
    {budget&&<small>{budget.remaining} / {budget.limit} credits left today</small>}
    <dialog className={ui.dialog+" "+s.modal} aria-label="Find phone from LinkedIn" ref={dialog}
      onCancel={event=>{if(posting.current)event.preventDefault();}} onClose={()=>{
        display(false);
        // A lookup may return a colleague. Only a confirmed phone for this
        // exact CRM contact can return to the open call, never a raw result.
        if(answer?.phone && answer.contactId===task.contactId &&
          (answer.status==="existing" || answer.status==="updated"))onVerifiedPhone?.(answer.phone);
      }}>
      <div className={ui.card+" "+s.panel}>
        <div className={ui.row}><h2>Find phone from LinkedIn</h2>
          <button type="button" aria-label="Close phone lookup" disabled={!!busy} onClick={()=>dialog.current?.close()}><X size={18} aria-hidden/></button>
        </div>
        <div className={s.note}>
          <strong dir="auto">{task.company}</strong>
          <small>SDR · {rep} · Use a profile from this company only.</small>
          {budget&&<div className={ui.row}><strong>{budget.remaining} / {budget.limit} credits left today</strong>
            <small>{budget.used} used · {budget.reserved} reserved</small></div>}
        </div>
        <label>LinkedIn profile URL
          <input type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={640} disabled={!!busy}
            value={input} placeholder="https://www.linkedin.com/in/…" onChange={e=>reset(e.target.value)}
            onKeyDown={event=>{if(event.key==="Enter"&&!answer){event.preventDefault();void request("check");}}}/>
        </label>
        {input&&!profile&&<small className={ui.warning}>Use a public person profile with /in/ in the link.</small>}
        {!answer&&!busy&&<><button type="button" className={ui.secondary} disabled={!profile} onClick={()=>request("check")}>
          <Search size={16} aria-hidden/>Check saved results · Free</button>
          <small>Checks HubSpot and previous lookups before spending credits.</small></>}
        {answer?.status==="ready"&&!busy&&<>
          {answer.person&&<strong dir="auto">{answer.person.firstName} {answer.person.lastName} · {answer.person.title}</strong>}
          <small>No usable phone on file. A new lookup shares this profile URL with lemlist. Only a returned number costs credits.</small>
          {canBuy?<button type="button" className={ui.primary} onClick={()=>request("find")}>
            <PhoneCall size={16} aria-hidden/>Find phone · {phonePrice} credits</button>:
            <small className={ui.warning}>{budget?.enabled?"Daily limit reached. Check another saved result or return tomorrow.":"Paid lookups are off. Ask Abdullah to check lemlist."}</small>}
        </>}
        {answer?.status==="pending"&&!busy&&<>
          <p role="status">Checking lemlist · 20 credits reserved. You can close this window and check the same link later.</p>
          <button type="button" className={ui.secondary} onClick={()=>request("poll")}>Check progress · Free</button>
        </>}
        {answer?.status==="empty"&&<p role="status">No phone found. No credits used. This result is saved for seven days.</p>}
        {answer?.status==="review"&&<p role="alert" className={ui.warning}>The provider did not confirm the lookup. Credits remain reserved. Ask Abdullah to check lemlist history.</p>}
        {answer?.phone&&<div className={s.answer}>
          <strong className={s.status}><CheckCircle2 size={16} aria-hidden/>
            {answer.status==="existing"?"Already in HubSpot · Free":answer.status==="created"?"Contact created in HubSpot":
              answer.status==="updated"?"Phone saved in HubSpot":answer.cached?"Saved lemlist result · Free":"Phone found by lemlist"}</strong>
          {answer.person&&<span dir="auto">{[answer.person.firstName,answer.person.lastName,answer.person.title].filter(Boolean).join(" ")}</span>}
          <div className={ui.row}>
            <bdi dir="ltr" className={s.number}>{answer.phone}</bdi>
            <button type="button" className={ui.secondary} onClick={async()=>{
              try{await navigator.clipboard.writeText(answer.phone!);setCopied(true);}catch{warn("Select and copy the number manually.");}
            }}><Copy size={15} aria-hidden/>{copied?"Copied":"Copy number"}</button>
          </div>
          {answer.contactUrl&&<a href={answer.contactUrl} target="_blank" rel="noreferrer">View in HubSpot <ExternalLink size={15} aria-hidden/></a>}
          {answer.warning&&<small className={ui.warning}>{answer.warning}</small>}
        </div>}
        {answer?.status==="found"&&!answer.contactId&&<>
          <div className={ui.row}><strong>Review the new contact</strong>
            <a href={profile} target="_blank" rel="noreferrer">Check profile <ExternalLink size={14} aria-hidden/></a></div>
          <div className={s.person}>
            {(["firstName","lastName","title"] as const).map(k=><label key={k} className={k==="title"?s.full:undefined}>
              {k==="firstName"?"First name":k==="lastName"?"Last name":"Job title (optional)"}
              <input autoComplete="off" disabled={!!busy} dir="auto" maxLength={k==="title"?120:80}
                value={person[k]} onChange={e=>setPerson({...person,[k]:e.target.value})}/>
            </label>)}
          </div>
          <small>Confirm this person works at {task.company}. The contact will be linked to this company and assigned to {rep}. Existing tasks stay unchanged.</small>
          <button type="button" className={ui.primary} disabled={!!busy||!person.firstName.trim()||!person.lastName.trim()} onClick={()=>request("create")}>Create contact in HubSpot</button>
        </>}
        {answer?.status==="found"&&answer.canFill&&<button type="button" className={ui.primary} disabled={!!busy}
          onClick={()=>request("fill")}>Add missing phone to existing contact</button>}
        {busy&&<small role="status">{busyText[busy]}</small>}
        {error&&<p className={ui.warning} role="alert">{error}</p>}
        {answer&&!busy&&<div className={ui.row}>
          <button type="button" className={ui.light} onClick={()=>reset("")}>Use another profile</button>
          <button type="button" className={confirmed?ui.primary:ui.secondary} onClick={()=>dialog.current?.close()}>Back to task</button>
        </div>}
      </div>
    </dialog>
  </div>;
}
