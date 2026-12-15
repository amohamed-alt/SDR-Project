"use client";
import {useEffect,useState} from "react";
import type {HookRow} from "@/lib/workspace-hooks";
import styles from "./OutreachHome.module.css";
import css from "./HookPerformance.module.css";
export function HookPerformance(){
 const [rows,set]=useState<HookRow[]|null>(),[rep,choose]=useState("all");
 useEffect(()=>{
  const ctrl=new AbortController();
  fetch("/api/workspace/hooks",{cache:"no-store",signal:ctrl.signal}).then(async r=>{
   if(!r.ok)throw Error();
   const v=await r.json();if(!Array.isArray(v.rows))throw Error();set(v.rows);
  }).catch(()=>{if(!ctrl.signal.aborted)set(null)});
  return ()=>ctrl.abort();
 },[]);
 const list=(rows||[]).filter(r=>rep==="all"||r.owner===rep);
 return <section className={styles.card}>
  <div className={styles.row}><h2>Which hooks got a reply?</h2>
   <select value={rep} aria-label="Filter hook performance by SDR" onChange={e=>choose(e.target.value)}>
    <option value="all">Both SDRs</option><option value="marita">Marita</option><option value="daniel">Daniel</option>
   </select>
  </div>
  <small>Last 30 days · confirmed Gmail sends and rep-confirmed WhatsApp & LinkedIn logs. For a reply, select its channel and pause outreach. A booking is linked to the most recent message within 14 days. This shows a sequence, not the cause of a booking.</small>
  {list.length===0?<p role="status">{rows===undefined?"Checking confirmed activity…":rows===null?"Activity is unavailable.":"No confirmed messages for this view yet. Previews and generated drafts never count as sends."}</p>:
   <div className={css.scroll}><table>
    <thead><tr>{["Angle & context","Channel","Sent","Replied","Positive","Booked"].map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{list.map((r,i)=><tr key={i}><td><b>{r.label}</b><br/><small>{[r.owner,r.lang.toUpperCase(),r.market,r.sector,r.news?"Verified news":""].filter(Boolean).join(" · ")}</small></td>
     <td>{r.channel}</td><td>{r.sent}</td><td>{r.replies} · {Math.round(100*r.replies/r.sent)}%</td><td>{r.positive}</td><td>{r.meetings}</td></tr>)}</tbody>
   </table></div>}
  <small>Only exact matches to a generated message and subject count for an angle. Gmail is send-only. Replies and positive intent are marked by the rep. Compare sample sizes before reusing a hook.</small>
 </section>;
}
