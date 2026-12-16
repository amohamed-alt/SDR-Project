"use client";

import {useState} from "react";
import {caseOptions,type ExampleId} from "@/lib/conversation-examples";
import type {OutreachLanguage} from "@/lib/outreach-copy";
import {choices,proposeLine} from "@/lib/reply-coach";
import local from "./ContactOpening.module.css";

type Props={
 owner:string;country?:string;signal:"process"|"need";language:OutreachLanguage;
 example:ExampleId;busy:boolean;allowCopy?:boolean;
};

export function ReplyCoach({owner,country,signal,language,example,busy,allowCopy}:Props){
 const points=choices(owner,signal);
 const [topic,set]=useState<string>(points[0].id);
 const [lang,select]=useState(language);
 const [notice,notify]=useState("");
 const line=proposeLine(owner,signal,topic,lang,country??"",example);
 if(!line)return null;
 const copy=async()=>{
   try{await navigator.clipboard.writeText(line);notify("Copied for review. Nothing sent.")}
   catch{notify("Select the line to copy it.")}
 };
 return <div className={local.signals} role="group" aria-label="Reply rehearsal">
   <strong>{signal==="process"?"Acknowledge their process":"Try one next step"}</strong>
   <small>{signal==="process"?"They described a step. Check that this idea fits before mentioning it.":
    owner==="daniel"?"Use only the point they raised. For different scores, try the sample check below.":"Use only the point they raised. For repeated questions, try the sample interview note."}</small>
   <div className={local.picker}>
     <label>Relevant point
       <select value={topic} disabled={busy} onChange={e=>{set(e.currentTarget.value);notify("")}}>
         {points.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
       </select>
     </label>
     <label>Reply language
       <select value={lang} disabled={busy} onChange={e=>{select(e.currentTarget.value==="ar"?"ar":"en");notify("")}}>
         <option value="en">English</option><option value="ar">Arabic</option>
       </select>
     </label>
   </div>
   {topic==="worked"&&<small>Fictional answer · {caseOptions.find(x=>x.id===example)?.label}. Check the example fits before sharing.</small>}
   <p aria-label="Suggested line" dir={lang==="ar"?"rtl":"ltr"} lang={lang}>{line}</p>
   {allowCopy&&signal==="need"&&<div><button disabled={busy} type="button" onClick={copy}>Copy reply</button></div>}
   <small role="status">{notice||"Rehearsal only · no AI credits"}</small>
 </div>;
}
