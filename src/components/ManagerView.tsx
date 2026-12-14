"use client";

import {useRef} from "react";
import {ArrowUpRight, Eye, Radio, RotateCcw, ShieldCheck} from "lucide-react";
import type {ManagerMode} from "@/lib/rep-view";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import ui from "./OutreachHome.module.css";
import s from "./ManagerView.module.css";

export function RepShortcuts({onOpen}:{onOpen:(owner:SdrKey)=>void}){
  return <section className={s.people} aria-label="Open a team member’s worklist">
    {Object.values(SDR_OWNERS).map(rep=><button key={rep.key} type="button"
      aria-label={"Open "+rep.shortName+"’s worklist"} onClick={()=>onOpen(rep.key)}>
      <span style={{backgroundColor:rep.color}}>{rep.initials}</span>
      <div><strong>{rep.shortName}</strong><small>{rep.brand} · Worklist</small></div>
      <ArrowUpRight size={17} aria-hidden/>
    </button>)}
  </section>;
}

type Props={owner:SdrKey;managerName:string;mode:ManagerMode;setMode:(mode:ManagerMode)=>void;disabled:boolean;reset:()=>void};
export function ManagerView({owner,managerName,mode,setMode,disabled,reset}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const rep=SDR_OWNERS[owner];
  const live=mode==="live";
  return <section className={s.band} data-live={live} aria-label="Manager controls">
    <div className={s.caption}>
      <span className={s.badge}>{live?<Radio size={16}/>:<Eye size={16}/>}{live?"Live":"Simulation"}</span>
      <div aria-live="polite"><strong>{rep.shortName} · {rep.brand}</strong>
        <p>{live?"You’re signed in as "+managerName+". Actions affect "+rep.shortName+"’s HubSpot records and connected tools.":
          "Real tasks. No calls, sends or HubSpot changes. AI tools use the team’s allowance."}</p>
      </div>
    </div>
    <div className={ui.inline}>
      {!live&&<button type="button" className={ui.light} disabled={disabled} onClick={reset}><RotateCcw size={15}/>Reset simulation</button>}
      <button className={ui.secondary} disabled={disabled} type="button"
        onClick={()=>live?setMode("simulate"):dialog.current?.showModal()}>
        {live?<Eye size={16}/>:<ShieldCheck size={16}/>}{live?"Start simulation":"Enable live actions"}
      </button>
    </div>
    <dialog ref={dialog} aria-labelledby="enable-live" className={ui.dialog}>
      <div className={ui.card}>
        <h2 id="enable-live">Enable live actions for {rep.shortName}?</h2>
        <p>You’ll stay signed in as {managerName}. You can update {rep.shortName}’s HubSpot records and use connected tools. Calls and invitations need a separate confirmation.</p>
        <p>Practice edits will be cleared. Live mode stays on when you switch reps.</p>
        <div className={ui.row}>
          <button type="button" className={ui.secondary} onClick={()=>dialog.current?.close()}>Stay in simulation</button>
          <button type="button" className={ui.primary} onClick={()=>{dialog.current?.close();setMode("live")}}>Go live for {rep.shortName}</button>
        </div>
      </div>
    </dialog>
  </section>;
}
