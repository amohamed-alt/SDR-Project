"use client";
import {useEffect, useState} from "react";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import ui from "./WorkspaceTools.module.css";

type Result = {
  remaining?:number; limit?:number; day?:string; answer?:string; error?:string;
  refreshing?:boolean;asOf?:string;
  metrics?:{today?:{calls:number;connected:number;callsLeft:number}|null;monthToDate:{calls:number;callsLeft:number}};
};
export function AskTalentera({owner,enabled}:{owner:SdrKey;enabled:boolean}){
 const [data,setData]=useState<Result>({}),[question,edit]=useState(""),[pending,setPending]=useState(false);
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
   if(!enabled)return;
   const controller=new AbortController();
   fetch("/api/workspace/ask",{signal:controller.signal,cache:"no-store"}).then(async r=>{
     const budget=await r.json();
     if(!r.ok||typeof budget.remaining!=="number")throw Error();
     if(!controller.signal.aborted)setData(budget);
   }).catch(()=>{if(!controller.signal.aborted)setData({error:"Question balance unavailable."})});
   return ()=>controller.abort();
 },[enabled,refresh]);
 if(!enabled)return <p>AI is unavailable. Quick answers below are free.</p>;
 const today=data.metrics?.today;
 const available=(data.remaining??0)>0&&!pending;
 async function ask(){
   if(!available||question.trim().length<3)return;
   setPending(true);
   try{
     const r=await fetch("/api/workspace/ask",{method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({question:question.trim(),owner})});
     const result:Result=await r.json();
     setData(({remaining,limit})=>({remaining,limit,...result}));
   }catch{setData({error:"Couldn’t confirm the response. Refresh your balance."})}
   finally{setPending(false)}
 }
 return <form className={ui.card} onSubmit={e=>{e.preventDefault();void ask()}}>
   <div className={ui.row}><strong>{SDR_OWNERS[owner].shortName} · Performance</strong>
   <small>{data.remaining==null?"Check your balance":data.remaining+" of "+data.limit+" questions left"} · Resets at midnight in Riyadh</small></div>
   <div className={ui.inline}>{["How am I doing today?","What should I focus on next?","How far am I from my monthly goal?"].map(q=>
     <button type="button" className={ui.secondary} disabled={!available} key={q} onClick={()=>edit(q)}>{q}</button>)}</div>
   <label>Ask about calls, meetings or workload
     <input dir="auto" value={question} maxLength={280} disabled={!available} onChange={e=>edit(e.target.value)} placeholder="Ask in English or Arabic"/>
   </label>
   <div className={ui.row}><small>Use performance questions only. Leave out contact details. Each AI request counts.</small>
     {data.remaining==null||data.remaining===0?<button type="button" className={ui.secondary} onClick={()=>setRefresh(v=>v+1)}>Refresh balance</button>:
       <button className={ui.primary} disabled={!available||question.trim().length<3}>{pending?"Checking performance…":"Ask AI"}</button>}</div>
   <div role="status">
     {data.error&&<p className={ui.warning}>{data.error}</p>}
     {data.remaining===0&&<p>Daily limit reached. Quick answers below are still available.</p>}
     {data.answer&&<p dir="auto">{data.answer}</p>}
     {data.metrics&&<small>{today?today.calls+" calls today · "+today.connected+" connected · "+today.callsLeft+" left":"No daily figures"} · {data.metrics.monthToDate.calls} calls this month
       {data.asOf&&" · Report as of "+new Date(data.asOf).toLocaleString("en-GB",{timeZone:"Asia/Riyadh"})+" Riyadh"}{data.refreshing&&" · Check source freshness"}</small>}
   </div>
 </form>
}
