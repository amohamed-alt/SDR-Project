"use client";

import {useState} from "react";
import {caseOptions,sampleText,type ExampleId} from "@/lib/conversation-kit";
import type {ReplyEvidence} from "@/lib/reply-options";
import type {OutreachLanguage} from "@/lib/outreach-copy";
import local from "./ContactOpening.module.css";

type Props={
 owner:string;country?:string;channel:string;matched?:ReplyEvidence["pack"];
 suggested:ExampleId;language:OutreachLanguage;busy:boolean;
};

// A reply can explicitly ask for a different example. These two local
// choices never change the sent record or reopen an outreach sequence.
export function ReplyExample({owner,country,channel,matched,suggested,language,busy}:Props){
 const [selected,select]=useState(()=>matched??{example:suggested,language});
 const [notice,notify]=useState("");
 const text=sampleText(owner,selected.example,selected.language,country);
 const changed=matched&&(selected.example!==matched.example||selected.language!==matched.language);
 const choose=(next:typeof selected)=>{select(next);notify("")};
 return <div role="group" aria-label="Requested example" className={local.signals}>
   <strong>Example only · {channel}</strong>
   <small>{!matched?"No matching example":changed?"Your selection":"Matched draft topic"} · Wording can change. Check against their request. Outreach stays paused.</small>
   <div className={local.picker}>
     <label>Example to copy
       <select disabled={busy} value={selected.example} onChange={e=>choose({...selected,example:e.currentTarget.value as ExampleId})}>
         {caseOptions.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
       </select>
     </label>
     <label>Example language
       <select disabled={busy} value={selected.language} onChange={e=>choose({...selected,language:e.currentTarget.value as OutreachLanguage})}>
         <option value="en">English</option><option value="ar">Arabic</option>
       </select>
     </label>
   </div>
   <p dir={selected.language==="ar"?"rtl":"ltr"} lang={selected.language} style={{whiteSpace:"pre-line"}}>{text}</p>
   <div><button type="button" disabled={busy} onClick={async()=>{
     try{await navigator.clipboard.writeText(text);notify("Example copied. Nothing sent. Outreach remains paused.");}
     catch{notify("Select the example to copy it manually.");}
   }}>Copy example</button>
   {matched&&changed&&<button type="button" disabled={busy} onClick={()=>choose(matched)}>Restore matched draft</button>}</div>
   {notice&&<small role="status">{notice}</small>}
 </div>;
}
