"use client";

import {useEffect,useState} from "react";
import {Copy,Clock3,LockKeyhole} from "lucide-react";
import {canPropose,timeProposal,salesBrief,salesChecks,type BuyerTopic,type WindowChoice,type ProposalCheck} from "@/lib/meeting-prep";
import {invitationHeld} from "@/lib/reply-options";
import {marketZone} from "@/lib/market-time";
import type {OutreachLanguage} from "@/lib/outreach-copy";
import ui from "./WorkspaceTools.module.css";
import styles from "./MeetingPreparation.module.css";

function CopyText({value,label,allowed}:{
  value:string;label:string;allowed?:()=>boolean;
}){
 const [message,setMessage]=useState("");
 return <div className={styles.copy}>
   <button type="button" className={ui.secondary} onClick={async()=>{
     if(allowed&&!allowed()){setMessage("Please check availability again.");return}
     try{await navigator.clipboard.writeText(value);setMessage("Copied. Nothing sent.")}
     catch{setMessage("Select the text above to copy it.")}
   }}><Copy size={15}/>{label}</button>
   <small aria-live="polite">{message}</small>
 </div>;
}

export function TimeProposal({topic,slot,bookZone,state}:{
 topic:BuyerTopic; slot:WindowChoice; bookZone:string; state:ProposalCheck;
}){
 const [language,setLanguage]=useState<OutreachLanguage>(topic.language);
 const [bookingClock,setBookingClock]=useState(false);
 const [now,refresh]=useState(()=>Date.now());
 const when=timeProposal(topic,slot,bookZone,language,bookingClock);
 const zone=marketZone(topic.country);
 useEffect(()=>{
   const id=window.setInterval(()=>refresh(Date.now()),15000);
   return ()=>window.clearInterval(id);
 },[]);
 if(!when||!state.check||state.check.status!=="available"||state.check.previousInvitation||state.simulate||!state.paired||!state.allowed||invitationHeld(state.reply))return null;
 const gate={...state,start:when.start};
 if(!canPropose(gate,now)){
   return !state.busy&&(now-state.checkedAt>=300_000||when.start<=now)?
    <small>Check a future time again to make a new proposal.</small>:null;
 }
 return <details className={styles.box}>
  <summary><span><Clock3 size={16} aria-hidden/>Propose this time</span><small>No reservation</small></summary>
  <div className={styles.inside}>
    <small>Confirm their time zone and wait for agreement before sending any invitation. {state.check.hostOnly?"Only the sales host’s two calendars were checked.":"Guest availability is unconfirmed."}</small>
    {when.clockHint&&<small className={styles.clockHint}>{when.clockHint} · Check with the buyer. This slot falls outside 08:00–18:00 in their market.</small>}
    <div className={styles.toggles}>
     <div aria-label="Proposal language" role="group">
       {(["en","ar"] as const).map(l=><button key={l} aria-pressed={language===l} type="button" onClick={()=>setLanguage(l)}>{l==="ar"?"Arabic":"English"}</button>)}
     </div>
     {zone&&zone!==bookZone&&<div aria-label="Proposal clock" role="group">
       {([false,true] as const).map(primary=><button type="button" key={String(primary)} aria-pressed={bookingClock===primary} onClick={()=>setBookingClock(primary)}>
         {(primary?bookZone:zone).split("/").at(-1)}
       </button>)}
     </div>}
    </div>
    <p className={styles.line} lang={language} dir={language==="ar"?"rtl":"ltr"} aria-label="Time proposal">{when.line}</p>
    <CopyText key={when.line} value={when.line} label="Copy time proposal" allowed={()=>canPropose(gate,Date.now())}/>
  </div>
 </details>;
}

export function PrivateBrief({topic,host}:{topic:BuyerTopic;host:string}){
 const [check,choose]=useState("");
 const brief=salesBrief(topic,host,check);
 return <details className={styles.box}>
   <summary><span><LockKeyhole size={16} aria-hidden/>Private sales brief</span><small>Outside the invitation</small></summary>
   <div className={styles.inside}>
     <small>Check this illustration with Sales. Leave it out of the guest agenda. Change the example in Talk track.</small>
     {topic.evidence?.value!=="declined"&&<label className={styles.followup}>
       <span>Question for Sales</span>
       <select aria-label="Question for Sales" value={check} onChange={e=>choose(e.currentTarget.value)}>
         <option value="">Use the example question</option>
         {salesChecks.map(([key,label])=><option key={key} value={key}>{label}</option>)}
       </select>
       <small>Use only if it came up. Sales can check what the buyer meant.</small>
     </label>}
     <p className={styles.line} dir="ltr">{brief}</p>
     <CopyText key={brief} value={brief} label="Copy private brief"/>
   </div>
 </details>;
}
