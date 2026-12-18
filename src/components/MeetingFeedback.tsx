"use client";
import {useState} from "react";
import {ExternalLink} from "lucide-react";
import type {MeetingReview, MeetingSummary} from "@/lib/meeting-feedback";
import ui from "./WorkspaceTools.module.css";
import s from "./HookPerformance.module.css";

const labels={pending:"Awaiting feedback",qualified:"Qualified",no_fit:"Not a fit",
 no_need:"No confirmed need",timing:"Timing",no_next_step:"No next step"};
const outcomes={held:"Held",changed:"Canceled or moved",noShows:"No-show",upcoming:"Upcoming"};
const date=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Riyadh",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
const url="/api/workspace/meeting-reviews";

function FeedbackRow({row,busy,save}:{row:MeetingReview;busy:boolean;
 save:(item:MeetingReview,v:MeetingReview["decision"])=>void}){
 const [choice,choose]=useState(row.decision);
 const [confirm,check]=useState(false);
 return <div className={s.reviewRow}>
  <div>
   <strong dir="auto">{row.company}</strong>
   <small>{row.owner==="daniel"?"Daniel · Evalufy":"Marita · Talentera"} · {row.operator==="manager"?"Booked by manager":row.operator==="rep"?"Booked by SDR":"Booker unknown"} · {row.host} · End {date.format(row.end)} Riyadh</small>
   {row.contactUrl&&<a href={row.contactUrl} target="_blank" rel="noreferrer">Check contact <ExternalLink size={12} aria-hidden/></a>}
  </div>
  <strong>{outcomes[row.status]}</strong>
  {row.status==="held"&&<div>
   <label>Sales outcome
    <select value={choice} disabled={busy} onChange={e=>{choose(e.target.value as typeof choice);check(false)}}>
     {Object.entries(labels).map(([key,label])=><option value={key} key={key}>{label}</option>)}
    </select>
   </label>
   {choice!==row.decision&&<>
    <label className={s.confirm}>
     <input type="checkbox" disabled={busy} checked={confirm} onChange={e=>check(e.target.checked)}/>
     {choice==="qualified"?"Sales confirmed fit, a need and an agreed next step.":choice==="pending"?
       "Return this to pending review.":"I confirmed this outcome with sales."}
    </label>
    <button type="button" disabled={!confirm||busy} className={ui.primary} onClick={()=>save(row,choice)}>Save feedback</button>
   </>}
  </div>}
 </div>;
}

export function MeetingFeedback({onSaved}:{onSaved:()=>void}){
 const [report,set]=useState<MeetingSummary>();
 const [busy,lock]=useState(false),[error,warn]=useState(""),[filter,select]=useState("all");
 async function refresh(item?:MeetingReview,decision?:MeetingReview["decision"]){
  if(busy)return;
  lock(true);warn("");
  let saved=false;
  try{
   if(item&&decision){
    const {key,end,revision}=item;
    const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({key,end,revision,decision,confirm:true})});
    if(!r.ok||!(await r.json()).ok)throw Error();
    saved=true;onSaved();
   }
   const r=await fetch(url,{cache:"no-store"});
   if(!r.ok)throw Error();
   const data=await r.json();
   if(!Array.isArray(data.rows)||!Number.isInteger(data.unverified))throw Error();
   set(data);
  }catch{
   set(undefined);
   warn(saved?"Feedback was saved. Reload to check the updated list.":item?
     "The latest meeting or feedback could not be confirmed. Refresh before trying again.":"Sales feedback is unavailable. Try again.");
  }finally{lock(false)}
 }
 const all=report?.rows||[];
 const held=all.filter(x=>x.status==="held"),pending=held.filter(x=>x.decision==="pending");
 const rows=filter==="pending"?pending:filter==="noShows"?all.filter(x=>x.status==="noShows"):all;
 return <section aria-label="Sales feedback" className={s.feedback}>
  <div className={ui.row}>
   <b>Workspace meetings · upcoming and last 30 days</b>
   <button type="button" className={ui.secondary} disabled={busy} onClick={()=>void refresh()}>{report?"Refresh sales feedback":"Review sales feedback"}</button>
  </div>
  {busy&&<small role="status">Checking the meeting and sales feedback…</small>}
  {error&&<p className={s.note} role="alert">{error}</p>}
  {report&&<>
    <small>Daniel and Marita · all new task bookings, including those without a tracked message. Through 30 days after the invited end time. Older receipts fall back to the booking date. Independent of the message filters above. Feedback stays in this workspace. No CRM, calendar or task changes.</small>
    <div className={ui.row}>
     <strong>{held.length} held · {held.filter(x=>x.decision==="qualified").length} qualified · {pending.length} awaiting feedback · {report.unverified} to check</strong>
     <select aria-label="Filter sales feedback" value={filter} onChange={e=>select(e.target.value)}>
      <option value="all">All verified bookings</option><option value="pending">Awaiting feedback</option><option value="noShows">No-shows</option>
     </select>
    </div>
    {report.unverified>0&&<small>Unverified meetings have missing, changed or unavailable records. Check their host, guest, time and outcome.</small>}
    {rows.length?<div className={s.reviews}>{rows.map(row=><FeedbackRow row={row} key={[row.key,row.revision,row.end,row.status].join("-")}
      busy={busy} save={refresh}/>)}</div>:<small>No verified bookings in this view.</small>}
  </>}
 </section>
}
