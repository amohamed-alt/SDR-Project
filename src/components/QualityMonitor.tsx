"use client";

import {useState} from "react";
import {ArrowUpRight,Clipboard,RefreshCw,ScanSearch} from "lucide-react";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import type {EmailCheck} from "@/lib/workspace-email-log";
import type {QualityReport,QualityRow} from "@/lib/quality-monitor";
import {CallReview,reviewBadge} from "./CallReview";
import {reviewSummary,type ReviewEntry} from "@/lib/quality-rubric";
import ui from "./WorkspaceTools.module.css";
import s from "./QualityMonitor.module.css";

const stamp=(at:number)=>new Date(at).toLocaleString("en-GB",{timeZone:"Asia/Riyadh",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
const endpoint="/api/workspace/quality?days=";
const channels={gmail:"Gmail",whatsapp:"WhatsApp",linkedin:"LinkedIn"};
const sync={logged:"Confirmed",probable:"Probable match",review:"Needs review · same-day log",missing:"No CRM match",
  ambiguous:"Needs review · conflicting matches",pending:"Awaiting sync",unknown:"Needs review · incomplete data"};
// A provider pickup can be an IVR or voicemail. These are questions for
// the manager, never a change to either system's outcome or the score.
function outcomeQuestion(r:QualityRow){
  return r.sync==="logged"&&(!r.disposition||
    (r.answered&&["Busy","No answer"].includes(r.disposition))||
    (r.disposition==="Connected"&&!r.answered&&/^(?:no.answer|busy|failed|unanswered)$/i.test(r.status)));
}
function group(r:QualityRow){
  if(r.sync==="ambiguous")return 0;
  if(r.sync==="missing")return 1;
  if(r.sync==="review")return 2;
  if(r.sync==="unknown")return 3;
  if(outcomeQuestion(r))return 4;
  if(r.sync==="probable")return 5;
  return -1;
}
const groups=[["conflict","conflicts"],["without a CRM match"],["same-day log","same-day logs"],
  ["incomplete record","incomplete records"],["outcome to check","outcomes to check"],["probable"]];
const conflicts={
  "different-number":"Different number",
  "other-owner":"Other rep activity",
  "record-reused":"One record, several calls",
  "several-records":"Several records",
  "contact-conflict":"Different contacts",
};
function matchLabel(r:QualityRow){
  if(r.conflict&&Object.hasOwn(conflicts,r.conflict))return conflicts[r.conflict as keyof typeof conflicts];
  if(r.sync==="probable"&&r.match)return "Probable · "+(!r.match.destination?"No destination":r.match.via==="contact"?"Contact only":"Check direction");
  if(outcomeQuestion(r))return r.disposition?"Matched · Compare outcomes":"Matched · Check outcome";
  return sync[r.sync as keyof typeof sync];
}
const filters={
  all:["All calls",()=>true],
  gaps:["Sync review",r=>group(r)>=0],
  conflicts:["Conflicting evidence",r=>r.sync==="ambiguous"],
  outcomes:["Outcome to check",outcomeQuestion],
  pendingCoach:["Not reviewed",r=>!r.review],
  changed:["Evidence changed",r=>!!r.review?.changed],
  candidates:["Answered · not reviewed",r=>r.answered&&!r.review],
  critical:["Critical review",r=>r.review?.review?.kind==="observed"&&r.review.review.flag!=="none"],
  reviewed:["Scored by manager",r=>r.review?.review?.kind==="observed"],
  unscored:["Review without score",r=>!!r.review?.review&&r.review.review.kind!=="observed"],
  missing:["No CRM match",r=>r.sync==="missing"],
  probable:["Probable match",r=>r.sync==="probable"],
  check:["Needs review",r=>["review","unknown","ambiguous"].includes(r.sync)],
  unlinked:["No linked contact",r=>!r.contactUrl],
  negative:["Negative",r=>r.quality.negative],
  notes:["Notes & transcripts",r=>!!(r.quality.notes||r.quality.summary||r.quality.hasTranscript)],
  booked:["Later booking" ,r=>r.meeting==="booked"],
  none:["Answered · no booking",r=>r.answered&&r.meeting==="none"],
} satisfies Record<string,[string,(r:QualityRow)=>boolean]>;
type Filter=keyof typeof filters;

function Conversation({row,days}:{row:QualityRow;days:number}){
  const [detail,set]=useState<{text:string;summary:string;basis:string;truncated:boolean}>();
  const [guide,guideSet]=useState<{mode:string;focus:string;signals:{topic:string;line:number;prompt:string}[];practice?:string;example?:string}>();
  const [reviewing,reviewSet]=useState(false);
  async function review(){
    if(!detail?.text||reviewing)return;
    reviewSet(true);fail(false);
    try{
      const r=await fetch("/api/workspace/quality/practice",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:row.id,days,basis:detail.basis}),signal:AbortSignal.timeout(35000)});
      if(!r.ok)throw Error();
      guideSet(await r.json());
    }catch{fail(true)}finally{reviewSet(false)}
  }
  const [loading,busy]=useState(false),[error,fail]=useState(false);
  async function load(){
    busy(true);fail(false);
    try{
      const response=await fetch(endpoint+days+"&conversation="+row.id,{cache:"no-store",signal:AbortSignal.timeout(30_000)});
      if(!response.ok)throw Error();
      const result=await response.json();
      if((!result.text&&!result.summary)||(row.basis&&row.basis!==result.basis))throw Error();
      set(result);
    }catch{fail(true)}finally{busy(false)}
  }
  return <>
    {!detail&&<button className={ui.secondary} type="button" disabled={loading} onClick={load}>
      {loading?"Opening…":"Read Maqsam conversation"}</button>}
    {error&&<small role="alert">Conversation unavailable. Check the original Maqsam history.</small>}
    {detail?.text&&!guide&&<button type="button" className={ui.secondary} disabled={reviewing} onClick={review}>{reviewing?"Reviewing cues…":"Coach this call"}</button>}
    {guide&&<div className={s.conversation}>
      <strong>{guide.mode==="local"?"Transcript cues":guide.mode==="saved"?"Saved AI coaching":"AI coaching"}</strong>
      <small>Check the speaker and wording. Only topic labels go to the model. This does not score the rep or change CRM records.</small>
      {!guide.signals.length&&<p>No clear cues. Review the conversation manually.</p>}
      {guide.signals.map(c=><details key={c.topic} open={c.topic===guide.focus}>
        <summary>{c.topic} · line {c.line}</summary>
        <p dir="auto">{detail?.text.split("\n")[c.line-1]?.slice(0,300)}</p>
        <small>{c.prompt}</small></details>)}
      {guide.practice&&<p>{guide.practice}</p>}
      {guide.example&&<p><strong>Try in practice</strong> “{guide.example}”</p>}
    </div>}
    {detail&&<div className={s.conversation}>
      {detail.summary&&<><strong>Maqsam summary</strong><p dir="auto">{detail.summary}</p></>}
      {detail.text&&<><strong>Maqsam transcript</strong><p dir="auto">{detail.text}</p></>}
      {detail.truncated&&<small>Long conversation shortened. Open the original history for the rest.</small>}
    </div>}
  </>;
}

function Review({row,days,onSave}:{row:QualityRow;days:number;onSave:(entry:ReviewEntry)=>void}){
  const [feedback,show]=useState("");
  const q=row.quality;
  const date=row.localDay||new Date(row.at+3*3600000).toISOString().slice(0,10);
  const badge=reviewBadge(row);
  const link=row.match;
  const coach=q.cue?.action||(q.negative?"Check the customer’s exact words. Does the provider label fit the conversation? If there was a concern, how did the rep respond?":
    row.meeting==="booked"?"Compare the questions and next step with a similar call without a later booking. What did each buyer actually agree to?":
    row.answered?"Check whether the rep established a hiring need and agreed on a next step.":
    "Verify the outcome before planning a follow-up.");
  const name=SDR_OWNERS[row.rep].shortName;
  async function copy(){
    try{
      await navigator.clipboard.writeText([name+" · "+stamp(row.at)+" Riyadh",q.cue?.title,coach].filter(Boolean).join("\n"));
      show("Prompt copied.");
    }catch{show("Select the prompt above to copy it.")}
  }
  return <details className={s.call}>
    <summary>
      <span><strong>{name} · {stamp(row.at)}</strong> · {row.contact} {row.last4?"••"+row.last4:""}</span>
      <span>{row.status.replaceAll("_"," ")}{row.duration!=null?" · "+row.duration+"s":""}</span>
      <span className={row.sync==="logged"&&!outcomeQuestion(row)?s.ok:s.review}>{matchLabel(row)}</span>
      {badge&&<span className={badge==="Reviewed"?s.ok:s.review}>{badge}</span>}
      {q.negative&&<span className={s.review}>Negative · Maqsam</span>}
      {row.meeting==="booked"&&<span>Later booking</span>}
    </summary>
    <div className={s.body}>
      <small>HubSpot · {row.disposition||"No verified disposition"} · {row.meetingAt?"Booking created "+stamp(row.meetingAt):
        row.meeting==="none"?"No subsequent booking found":"Booking link unknown"}
        {q.recording?" · Recording listed":""}</small>
      {row.meeting==="booked"&&<small>More than one call can precede the same booking. This shows timing only.</small>}
      {row.sync!=="logged"&&<small className={ui.warning}>Check the contact timeline for this time and number before logging anything. A Maqsam note alone does not establish a CRM call.</small>}
      {link&&<div className={s.compare}>
        <b>{row.sync==="logged"?"Matched call":"Possible CRM call"} · {link.source}</b>
        <span>{link.via==="number"?"Same destination":"Same linked contact"} · {link.elapsed===0?"Within one second":Math.abs(link.elapsed)+"s "+(link.elapsed>0?"after":"before")} Maqsam start</span>
        <small>{link.destination?"Destination present":"No destination number"} · {link.outbound?"Outbound":"Direction unknown"}</small>
        {link.url&&<div><a href={link.url} className={ui.light} target="_blank" rel="noreferrer">
          {row.sync==="logged"?"View CRM call":"Compare CRM call"} <ArrowUpRight size={14}/></a></div>}
      </div>}
      {row.sync==="probable"&&<small>One nearby CRM entry fits, but a number or direction is missing. Its note is excluded from this review.</small>}
      {row.conflict&&<small>{row.conflict==="several-records"?"Multiple activities fit this call.":
        row.conflict==="record-reused"?"One activity fits multiple Maqsam calls. Check both sides of midnight.":
        row.conflict==="different-number"?"The same contact has a nearby CRM call to a different number.":
        row.conflict==="other-owner"?"The other rep has an outbound activity to this number nearby with no corresponding dial found for that rep.":
        "The linked contacts conflict."} Check manually before linking anything.</small>}
      {outcomeQuestion(row)&&<small>Compare the CRM disposition with the original call. A phone system or voicemail can answer without the intended person speaking. The match and the outcome are separate.</small>}
      {row.sync==="review"&&<small>This rep has a call on the same contact that day. It may have been logged manually at another time. Check the original record before linking it.</small>}
      <small>Maqsam sentiment · {q.sentiment||"Unavailable"}{q.tags.length?" · "+q.tags.join(", "):""}
        {q.noteStatus!=="not_applicable"?" · CRM note "+q.noteStatus.replaceAll("_"," "):""}</small>
      {q.summary&&<section><strong>Maqsam summary</strong><p dir="auto">{q.summary}</p></section>}
      {q.notes&&<section><strong>HubSpot call notes</strong><p dir="auto">{q.notes}</p></section>}
      {!q.hasTranscript&&<small>No transcript received. No audio or transcription service was requested.</small>}
      {q.cue&&<section><strong>{q.cue.title} · {q.cue.source} excerpt</strong><p dir="auto">{q.cue.quote}</p></section>}
      <div className={s.prompt}><strong>Coaching question to review</strong><p>{coach}</p>
        <div className={ui.inline}><button type="button" className={ui.light} onClick={copy}><Clipboard size={14}/>Copy coaching prompt</button>
        {feedback&&<small role="status">{feedback}</small>}</div>
      </div>
      <div className={ui.inline}>
        {row.contactUrl&&<a href={row.contactUrl} target="_blank" rel="noreferrer" className={ui.secondary}>HubSpot timeline <ArrowUpRight size={15}/></a>}
        <a className={ui.secondary} target="_blank" rel="noreferrer" href={"/?acq="+row.rep+"&view=maqsam&from="+date+"&to="+date}>Maqsam history <ArrowUpRight size={15}/></a>
      </div>
      {(q.hasTranscript||q.summary)&&<Conversation row={row} days={days}/>}
      <CallReview row={row} days={days} onSave={onSave}/>
    </div>
  </details>;
}

function Calls({data}:{data:QualityReport}){
  const [saved,setSaved]=useState<Record<string,ReviewEntry>>({});
  const [rep,choose]=useState("both"),[filter,select]=useState<Filter>("all"),[limit,show]=useState(8);
  const all=data.team.flatMap(r=>r.rows).filter(row=>rep==="both"||row.rep===rep)
    .map(row=>saved[row.id]?{...row,review:saved[row.id]}:row).sort((a,b)=>b.at-a.at);
  const counts=reviewSummary(all);
  const focus=filter==="gaps",rows=all.filter(filters[filter][1]);
  const selected=data.team.filter(x=>rep==="both"||x.rep===rep);
  const missingProvider=selected.some(x=>x.provider==null);
  const missingCrm=selected.some(x=>x.crm==null);
  if(focus)rows.sort((a,b)=>group(a)-group(b)||b.at-a.at);
  return <>
    <div className={ui.row}>
      <div className={ui.inline}><h3>Call review</h3>
        <button className={focus?ui.primary:ui.secondary} type="button"
          onClick={()=>{select(focus?"all":"gaps");show(8)}}>{focus?"Show all calls":"Review sync gaps"}</button></div>
      <div className={s.choice}>
        <select aria-label="Review calls for" value={rep} onChange={e=>{choose(e.target.value);show(8)}}>
          <option value="both">Both reps</option><option value="daniel">Daniel</option><option value="marita">Marita</option>
        </select>
        <select aria-label="Review filter" value={filter} onChange={e=>{select(e.target.value as Filter);show(8)}}>
          {(Object.keys(filters) as Filter[]).map(k=><option key={k} value={k}>{filters[k][0]}{k!=="gaps"&&" · "+all.filter(filters[k][1]).length}</option>)}
        </select>
      </div>
    </div>
    {focus&&<section aria-label="Sync review order" className={s.priority}>
      <strong>What to check first</strong>
      {missingProvider||missingCrm?<small>{missingProvider?"Maqsam calls":"HubSpot calls"} unavailable. Check again before judging gaps.</small>:
        <div>{groups.map(([one,many],i)=>{
          const count=rows.filter(r=>group(r)===i).length;
          return count?<span key={one}>{count} {count===1?one:many||one}</span>:null;
        })}</div>}
      <small>{rows.length>0&&"Start with conflicting records. Check the timeline before adding anything. "}A phone pickup does not prove a conversation. Calls still syncing stay in All calls.</small>
    </section>}
    {!!all.length&&!focus&&<small role="status" className={s.hint}>
      {counts.observed} reviewed · {counts.critical} critical · {counts.unscored} without a score · {counts.unreviewed} not reviewed
      {counts.changed>0&&" · "+counts.changed+" changed"}{counts.unavailable>0&&" · "+counts.unavailable+" unavailable"}
      {!!Object.keys(saved).length&&" · Saved privately"}
    </small>}
    {!rows.length?<p>{missingProvider?"Maqsam call list unavailable.":missingCrm&&focus?"Wait for the HubSpot check.":"No calls in this view."}</p>:
      <div className={s.stack}>{rows.slice(0,limit).map(row=><Review key={row.id} row={row} days={data.days}
        onSave={entry=>setSaved(prev=>({...prev,[row.id]:entry}))}/>)}</div>}
    {rows.length>limit&&<button className={ui.secondary} type="button" onClick={()=>show(limit+12)}>More calls · {rows.length-limit} remaining</button>}
  </>;
}

const checkLabels={
  verified:"One exact activity found. The dashboard now shows it as logged.",
  pending:"A log write may have started. Check the timeline before taking action.",
  missing:"No exact match or local write record. Check the contact’s timeline. On an open task, use Check sends.",
  changed:"The task, owner, links or address could not be confirmed. Check the original contact.",
  review:"We could not verify a unique match. Check the timeline for an existing email.",
  expired:"Refresh the monitor to check this receipt again."
} satisfies Record<EmailCheck|"expired",string>;
type Finding=keyof typeof checkLabels;

function Receipts({messages}:{messages:QualityReport["messages"]}){
  const [results,setResults]=useState<Record<string,Finding>>({});
  const [pending,checking]=useState("");
  async function check(check:string){
    if(pending||results[check])return;
    checking(check);
    let finding:Finding="expired";
    try{
      const response=await fetch("/api/workspace/quality/receipt",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({check}),
        redirect:"error",cache:"no-store",signal:AbortSignal.timeout(35000)
      });
      const data=response.ok?await response.json():null;
      if(typeof data?.result==="string"&&Object.hasOwn(checkLabels,data.result))finding=data.result as Finding;
    }catch{/* A missing response never confirms a record. */}
    setResults(prev=>({...prev,[check]:finding}));
    checking("");
  }

  return <section className={s.messages} aria-label="Message receipts">
    <h3>Message receipts · all worklists</h3>
    {messages?.map(m=>{
      const mail=m.channel==="gmail";
      const added=mail?m.gaps.filter(g=>g.state==="unconfirmed"&&g.check&&results[g.check]==="verified").length:0;
      return <div key={m.channel}>
        <strong>{channels[m.channel]}</strong>
        {m.unavailable?<span>Unavailable</span>:m.noDirectory?<span>No receipt history yet</span>:
         <span>{m.confirmed} {mail?"sent":"confirmed"} · {m.logged+added} logged · {Math.max(0,m.unconfirmed-added)} sync unconfirmed
           {m.uncertain?" · "+m.uncertain+" delivery unknown":""}</span>}
        {m.skipped>0&&<small>Some receipts were unreadable or undated.</small>}
        {!!m.gaps.length&&<details>
          <summary>{mail?"Review Gmail receipts":"Review unresolved receipts"}</summary>
          <p>{mail?"Check one confirmed send against HubSpot, even after the task closes. This only updates the dashboard. It never sends email or creates an activity.":"Check the original thread and timeline before taking action."}</p>
          {m.gaps.map((g,i)=>{
            const ref=mail&&g.owner!=="unknown"&&g.state==="unconfirmed"?g.check:undefined;
            const label=(g.owner==="unknown"?"Older receipt":SDR_OWNERS[g.owner].shortName)+" · "+stamp(g.at);
            const result=ref&&results[ref];
            return <div className={s.receipt} key={i}>
              <strong>{label}</strong>
              {ref&&!result?<button type="button" disabled={!!pending} className={ui.secondary}
                 aria-label={"Check HubSpot for "+label} onClick={()=>void check(ref)}>
                 {pending===ref?"Checking…":"Check HubSpot"}
               </button>:result?<small role="status" className={result==="verified"?s.ok:s.review}>{checkLabels[result]}</small>:
                 <small>{g.state==="uncertain"?"Delivery unknown. Check the sender’s Sent folder before another attempt.":
                   mail?"Check HubSpot manually. This receipt has no automatic check.":"Check HubSpot"}</small>}
            </div>;
          })}
          <small>Up to 30 recent unresolved receipts. Refresh for the current list.</small>
        </details>}
      </div>;
    })}
    <small>Gmail uses dashboard delivery receipts. WhatsApp and LinkedIn count explicit confirmations tracked since this monitor was added. Opening a link is excluded. Log status reflects the saved CRM acknowledgment.</small>
  </section>;
}

export function QualityMonitor(){
  const [data,set]=useState<QualityReport>();
  const [days,choose]=useState<1|7>(1),[loading,busy]=useState(false),[error,fail]=useState(false);
  async function load(span:1|7){
    busy(true);choose(span);fail(false);set(undefined);
    try{
      const response=await fetch(endpoint+span,{cache:"no-store",signal:AbortSignal.timeout(72_000)});
      if(!response.ok)throw Error();
      const result=await response.json();
      if(!Array.isArray(result.team)||!Array.isArray(result.warnings))throw Error();
      set(result);
    }catch{fail(true)}finally{busy(false)}
  }
  return <section aria-label="HubSpot sync monitor" className={ui.card+" "+s.monitor}>
    <div className={ui.row}>
      <h2>HubSpot sync monitor</h2>
      <div className={ui.inline}>
        <div><select aria-label="Monitor range" disabled={loading} value={days} onChange={e=>void load(e.target.value==="7"?7:1)}>
          <option value="1">Today</option><option value="7">Last 7 days</option>
        </select></div>
        <button type="button" disabled={loading} className={ui.primary} onClick={()=>void load(days)}>
          {data?<RefreshCw size={15}/>:<ScanSearch size={16}/>}{loading?"Checking…":data?"Refresh monitor":"Check sync & quality"}
        </button>
      </div>
    </div>
    {!data&&<small role="status">Compare outbound Maqsam calls with HubSpot, check sent messages and review conversations. Reviews stay private to Abdullah. HubSpot is read-only.</small>}
    {error&&<small className={ui.warning} role="alert">Could not check sync. Check your manager session and try again.</small>}
    {data&&<>
      <small role="status">{data.from} through {stamp(data.generatedAt)} · Riyadh · Maqsam checkpoint {data.checkpoint?stamp(Date.parse(data.checkpoint)):"unavailable"}</small>
      {data.warnings.length>0&&<small className={ui.warning}>{data.warnings.join(" ")}</small>}
      <div className={s.cards}>
        {data.team.map(rep=><section key={rep.rep} className={s.rep}>
          <div className={ui.row}><h3>{SDR_OWNERS[rep.rep].shortName}</h3>
            <strong className={rep.missing?s.review:s.ok}>{rep.missing??"—"} without a CRM match</strong></div>
          <div className={s.totals}>
            {([["Maqsam calls",rep.provider],["HubSpot calls",rep.crm],["Matched",rep.matched]] as const)
              .map(([title,value])=><div key={title}><strong>{value??"—"}</strong><small>{title}</small></div>)}
          </div>
          <small>HubSpot · {rep.crmOutbound??"—"} outbound · {rep.crmInbound??"—"} inbound · {rep.crmUnknown??"—"} direction unknown</small>
          {rep.manual!=null&&<small>{rep.manual} from HubSpot UI · {rep.noDestination??"—"} non-inbound records without a usable destination</small>}
          <small>{rep.probable??"—"} probable · {rep.unresolved??"—"} need review · {rep.pending??"—"} awaiting sync · {rep.negative??"—"} negative</small>
          <strong>{rep.answered??"—"} answered · {rep.converted??"—"} / {rep.attributable??"—"} contacts with a later booking</strong>
        </section>)}
      </div>
      <details className={s.method}><summary>What counts as a match or a booking?</summary>
        <p>HubSpot totals include all call directions. Only outbound or unspecified calls enter matching. Each outbound Maqsam ID counts once. A confirmed match needs the same rep, outbound direction and number within 90 seconds, with a unique match in both systems. A missing destination in a HubSpot UI record commonly leaves only a possible match.</p>
        <p>Probable matches share a number or linked contact and time but lack a number or direction. Other same-day contact logs and conflicting matches need review. We allow ten minutes after the call for sync. Calls just before the date range can rule out a unique match. They stay outside the displayed totals. A nearby activity under the other rep is a reason to look again, never an automatic transfer.</p>
        <p>Answered requires positive duration and a completed Maqsam state. We count each linked person once if that SDR created a scheduled, rescheduled or completed meeting after an answered call in this period. A booking marker takes precedence over the CRM creator. This shows timing only. Unlinked contacts are excluded.</p>
        <p>Negative labels come from Maqsam. Coaching prompts use text matches or a review checklist. Only the manager can assign points. Missing evidence and no opportunity are excluded. The numerator is behaviours met and the denominator is behaviours observed. Compare similar calls before drawing conclusions.</p>
      </details>
      <Receipts key={data.generatedAt} messages={data.messages}/>
      <Calls data={data}/>
    </>}
  </section>;
}
