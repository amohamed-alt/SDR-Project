"use client";
import {useEffect,useRef,useState} from "react";
import {nextReview,practiceDraft,replyRate} from "@/lib/hook-guidance";
import {MeetingFeedback} from "./MeetingFeedback";
import {caseOptions} from "@/lib/conversation-examples";
import {replyKinds,replyLabels,type ReplyKind} from "@/lib/reply-options";
import type {HookRow} from "@/lib/workspace-hooks";
import styles from "./WorkspaceTools.module.css";
import css from "./HookPerformance.module.css";

function count(r: HookRow,k: ReplyKind){
 return r.evidence?.[k]??(k==="unknown"?r.replies:0);
}

function contextLine(r:HookRow){
 return [r.owner,r.operator==="manager"?"Manager":r.operator==="rep"?"SDR":"Operator unknown",r.lang.toUpperCase(),r.market,
   caseOptions.find(c=>c.id===r.example)?.label||r.sector,r.news?"Verified news":""].filter(Boolean).join(" · ");
}

function HookReview({row:r,onClose}:{row:HookRow;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{ref.current?.showModal()},[]);
 const guide=nextReview(r),sample=practiceDraft(r),c=r.companies;
 const open=r.sent-r.fullWindow;
 return <dialog className={styles.dialog+" "+css.guide} ref={ref} aria-label="Review this hook" onClose={onClose}>
   <div className={styles.card}>
    <div className={styles.row}><strong>Review this hook</strong>
     <button className={styles.light} type="button" onClick={()=>ref.current?.close()}>Close</button></div>
    <div className={css.context}><b>{r.label}</b><small>{contextLine(r)} · {r.channel}</small></div>
    <div className={css.takeaway}>
      <h3>{guide.title}</h3>
      <p>{guide.detail}</p>
    </div>
    <div className={css.reasons}>
     <b>{r.replies} of {r.sent} replied · {r.meetings} booked · {r.held} held</b>
     {r.replies>0&&<div>{replyKinds.filter(k=>count(r,k)>0).map(k=><span key={k}>{count(r,k)} {replyLabels[k]}</span>)}</div>}
     {(count(r,"price")>0||count(r,"declined")>0)&&<small>{count(r,"price")} price-only · {count(r,"declined")} declined. Keep those requests separate from any meeting discussion.</small>}
     {open>0&&<small>{open===1?"1 send still has time":open+" sends still have time"} in the 14-day response window.</small>}
     {!!c?.overlap&&<small>{c.overlap} of these sends overlap with another recorded send to the same company. Do not credit one channel alone.</small>}
     {(!c||c.unknown+c.incomplete>0)&&<small>Some company history is missing or still building.</small>}
    </div>
    {sample&&<div className={css.rehearsal}>
      <strong>Local rehearsal · {r.channel}</strong>
      <small>Fictional recipient. This sample uses the current exercise. It does not reproduce the original message. No AI request or send.</small>
      <div lang={r.lang} dir={r.lang==="ar"?"rtl":"ltr"}>{sample.subject&&<b>{sample.subject}</b>}{sample.text}</div>
    </div>}
    <small>Review the actual conversation before taking action. These counts cannot identify who agreed to a next step.</small>
   </div>
 </dialog>;
}

function CompanyHistory({list}:{list:HookRow[]}){
 const n=(key:"single"|"overlap"|"unknown"|"incomplete")=>list.reduce((sum,r)=>sum+(r.companies?.[key]??(key==="unknown"?r.sent:0)),0);
 return <div className={css.signals+" "+css.company} role="group" aria-label="Company history">
   <b>Company history</b>
   <span>{n("single")} single</span><span>{n("overlap")} overlap</span>
   <span>{n("incomplete")} still building</span><span>{n("unknown")} unknown</span>
   <small>Counts are sends. Overlap includes other contacts, channels and both SDRs, even when hidden by filters. Calls and outside messages are excluded.</small>
 </div>;
}

export function HookPerformance(){
 const [rows,set]=useState<HookRow[]|null>(),[rep,choose]=useState("all");
 const [period,select]=useState("all"),[operator,setOperator]=useState("all"),[channel,setChannel]=useState("all");
 const [refresh,reload]=useState(0);
 const [single,scope]=useState(false),[review,show]=useState<HookRow>();
 const [unmatched,setUnmatched]=useState<{unknown:number;noSend:number;people:number}>();
 useEffect(()=>{
  const ctrl=new AbortController();
  const params=new URLSearchParams();
  if(period==="full")params.set("window","full");
  if(single)params.set("company","single");
  const url="/api/workspace/hooks"+(params.size?"?"+params:"");
  fetch(url,{cache:"no-store",signal:ctrl.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const v=await r.json();if(!Array.isArray(v.rows))throw Error();
   if(!ctrl.signal.aborted){set(v.rows);setUnmatched(v.unmatched)}
  }).catch(()=>{if(!ctrl.signal.aborted)set(null)});
  return ()=>ctrl.abort();
 },[period,refresh,single]);
 const list=(rows||[]).filter(r=>(rep==="all"||r.owner===rep)&&(operator==="all"||r.operator===operator)&&(channel==="all"||r.channel===channel));
 const total=(key:keyof Pick<HookRow,"sent"|"replies"|"positive"|"meetings"|"held"|"upcoming"|"noShows"|"changed"|"unverified"|"fullWindow"|"qualified"|"notQualified">)=>
   list.reduce((n,row)=>n+(row[key]??0),0);
 return <section className={styles.card} aria-label="Hook outcomes">
  <div className={styles.row}><h2>Hook performance</h2>
   <div className={styles.inline}>
    <select value={rep} aria-label="Filter hook performance by SDR" onChange={e=>choose(e.target.value)}>
     <option value="all">Both SDRs</option><option value="marita">Marita</option><option value="daniel">Daniel</option>
    </select>
    <select aria-label="Filter by operator" value={operator} onChange={e=>setOperator(e.target.value)}>
     <option value="all">All operators</option><option value="rep">SDR directly</option><option value="manager">Manager in rep view</option>
    </select>
    <select aria-label="Filter by channel" value={channel} onChange={e=>setChannel(e.target.value)}>
     <option value="all">All channels</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="linkedin">LinkedIn</option>
    </select>
    <select value={period} aria-label="Observation window" onChange={e=>{set(undefined);select(e.target.value)}}>
      <option value="all">Last 30 days</option><option value="full">Full 14-day window · sent 14–30 days ago</option>
    </select>
    <select value={single?"single":"all"} aria-label="Company scope" onChange={e=>{set(undefined);scope(e.target.value==="single")}}>
     <option value="all">All company history</option><option value="single">One recorded send · full history</option>
    </select>
    <button type="button" className={styles.secondary} disabled={rows===undefined} onClick={()=>{set(undefined);reload(n=>n+1)}}>Refresh outcomes</button>
   </div>
  </div>
  {rows&&unmatched&&unmatched.people>0&&<small className={css.note}>
    {unmatched.people} contacts with unlinked replies · {unmatched.unknown} unknown channel · {unmatched.noSend} without a recent matching send. Both lists, last 30 days, regardless of filters. Excluded from hook credit.
  </small>}
  {list.length===0?<p role="status">{rows===undefined?"Checking confirmed activity…":rows===null?"Activity is unavailable. Try refreshing outcomes.":single?"No sends with a complete company history match this selection. A single send needs 30 days of prior records and 14 days after it. Choose All company history to see new and overlapping sends.":"No confirmed messages for this view yet. Calls, previews and generated drafts are outside this report."}</p>:<>
   <div className={css.summary}>
    <strong>{total("sent")} sent</strong><strong>{total("replies")} replied</strong><strong>{total("positive")} positive</strong>
    <strong>{total("meetings")} booked</strong><strong>{total("held")} held</strong><strong>{total("qualified")} qualified</strong>
   </div>
   <CompanyHistory list={list}/>
   {total("replies")>0&&<div className={css.signals} role="group" aria-label="Buyer responses">
    <b>Buyer responses</b>
    {replyKinds.map(k=><span key={k}>{list.reduce((n,r)=>n+count(r,k),0)} {replyLabels[k]}</span>)}
    <small>Latest manual label per replied message. An example request or meeting request alone earns no booking credit.</small>
   </div>}
   <small>{total("held")-total("qualified")-total("notQualified")} awaiting sales feedback · {total("notQualified")} not qualified</small>
   <small>{total("upcoming")} upcoming · {total("noShows")} no-show · {total("changed")} canceled or rescheduled · {total("unverified")} to check</small>
   {total("unverified")>0&&<small role="status" className={css.note}>Check the meeting in HubSpot. A link, host, contact or final outcome could not be confirmed. Older bookings may have no link.</small>}
   <div className={css.scroll} tabIndex={0} role="region" aria-label="Outcomes by hook">
    <table>
     <thead><tr>{["Angle & context","Channel","Sent","Replied","Positive","Booked","Held","Qualified","Check"].map(k=><th key={k}>{k}</th>)}</tr></thead>
     <tbody>{list.map((r,i)=>{
      const rate=replyRate(r);
      return <tr key={i}><td><b>{r.label}</b><br/><small>{contextLine(r)}</small>
       <button type="button" className={css.review} onClick={()=>show(r)} aria-label={"Review "+r.label+" · "+r.owner+" · "+r.channel}>Review</button>
      </td>
      <td>{r.channel}</td><td>{r.sent}<br/><small>{r.people!=null&&<>{r.people} {r.people===1?"person":"people"} · </>}{r.fullWindow} with 14 days</small>
       {r.companies&&<small className={css.signal}>{r.companies.known} known {r.companies.known===1?"company":"companies"} · {r.companies.overlap} overlap</small>}
      </td>
      <td>{r.replies} {rate!==null?<>· {rate}%</>:r.fullWindow<r.sent?<small>· Window open</small>:null}{r.sent<20&&<><br/><small>Small sample</small></>}
       {replyKinds.filter(k=>count(r,k)>0).map(k=><small className={css.signal} key={k}>{count(r,k)} {replyLabels[k]}</small>)}</td>
      <td>{r.positive}</td><td>{r.meetings}</td><td>{r.held}</td><td>{r.qualified??0}</td><td>{r.unverified}</td></tr>})}</tbody>
    </table>
   </div>
   <small>Reply rates appear only for 20 or more sends to distinct people at distinct companies with a complete history and no recorded overlap. This display rule does not establish statistical significance. Rows are listed by SDR and angle. They cannot show that a message caused a meeting.</small>
  </>}
  <details><summary>How outcomes are counted</summary>
   <p>A single send means no other confirmed workspace message to the same company in the 30 days before and 14 days after it. Another send during that window is overlap. Earlier sends without company data can make a window unknown. History starts with the first stored company match. A partial window is still building. Outside contacts and unlogged messages can affect results.</p>
   <p>Gmail is send-only. WhatsApp and LinkedIn require confirmation. Reps mark replies by channel. Edited messages are grouped separately. Each send can count once at each stage. People are distinct within a row and may appear in other rows. The operator is the person using the workspace, regardless of the sending mailbox.</p>
   <p>Positive is the operator’s assessment when logging the reply. Buyer response labels are optional and independent. A matched reply with no label stays unlabelled until reviewed. Only the latest label per replied send counts.</p>
   <p>Each booking keeps its original association. Bookings use the last confirmed message to the same person from the same SDR within 14 days. Held requires an elapsed meeting marked completed in HubSpot with the verified host and contact. Qualification needs separate sales feedback.</p>
  </details>
  {review&&<HookReview row={review} onClose={()=>show(undefined)}/>}
  <MeetingFeedback onSaved={()=>{set(undefined);reload(n=>n+1)}}/>
 </section>;
}
