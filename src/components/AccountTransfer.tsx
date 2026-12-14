"use client";

import { useId, useRef, useState } from "react";
import { ArrowRightLeft, X } from "lucide-react";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import type { AccountReview, AccountResult } from "@/lib/workspace-plan-types";
import s from "./TaskPlanner.module.css";

async function submit<T>(payload:unknown):Promise<T> {
  const response=await fetch("/api/workspace/transfer",{method:"POST",headers:{"Content-Type":"application/json"},
    cache:"no-store",signal:AbortSignal.timeout(300_000),body:JSON.stringify(payload)});
  if(!response.ok)throw new Error(String(response.status));
  return response.json();
}

export function AccountTransfer({from,seeds,disabled,onChanged,totals}:{
  from:"marita"|"daniel";seeds:string[];disabled:boolean;onChanged:()=>void;
  totals?:{from:number;to:number};
}) {
  const to=from==="marita"?"daniel":"marita";
  const title=useId();
  const modal=useRef<HTMLDialogElement>(null);
  const [review,setReview]=useState<AccountReview>();
  const [error,setError]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [outcomes,setOutcomes]=useState<AccountResult[]>();
  const [busy,setBusy]=useState(false);
  const writing=useRef(false);
  const [excluded,setExcluded]=useState<string[]>([]);
  const selected=review?.accounts.filter(row=>!excluded.includes(row.id))||[];
  const movedTasks=selected.reduce((n,r)=>n+r.tasks,0);

  async function preview(){
    if(busy||!seeds.length||seeds.length>25)return;
    setBusy(true);setError("");setOutcomes(undefined);setReview(undefined);setConfirmed(false);setExcluded([]);
    modal.current?.showModal();
    try{
      const data=await submit<AccountReview>({action:"preview",from,to,seeds});
      if(data.from!==from||data.to!==to)throw new Error("Changed");
      setReview(data);
    }catch{setError("Could not verify the full account in HubSpot. No transfers attempted.")}
    finally{setBusy(false)}
  }
  async function apply(){
    if(writing.current||!confirmed||!selected.length||outcomes||busy)return;
    writing.current=true;setBusy(true);setOutcomes([]);
    const done:AccountResult[]=[];
    try{
      for(const account of selected){
        try {
          const result=await submit<AccountResult>({action:"apply",token:account.token,confirm:true});
          if(result.id!==account.id)throw new Error("Unexpected account");
          done.push(result);
        }catch{
          done.push({id:account.id,status:"unconfirmed",reason:"Check ownership in HubSpot before retrying."});
        }
        setOutcomes([...done]);
        if(done.at(-1)?.status!=="moved"){
          setError("Stopped. Remaining companies were not attempted.");
          break;
        }
      }
    }finally{writing.current=false;setBusy(false)}
  }
  return <section className={s.panel}>
    <h3><ArrowRightLeft size={16}/>Move whole companies</h3>
    <p>Choose 1–25 {totals?"companies":"new tasks"}. We check every linked contact and open task. Any call, even no answer, logged outreach, conflicting owner or follow-up blocks the whole company.</p>
    <button className={s.light} disabled={busy||disabled||!seeds.length||seeds.length>25} onClick={preview}>Preview move to {SDR_OWNERS[to].shortName}</button>
    <dialog ref={modal} className={s.dialog} aria-labelledby={title} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{if(outcomes)onChanged()}}>
      <header className={s.row}>
        <div><span className={s.eyebrow}>Whole companies · HubSpot</span>
          <h2 id={title}>{SDR_OWNERS[from].shortName} → {SDR_OWNERS[to].shortName}</h2></div>
        <button className={s.light} aria-label="Close transfer" disabled={busy} onClick={()=>modal.current?.close()}><X size={16}/></button>
      </header>
      <div className={s.body}>
        <div className={s.tip}>
          <b>All linked contacts move together, including contacts outside the selected markets.</b>
          <p>Changes the company and contact SDR owner and all eligible open task owners. Sales ownership, due dates and completed tasks stay unchanged.</p>
        </div>
        {busy&&<p role="status">{outcomes?"Moving and verifying ownership…":"Checking HubSpot and Maqsam for prior attempts…"}</p>}
        {review&&!busy&&!selected.length&&!outcomes&&<p role="status">No verified company selected. Go back to review other accounts.</p>}
        {totals&&!!selected.length&&!outcomes&&<p role="status">Estimated after verified moves · {SDR_OWNERS[from].shortName} {totals.from-movedTasks} · {SDR_OWNERS[to].shortName} {totals.to+movedTasks} open tasks</p>}
        {review?.accounts.map(row=>{
          const result=outcomes?.find(r=>r.id===row.id);
          const include=!excluded.includes(row.id);
          return <label key={row.id} className={s.task}>
            <input type="checkbox" disabled={busy||!!outcomes} checked={include}
              onChange={()=>{setExcluded(include?[...excluded,row.id]:excluded.filter(id=>id!==row.id));setConfirmed(false)}}/>
            <span><b dir="auto">{row.name}</b><small>#{row.id} · {row.countries.join(", ")} · {row.contacts} contacts · {row.tasks} open tasks</small>
              {result&&<small>{result.reason}</small>}</span>
            <b>{result?.status||(outcomes&&include?"Pending":include?"Ready":"Excluded")}</b>
          </label>;
        })}
        {!!review?.blocked.length&&<details className={s.detail} open>
          <summary>Protected or unverified · {review.blocked.length}</summary>
          {review.blocked.map(row=><p key={row.id}>Task #{row.id} · {row.reason}</p>)}
        </details>}
        {error&&<p className={s.error} role="alert">{error}</p>}
      </div>
      <footer>
        {!!selected.length&&!outcomes&&<label className={s.check}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          I confirm moving {selected.length} companies, {selected.reduce((n,r)=>n+r.contacts,0)} contacts and {selected.reduce((n,r)=>n+r.tasks,0)} open tasks</label>}
        <div className={s.row}>
          <button className={s.light} disabled={busy} onClick={()=>modal.current?.close()}>{outcomes?"Done":totals?"Back to inventory":"Back to plan"}</button>
          {outcomes?<b>{outcomes.filter(r=>r.status==="moved").length} of {selected.length} companies moved</b>:
            <button className={s.primary} disabled={!confirmed||busy||!selected.length} onClick={apply}>Move companies</button>}
        </div>
      </footer>
    </dialog>
  </section>;
}
