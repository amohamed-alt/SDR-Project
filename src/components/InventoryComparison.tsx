"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
import { compareInventory, readInventory, type Inventory } from "@/lib/workspace-comparison";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import { countryLabel } from "@/lib/country-mix";
import { AccountTransfer } from "./AccountTransfer";
import s from "./InventoryComparison.module.css";

export function InventoryComparison({onChanged}:{onChanged:()=>void}){
  const [data,setData]=useState<[Inventory,Inventory]>();
  const [share,setShare]=useState(60);
  const [status,setStatus]=useState("");
  const [error,setError]=useState("");
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  function clear(){
    controller.current?.abort();controller.current=null;
    setStatus("");setData(undefined);setError("");
  }
  async function load(){
    clear();
    const abort=new AbortController();controller.current=abort;
    const get=async<T,>(url:string):Promise<T>=>{
      const res=await fetch(url,{cache:"no-store",signal:AbortSignal.any([abort.signal,AbortSignal.timeout(75000)])});
      if(!res.ok)throw Error("Unavailable");
      return res.json();
    };
    try{
      setStatus("Checking Marita’s inventory…");
      const scan=(owner:"marita"|"daniel")=>readInventory(owner,get,(n,total)=>{
        if(!abort.signal.aborted)setStatus(SDR_OWNERS[owner].shortName+" · "+n+" of "+total+" checked");
      });
      const marita=await scan("marita");
      const daniel=await scan("daniel");
      if(marita.day!==daniel.day)throw Error("Day changed");
      if(!abort.signal.aborted)setData([marita,daniel]);
    }catch{
      if(!abort.signal.aborted)setError("Could not verify both inventories. Refresh to check a new snapshot.");
    }finally{if(!abort.signal.aborted){controller.current=null;setStatus("")}}
  }
  const rows=data?compareInventory(...data,share):[];
  return <details className={s.box} onToggle={e=>{if(e.target!==e.currentTarget)return;if(e.currentTarget.open)void load();else clear()}}>
    <summary><ArrowLeftRight size={16}/>Compare team inventory</summary>
    <div className={s.body}>
      <div className={s.row}>
        <p>All open tasks · {data?.[0].day||"Today"} · Riyadh time</p>
        {status?<button onClick={clear}>Stop</button>:<button onClick={load}><RefreshCw size={14}/> Refresh</button>}
      </div>
      {status&&<p role="status">{status}</p>}
      {error&&<p role="alert">{error}</p>}
      {data&&<>
        <label className={s.ratio}>Saudi {share}%
          <input type="range" min={0} max={100} step={1} aria-label="Saudi share of additional tasks" value={share}
            onChange={e=>setShare(Number(e.target.value))}/>
          UAE {100-share}%
        </label>
        <p>All open tasks due today count toward 75. The split applies to the remaining places. Stock counts one eligible new task per company outside today, oldest first.</p>
        <div className={s.grid}>{rows.map(rep=><article key={rep.owner}>
          <div className={s.row}><h3>{SDR_OWNERS[rep.owner].shortName}</h3><b>{rep.today} today · {rep.gap} to fill</b></div>
          <p>{rep.managed+rep.protectedCount} checked · {rep.managed} managed new · {rep.protectedCount} protected · {rep.companies} eligible companies</p>
          <table aria-label={SDR_OWNERS[rep.owner].shortName+" market coverage"}>
            <thead><tr><th>Market</th><th>Need</th><th>Stock</th><th>Short</th></tr></thead>
            <tbody>{rep.lines.map(line=><tr key={line.country}><th>{countryLabel(line.country)}</th>
              <td>{line.need}</td><td>{line.available}</td><td data-gap={line.short>0}>{line.short}</td></tr>)}</tbody>
          </table>
          {rep.lines.filter(line=>line.short>0).map(line=><div className={s.offer} key={line.country}>
            <b>{countryLabel(line.country)} · {line.seeds.length} {line.seeds.length===1?"candidate":"candidates"} from {SDR_OWNERS[rep.from].shortName}</b>
            {!!line.seeds.length&&<AccountTransfer from={rep.from} seeds={line.seeds} disabled={false}
              onChanged={()=>{clear();onChanged();setError("Ownership may have changed. Refresh inventory.")}}/>}
          </div>)}
        </article>)}</div>
        <p>Up to 10 candidates per short market after reserving each SDR’s own quota. Eligibility is checked again for the whole account. A transfer keeps its due dates. Recheck the queue before scheduling.</p>
      </>}
    </div>
  </details>;
}
