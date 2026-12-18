"use client";
import {useEffect,useRef,useState} from "react";
import {CheckCircle2,Coins,KeyRound,ShieldCheck} from "lucide-react";
import {defaultLimits,maxDailyCredits,phonePrice,type PhoneLimits,type PhoneSettings} from "@/lib/phone-lookup";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import ui from "./WorkspaceTools.module.css";
import s from "./PhoneCredits.module.css";

const endpoint="/api/workspace/phones/settings";
const owners=["marita","daniel"] as const;
function valid(value:PhoneSettings){
  return typeof value?.connected==="boolean"&&owners.every(owner=>Number.isFinite(value.usage?.[owner]?.limit));
}

export function PhoneCredits(){
  const [state,set]=useState<PhoneSettings>();
  const [readAttempt,retryRead]=useState(0);
  const [limits,edit]=useState<PhoneLimits>(defaultLimits);
  const [busy,lock]=useState(false),[connecting,connect]=useState(false),[price,confirm]=useState(false);
  const [note,tell]=useState(""),[error,report]=useState("");
  const key=useRef<HTMLInputElement>(null),pending=useRef(false);
  function apply(data:PhoneSettings){
    if(!valid(data))throw Error();
    set(data);edit({marita:data.usage.marita.limit,daniel:data.usage.daniel.limit});
  }
  useEffect(()=>{
    const req=new AbortController();
    void fetch(endpoint,{signal:req.signal,cache:"no-store",redirect:"error"}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!req.signal.aborted)apply(data);
    }).catch(()=>{if(!req.signal.aborted)report("Phone settings unavailable.");});
    return ()=>req.abort();
  },[readAttempt]);
  async function submit(action:"balance"|"connect"|"limits"|"disconnect"){
    if(pending.current)return;
    if(action==="disconnect"&&!window.confirm("Turn off paid lookups for both reps and remove the saved key? Cached results and daily usage stay available."))return;
    if(action==="connect"&&(!price||!key.current?.value.trim())){report("Enter the API key and verify the rate.");return;}
    pending.current=true;lock(true);report("");tell("");
    try{
      const body=action==="connect"?{action,key:key.current?.value.trim(),price:phonePrice,limits}:
        action==="disconnect"?{action,confirm:true}:{action,limits};
      const req=action==="balance"?fetch(endpoint+"?check=balance",{cache:"no-store",redirect:"error"}):
        fetch(endpoint,{method:"POST",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if(key.current)key.current.value="";
      const res=await req;
      const data=await res.json();
      if(!res.ok){report(data.error||"Could not confirm phone settings.");return;}
      apply(data);connect(false);confirm(false);
      tell(action==="connect"?"lemlist connected. Balance verified without a paid lookup.":
        action==="disconnect"?"Disconnected. Revoke the key in lemlist if it is no longer needed.":
        action==="balance"?"Balance and daily usage refreshed.":"Daily limits saved.");
    }catch{report("Could not confirm the change. Reload settings before trying again.");}
    finally{pending.current=false;lock(false);}
  }
  return <section className={ui.card+" "+s.panel} aria-label="Phone credits">
    <div className={ui.row}>
      <h2 className={ui.inline}><Coins size={19} aria-hidden/>lemlist · Phone credits</h2>
      {state&&<span className={s.flag} data-ok={state.connected&&!state.paused}>
        {state.paused?"Price review required":state.connected?"Connected":"Paid lookup off"}</span>}
    </div>
    {state?<><small>One phone costs {phonePrice} credits on this plan. Each limit resets at midnight in Riyadh. Saved results are free.</small>
      <div className={s.limits}>{owners.map(owner=>{
        const u=state.usage[owner],label=SDR_OWNERS[owner].shortName;
        return <div className={s.budget} key={owner}>
          <div className={ui.row}><strong>{label}</strong><small>{u.remaining} of {u.limit} left</small></div>
          <progress aria-label={label+" credit usage"} value={u.used+u.reserved} max={Math.max(1,u.limit,u.used+u.reserved)}/>
          <small>{u.used} used · {u.reserved} reserved</small>
          <label>Daily credits for {label}
            <select disabled={busy} value={limits[owner]} onChange={event=>edit({...limits,[owner]:Number(event.target.value)})}>
              {Array.from({length:maxDailyCredits/phonePrice+1},(_,i)=><option key={i} value={i*phonePrice}>
                {i===0?"0 · Pause paid search":i*phonePrice+" · "+i+(i===1?" number":" numbers")}</option>)}
            </select>
          </label>
        </div>;
      })}</div>
      {state.paused&&<p className={ui.warning}>The observed credit change exceeded the expected price. Check lemlist history before reconnecting.</p>}
      {state.balance!==undefined&&<strong className={s.status}><CheckCircle2 size={16} aria-hidden/>Team balance · {state.balance.toLocaleString("en-US")} credits</strong>}
      {connecting?<div className={s.note}>
        <label>lemlist API key<input className={s.key} ref={key} type="password" autoComplete="new-password" spellCheck={false} disabled={busy} maxLength={512}/></label>
        <small>The server stores the key encrypted. Reps can request phone lookups only. No campaigns or email enrichment.</small>
        <label className={s.check}><input type="checkbox" checked={price} onChange={event=>confirm(event.target.checked)} disabled={busy}/>
          <span>I checked the team’s lemlist history. Find phone number costs 20 credits per result.</span></label>
        <div className={ui.row}>
          <button type="button" className={ui.secondary} disabled={busy} onClick={()=>{connect(false);confirm(false);report("");}}>Cancel</button>
          <button type="button" className={ui.primary} disabled={busy||!price} onClick={()=>submit("connect")}><ShieldCheck size={16} aria-hidden/>Verify balance & connect</button>
        </div></div>:<div className={ui.row}>
        <button type="button" className={state.connected?ui.secondary:ui.primary} disabled={busy}
          onClick={()=>{connect(true);tell("");report("");}}><KeyRound size={16} aria-hidden/>{state.connected?"Replace API key":"Connect lemlist"}</button>
        {state.connected&&<>
          <button type="button" className={ui.light} disabled={busy} onClick={()=>submit("balance")}>Check balance</button>
          <button type="button" className={ui.light} disabled={busy} onClick={()=>submit("disconnect")}>Disconnect lemlist</button>
          <button type="button" className={ui.primary} disabled={busy||owners.every(o=>state.usage[o].limit===limits[o])}
            onClick={()=>submit("limits")}>Save limits</button></>}
      </div>}
    </>:!error&&<small>Reading phone credit limits…</small>}
    {(busy||note)&&<small role="status">{busy?"Checking settings…":note}</small>}
    {error&&<p className={ui.warning} role="alert">{error}</p>}
    {!state&&error&&<div><button type="button" className={ui.secondary}
      onClick={()=>{report("");retryRead(n=>n+1)}}>Retry phone settings</button></div>}
  </section>;
}
