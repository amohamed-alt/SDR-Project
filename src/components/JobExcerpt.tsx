"use client";

import {useState} from "react";
import type {OutreachLanguage} from "@/lib/outreach-copy";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {jobOpening,jobSources} from "@/lib/job-opening";
import local from "./ContactOpening.module.css";
import styles from "./WorkspaceTools.module.css";

export function JobExcerpt({task,language,disabled,current,apply}:{
 task:WorkspaceTask;language:OutreachLanguage;disabled:boolean;current:string;apply:(opening:string)=>void;
}){
 const [phrase,setPhrase]=useState("");
 const [source,setSource]=useState("");
 const links=jobSources(task);
 const text=jobOpening(phrase,language);
 const ready=!!text&&links.includes(source);
 const ar=language==="ar";
 if(!links.length)return null;
 return <details className={local.excerpt}>
   <summary>Use a published job description <span>No AI credits</span></summary>
   <small>Open the source and check the employer. Use a short duty that fits the example in this draft. Skip if unsure.</small>
   <div className={local.links}>{links.map(url=><a href={url} target="_blank" rel="noreferrer" key={url}
    title={url} onClick={()=>setSource("")}>{new URL(url).hostname} ↗</a>)}</div>
   <label>Exact phrase in {ar?"Arabic":"English"} · 2–20 words
    <input autoComplete="off" spellCheck={false} disabled={disabled} lang={language} dir={ar?"rtl":"ltr"}
      value={phrase} maxLength={100} onChange={ev=>{setPhrase(ev.target.value);setSource("")}}/>
   </label>
   {phrase&&!text&&<small role="alert">Use a short phrase in one language. Omit links, dates, names, contacts and sentence punctuation.</small>}
   {text&&<p lang={language} dir={ar?"rtl":"ltr"}>{text}</p>}
   {text&&links.map(url=><label key={url} className={local.review}>
    <input type="checkbox" disabled={disabled} checked={source===url} onChange={e=>setSource(e.target.checked?url:"")}/>
    <span>I checked this wording today for {task.company} on {new URL(url).hostname}. No personal details.</span>
   </label>)}
   <button type="button" className={styles.light} disabled={!ready||disabled||current===text}
     onClick={()=>{if(ready&&(!current||window.confirm("Replace the current personal opening?")))apply(text)}}>
     {ready&&current===text?"Applied to personal opening":"Use as opening"}
   </button>
   <small>Rep check only. The source stays here. Review the full message for fit before sending.</small>
 </details>;
}
