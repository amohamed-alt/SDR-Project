"use client";

import {useCallback, useId, useRef, useState} from "react";
import {Check, ChevronDown, Copy, EyeOff, KeyRound, ShieldCheck} from "lucide-react";
import {SDR_OWNERS, type SdrKey} from "@/lib/sdr-owners";
import type {WorkspaceActor} from "@/lib/workspace-auth";
import styles from "./TeamAccess.module.css";

type Access=Record<WorkspaceActor,boolean>;
type Props={
  access?:Partial<Access>;onChange:(access:Access)=>void;
  pinsPaused?:boolean;googleReady?:boolean;onPause:(paused:boolean)=>Promise<void>;
};
const actors:WorkspaceActor[]=["manager", ...Object.keys(SDR_OWNERS) as SdrKey[]];

export function usesWorkGoogle(actor:WorkspaceActor,paused?:boolean) {
  return !!paused&&(actor==="manager"||actor==="daniel"||actor==="marita");
}

export function TeamAccess({access,onChange,pinsPaused=false,googleReady,onPause}:Props) {
  const panel=useId();
  const [open,setOpen]=useState(false);
  const [reviewMode,setReviewMode]=useState(false);
  const [selected,select]=useState<WorkspaceActor>();
  const [pending,setPending]=useState(false);
  const [issued,setIssued]=useState("");
  const [message,setMessage]=useState("");
  const locked=useRef(false);
  const codeRef=useRef<HTMLElement>(null);
  const controls=useRef<Partial<Record<WorkspaceActor,HTMLButtonElement|null>>>({});
  const focusAction=useCallback((node:HTMLButtonElement|null)=>{node?.focus()},[]);
  const issuedCount=actors.filter(actor=>access?.[actor]).length;
  const known=actors.every(actor=>typeof access?.[actor]==="boolean");

  function clear() {
    setReviewMode(false);
    select(undefined);
    setIssued("");
    setMessage("");
  }
  async function toggleMode() {
    if(locked.current||selected||!reviewMode||(!pinsPaused&&!googleReady))return;
    locked.current=true;
    setPending(true);
    setMessage("");
    try {
      await onPause(!pinsPaused);
      clear();
    } catch {
      setMessage("Could not confirm the sign-in change. Refresh to check the current setting.");
    } finally {
      locked.current=false;
      setPending(false);
    }
  }
  function dismiss() {
    clear();
    if(selected)requestAnimationFrame(()=>controls.current[selected]?.focus());
  }
  async function issue(actor:WorkspaceActor) {
    if(locked.current||selected!==actor||issued||reviewMode||usesWorkGoogle(actor,pinsPaused))return;
    locked.current=true;
    setPending(true);
    setMessage("");
    try {
      const response=await fetch("/api/workspace/session",{
        method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"rotate",actor,confirm:true})
      });
      if(response.status===401||response.status===403){
        setMessage("Sign in again as Abdullah to manage access.");
        return;
      }
      if(!response.ok)throw Error();
      const data=await response.json();
      if(typeof data?.code!=="string"||!data.code||data.access?.[actor]!==true)throw Error();
      setIssued(data.code);
      onChange(data.access);
    } catch {
      setMessage("Could not confirm the change. Refresh and check the account before trying again.");
    } finally {
      locked.current=false;
      setPending(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued);
      if(codeRef.current?.textContent===issued)setMessage("Code copied.");
    } catch {
      if(codeRef.current?.textContent!==issued)return;
      const range=document.createRange();
      range.selectNodeContents(codeRef.current);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      setMessage("Copy the selected code manually.");
    }
  }

  return <section className={styles.access} aria-label="Team sign-in codes">
    <button type="button" className={styles.toggle} disabled={pending}
      aria-label="Team access" aria-expanded={open} aria-controls={panel}
      onClick={()=>{clear();setOpen(!open)}}>
      <ShieldCheck size={21} aria-hidden/> Team access
      <span className={styles.count}>{pinsPaused?"Work Google sign-in":known?issuedCount+" / "+actors.length+" codes set":"Sign-in codes"}</span>
      <ChevronDown className={styles.chevron} size={18} aria-hidden/>
    </button>
    <div id={panel} hidden={!open} className={styles.body}>
      <p role="status">{pinsPaused?"Abdullah, Marita and Daniel use their work Google accounts. Their codes are paused.":"Each person signs in with their own code. You can replace a code here if someone loses it."}</p>
      {(pinsPaused||googleReady!==undefined)&&<div className={styles.mode}>
        {reviewMode?<div className={styles.review} aria-busy={pending}>
          <strong>{pinsPaused?"Restore sign-in codes?":"Pause sign-in codes?"}</strong>
          <p>{pinsPaused?"Abdullah, Marita and Daniel will use their previous codes again.":"Abdullah, Marita and Daniel will sign in with their verified work Google accounts. You can restore their existing codes here."}</p>
          <div className={styles.actions}>
            <button type="button" className={styles.outline} ref={focusAction} disabled={pending} onClick={clear}>Cancel</button>
            <button type="button" className={styles.confirm} disabled={pending} onClick={toggleMode}>
              {pending?"Saving…":pinsPaused?"Confirm restore":"Confirm pause"}
            </button>
          </div>
          {message&&<span role="alert">{message}</span>}
        </div>:<div className={styles.actions}>
          <button type="button" className={styles.outline} disabled={pending||!!selected||(!pinsPaused&&!googleReady)}
            onClick={()=>{setMessage("");setReviewMode(true)}}>{pinsPaused?"Restore codes":"Pause codes and use Google"}</button>
          {!pinsPaused&&!googleReady&&<small>Google sign-in is unavailable.</small>}
        </div>}
      </div>}
      <ul>
        {actors.map(actor=>{
          const manager=actor==="manager";
          const name=manager?"Abdullah":SDR_OWNERS[actor].shortName;
          if(usesWorkGoogle(actor,pinsPaused))return <li key={actor}>
            <div className={styles.user}>
              <span className={styles.identity}><b>{name}</b><small>{manager?"Manager · You":SDR_OWNERS[actor].brand}</small></span>
              <span className={styles.ready}><ShieldCheck size={14} aria-hidden/>Work Google account</span>
            </div>
          </li>;
          const configured=access?.[actor];
          const active=selected===actor;
          const action=configured?"Replace code":"Issue code";
          return <li key={actor}>
            <div className={styles.user}>
              <span className={styles.identity}><b>{name}</b><small>{manager?"Manager · You":SDR_OWNERS[actor].brand}</small></span>
              <span className={configured?styles.ready:styles.missing}>
                {configured&&<Check size={14} aria-hidden/>}
                {configured===undefined?"Status unavailable":configured?"Code set":"No code yet"}
              </span>
              <button type="button" className={styles.outline} ref={node=>{controls.current[actor]=node}}
                disabled={configured===undefined||pending||reviewMode||!!selected&&!active} aria-expanded={active}
                aria-label={action+" for "+name} hidden={active}
                onClick={()=>{setMessage("");select(actor)}}><KeyRound size={15} aria-hidden/>{action}</button>
            </div>
            {active&&(issued?
              <div className={styles.result}>
                <strong>New code for {name}</strong>
                <p>{manager?"Keep your manager code private.":"Share this only with "+name+"."} Save it now. Once hidden, it can’t be shown again.</p>
                <div className={styles.actions}>
                  <code ref={codeRef} dir="ltr" translate="no" data-private="true">{issued}</code>
                  <button className={styles.confirm} type="button" ref={focusAction} onClick={copy}><Copy size={15} aria-hidden/>Copy code</button>
                  <button className={styles.outline} type="button" onClick={dismiss}><EyeOff size={15} aria-hidden/>Hide</button>
                </div>
                <span role="status">{message}</span>
              </div>:
              <div className={styles.review} aria-busy={pending}>
                <strong>{configured?"Replace the code for ":"Issue a code for "}{name}?</strong>
                <p>{configured?"The previous code will stop working immediately. ":""}
                  {manager?"Your other workspace sessions will close. This one stays signed in.":
                    configured?name+" will need to sign in again.":"Only "+name+" should receive this code."}</p>
                <div className={styles.actions}>
                  <button type="button" className={styles.outline} ref={focusAction} disabled={pending} onClick={dismiss}>Cancel</button>
                  <button type="button" className={styles.confirm} disabled={pending} onClick={()=>issue(actor)}>
                    {pending?"Issuing…":configured?"Confirm replacement":"Confirm issue"}
                  </button>
                </div>
                {message&&<span role="alert">{message}</span>}
              </div>)}
          </li>;
        })}
      </ul>
    </div>
  </section>;
}
