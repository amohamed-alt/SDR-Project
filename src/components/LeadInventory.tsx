"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Building2, Search, X } from "lucide-react";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import type { NumberOwner } from "@/lib/workspace-numbers";
import { balanceSelection, inventoryOwners, summarizeInventory, type LeadPage, type LeadRow } from "@/lib/workspace-lead-summary";
import { AccountTransfer } from "./AccountTransfer";
import s from "./TaskPlanner.module.css";

type Inventory=ReturnType<typeof summarizeInventory>;
type Props={initial:NumberOwner;onChanged:()=>void};
const categories=["Net-new candidates","Follow-ups","All open","Shared companies"] as const;

async function readOwner(owner:NumberOwner,signal:AbortSignal,progress:(n:number,total:number)=>void) {
  const rows=new Map<string,LeadRow>();
  let after="",total:number|undefined;
  do {
    const query=new URLSearchParams({owner,...(after?{after}:{})});
    const response=await fetch("/api/workspace/transfer?"+query,{cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
    if(!response.ok)throw Error("Unavailable");
    const page:LeadPage=await response.json();
    if(page.owner!==owner||!Number.isSafeInteger(page.total)||page.total<0||page.total>10000||
      (total!==undefined&&total!==page.total))throw Error("Changed");
    total=page.total;
    for(const row of page.rows){
      if(!row.id||rows.has(row.id))throw Error("Changed");
      rows.set(row.id,row);
    }
    progress(rows.size,total);
    if(page.after&&(!page.rows.length||!/^\d+$/.test(page.after)||Number(page.after)<=Number(after)||Number(page.after)>=10000))
      throw Error("Changed");
    after=page.after||"";
  }while(after);
  if(total!==rows.size)throw Error("Changed");
  return [...rows.values()];
}

function InventoryDialog({initial,onChanged,close}:Props&{close:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const title=useId();
  const [data,setData]=useState<Inventory>();
  const [revision,reload]=useState(0);
  const [error,setError]=useState(false);
  const [progress,setProgress]=useState({marita:"Checking…",daniel:"Checking…"});
  const [from,source]=useState(initial);
  const [filter,changeFilter]=useState<typeof categories[number]>(categories[0]);
  const [term,search]=useState("");
  const [selected,choose]=useState<string[]>([]);
  const [limit,visible]=useState(30);
  const to=from==="marita"?"daniel":"marita";
  function refresh() {
    setData(undefined);setError(false);setProgress({marita:"Checking…",daniel:"Checking…"});
    choose([]);visible(30);reload(v=>v+1);
  }
  useEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    const read=(owner:NumberOwner)=>readOwner(owner,controller.signal,(n,total)=>{
      if(!controller.signal.aborted)setProgress(p=>({...p,[owner]:n+" / "+total+" checked"}));
    });
    void Promise.all([read("marita"),read("daniel")]).then(([marita,daniel])=>{
      if(!controller.signal.aborted)setData(summarizeInventory({marita,daniel}));
    }).catch(()=>{if(!controller.signal.aborted){controller.abort();setError(true)}});
    return ()=>controller.abort();
  },[revision]);
  const chosen=data?.[from].candidates.filter(group=>selected.includes(group.id))??[];
  const amount=chosen.reduce((n,g)=>n+g.seeds.length,0);
  const groups=(data?.[from].all??[]).filter(g=>(filter===categories[2]||
    filter===categories[3]&&g.reason==="Open tasks with both SDRs"||
    (filter===categories[0]?!g.reason:filter===categories[1]&&g.followups>0))&&[g.name,g.id,g.country].join(" ").toLowerCase().includes(term.trim().toLowerCase()));
  const suggested=data?balanceSelection(groups,data[from].total,data[to].total):[];
  return <dialog className={s.dialog} ref={modal} aria-labelledby={title} onCancel={close}>
    <header className={s.row}>
      <div><span className={s.eyebrow}>Abdullah · HubSpot</span><h2 id={title}>Lead inventory</h2></div>
      <div className={s.actions}><button className={s.light} disabled={!data&&!error} onClick={refresh}>Refresh inventory</button>
        <button className={s.light} aria-label="Close inventory" onClick={close}><X size={16}/></button></div>
    </header>
    <div className={s.body}>
      <div className={s.pair} role="group" aria-label="Move companies from">
        {inventoryOwners.map(key=>{
          const row=data?.[key];
          return <button className={s.inventoryCard} key={key} aria-pressed={from===key}
            onClick={()=>{source(key);choose([]);search("");visible(30)}}>
            <b>{SDR_OWNERS[key].shortName} {row&&" · "+row.total+" open tasks"}</b>
            {row?<span>{row.netNew} net-new candidates · {row.followups} follow-ups · {row.held} held</span>:<span>{progress[key]}</span>}
          </button>;
        })}
      </div>
      {error?<p role="alert" className={s.error}>The inventory changed or HubSpot could not verify every page. Refresh before selecting companies.</p>:
      !data?<p role="status">Checking both worklists for protected tasks and shared companies…</p>:<>
        <div className={s.row}>
          <div className={s.segment}>{categories.map(key=><button key={key} aria-pressed={filter===key}
            onClick={()=>{changeFilter(key);choose([]);visible(30)}}>{key}</button>)}</div>
          <label className={s.search}><Search size={16}/><input type="search" aria-label="Find a company" value={term}
            placeholder="Company, ID or country" onChange={e=>{search(e.target.value);choose([]);visible(30)}}/></label>
        </div>
        <div className={s.columns}>
          <section className={s.panel}>
            <div className={s.row}><h3>{groups.length} {groups.length===1?"group":"groups"} · {SDR_OWNERS[from].shortName}</h3>
              {filter===categories[0]&&<div className={s.actions}>
                <button className={s.light} disabled={!suggested.length} onClick={()=>choose(suggested)}>Suggest balance</button>
                <button className={s.text} disabled={!selected.length} onClick={()=>choose([])}>Clear</button>
              </div>}
            </div>
            {filter===categories[0]&&<p>Suggest up to 25 whole companies to narrow the task gap. Preview checks the full account history.</p>}
            {filter===categories[3]&&<p>Both reps have open work here. Review the original owner and contact history. These companies are excluded from transfers.</p>}
            {filter===categories[0]&&amount>0&&<p role="status">After selection · {SDR_OWNERS[from].shortName} {data[from].total-amount} open · {SDR_OWNERS[to].shortName} {data[to].total+amount} open</p>}
            <div className={s.taskList}>
              {groups.slice(0,limit).map(group=><label className={s.task} key={group.id}>
                <input type="checkbox" checked={selected.includes(group.id)} disabled={!!group.reason||(!selected.includes(group.id)&&selected.length>=25)}
                  onChange={e=>choose(e.target.checked?[...selected,group.id]:selected.filter(id=>id!==group.id))}/>
                <span><b dir="auto">{group.name}</b><small>{group.country||"Country unknown"} · {group.seeds.length} open · {group.followups} follow-ups</small>
                  <small>{group.reason||"Verify before transfer"}</small></span>
                <span className={s.pill} data-kind={group.reason?"unknown":"new"}>{group.reason?"Fixed":"Candidate"}</span>
              </label>)}
              {!groups.length&&<p>No matching companies.</p>}
              {groups.length>limit&&<button className={s.light} onClick={()=>visible(n=>n+30)}>Show more companies</button>}
            </div>
          </section>
          <div className={s.side}>
            <div className={s.tip} aria-live="polite">
              <b>{selected.length} companies · {amount} open tasks selected</b>
              <p>Estimated after move · {SDR_OWNERS[from].shortName} {data[from].total-amount} · {SDR_OWNERS[to].shortName} {data[to].total+amount}</p>
              <p>Changing the filter, search or source clears your selection.</p>
            </div>
            <AccountTransfer key={from} from={from} seeds={chosen.map(row=>row.seeds[0])} disabled={!selected.length}
              totals={{from:data[from].total,to:data[to].total}} onChanged={()=>{refresh();onChanged()}}/>
          </div>
        </div>
      </>}
    </div>
  </dialog>;
}

export function LeadInventory(props:Props) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className={s.trigger} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <Building2 size={17}/>Lead inventory
    </button>
    {open&&<InventoryDialog {...props} close={()=>setOpen(false)}/>}
  </>;
}
