"use client";
import {useEffect,useState} from "react";
import {MeetingFeedback} from "./MeetingFeedback";
import {caseOptions} from "@/lib/conversation-examples";
import {replyKinds,replyLabels,type ReplyKind} from "@/lib/reply-options";
import type {HookRow} from "@/lib/workspace-hooks";
import styles from "./OutreachHome.module.css";
import css from "./HookPerformance.module.css";

function count(r: HookRow,k: ReplyKind){
 return r.evidence?.[k]??(k==="unknown"?r.replies:0);
}

export function HookPerformance(){
 const [rows,set]=useState<HookRow[]|null>(),[rep,choose]=useState("all");
 const [period,select]=useState("all"),[operator,setOperator]=useState("all"),[channel,setChannel]=useState("all");
 const [refresh,reload]=useState(0);
 const [unmatched,setUnmatched]=useState<{unknown:number;noSend:number;people:number}>();
 useEffect(()=>{
  const ctrl=new AbortController();
  const url="/api/workspace/hooks"+(period==="full"?"?window=full":"");
  fetch(url,{cache:"no-store",signal:ctrl.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const v=await r.json();if(!Array.isArray(v.rows))throw Error();
   if(!ctrl.signal.aborted){set(v.rows);setUnmatched(v.unmatched)}
  }).catch(()=>{if(!ctrl.signal.aborted)set(null)});
  return ()=>ctrl.abort();
 },[period,refresh]);
 const list=(rows||[]).filter(r=>(rep==="all"||r.owner===rep)&&(operator==="all"||r.operator===operator)&&(channel==="all"||r.channel===channel));
 const total=(key:keyof Pick<HookRow,"sent"|"replies"|"positive"|"meetings"|"held"|"upcoming"|"noShows"|"changed"|"unverified"|"fullWindow"|"qualified"|"notQualified">)=>
   list.reduce((n,row)=>n+(row[key]??0),0);
 return <section className={styles.card} aria-label="Hook outcomes">
  <div className={styles.row}><h2>Which hooks led to a conversation?</h2>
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
    <button type="button" className={styles.secondary} disabled={rows===undefined} onClick={()=>{set(undefined);reload(n=>n+1)}}>Refresh outcomes</button>
   </div>
  </div>
  {rows&&unmatched&&unmatched.people>0&&<small className={css.note}>
    {unmatched.people} contacts with unlinked replies · {unmatched.unknown} unknown channel · {unmatched.noSend} without a recent matching send. Both lists, last 30 days, regardless of filters. Excluded from hook credit.
  </small>}
  {list.length===0?<p role="status">{rows===undefined?"Checking confirmed activity…":rows===null?"Activity is unavailable. Try refreshing outcomes.":"No confirmed messages for this view yet. Previews and generated drafts never count as sends."}</p>:<>
   <div className={css.summary}>
    <strong>{total("sent")} sent</strong><strong>{total("replies")} replied</strong><strong>{total("positive")} positive</strong>
    <strong>{total("meetings")} booked</strong><strong>{total("held")} held</strong><strong>{total("qualified")} qualified</strong>
   </div>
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
     <tbody>{list.map((r,i)=><tr key={i}><td><b>{r.label}</b><br/><small>{[r.owner,r.operator==="manager"?"Manager":r.operator==="rep"?"SDR":"Operator unknown",r.lang.toUpperCase(),r.market,caseOptions.find(c=>c.id===r.example)?.label||r.sector,r.news?"Verified news":""].filter(Boolean).join(" · ")}</small></td>
      <td>{r.channel}</td><td>{r.sent}<br/><small>{r.people!=null&&<>{r.people} {r.people===1?"person":"people"} · </>}{r.fullWindow} with 14 days</small></td>
      <td>{r.replies} {r.sent>0&&r.fullWindow===r.sent?<>· {Math.round(100*r.replies/r.sent)}%</>:<small>· Window open</small>}{r.sent<20&&<><br/><small>Small sample</small></>}
       {replyKinds.filter(k=>count(r,k)>0).map(k=><small className={css.signal} key={k}>{count(r,k)} {replyLabels[k]}</small>)}</td>
      <td>{r.positive}</td><td>{r.meetings}</td><td>{r.held}</td><td>{r.qualified??0}</td><td>{r.unverified}</td></tr>)}</tbody>
    </table>
   </div>
   <small>Rates appear when all sends in a row have had 14 days. Rows below 20 sends are flagged for review. Compare similar audiences and give each send 14 days. These counts cannot prove a hook caused a meeting.</small>
  </>}
  <details><summary>How outcomes are counted</summary>
   <p>Gmail is send-only. WhatsApp and LinkedIn require confirmation. Reps mark replies by channel. Edited messages are grouped separately. Each send can count once at each stage. People are distinct within a row and may appear in other rows. The operator is the person using the workspace, regardless of the sending mailbox.</p>
   <p>Positive is the operator’s assessment when logging the reply. Buyer response labels are optional and independent. A matched reply with no label stays unlabelled until reviewed. Only the latest label per replied send counts.</p>
   <p>Each booking keeps its original association. Bookings use the last confirmed message to the same person from the same SDR within 14 days. Held requires an elapsed meeting marked completed in HubSpot with the verified host and contact. Qualification needs separate sales feedback.</p>
  </details>
  <MeetingFeedback onSaved={()=>{set(undefined);reload(n=>n+1)}}/>
 </section>;
}
