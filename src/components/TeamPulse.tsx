"use client";

import {useEffect} from "react";
import type {Area} from "@/lib/team-presence";

// Only a fixed area label and elapsed foreground time leave the browser.
export function TeamPulse({area}:{area:Area}){
  useEffect(()=>{
    let last=performance.now(),active=last;
    const visible=()=>document.visibilityState==="visible"&&document.hasFocus();
    let counting=visible();
    const beat=(flush=false)=>{
      const now=performance.now();
      const ms=counting?Math.min(now,active+90_000)-last:0;
      last=now;
      if(!counting||ms<0||ms>35000)return;
      void fetch("/api/workspace/team-presence",{method:"POST",keepalive:flush,
        headers:{"Content-Type":"application/json"},body:JSON.stringify({area,elapsedMs:Math.min(32000,Math.round(ms))})}).catch(()=>{});
    };
    const resume=()=>{
      const now=performance.now();
      if(now-active>90_000)last=now;
      active=now;
    };
    const focus=()=>{
      if(counting===visible())return;
      if(counting)beat(true);
      counting=visible();last=active=performance.now();
      if(counting)beat();
    };
    const events=["pointerdown","keydown","scroll","pointermove"] as const;
    for(const e of events)window.addEventListener(e,resume,{passive:true,capture:true});
    document.addEventListener("visibilitychange",focus);
    window.addEventListener("focus",focus);
    window.addEventListener("blur",focus);
    beat();
    const timer=setInterval(()=>beat(),30000);
    return ()=>{
      clearInterval(timer);beat(true);
      for(const e of events)window.removeEventListener(e,resume,true);
      document.removeEventListener("visibilitychange",focus);
      window.removeEventListener("focus",focus);
      window.removeEventListener("blur",focus);
    };
  },[area]);
  return null;
}
