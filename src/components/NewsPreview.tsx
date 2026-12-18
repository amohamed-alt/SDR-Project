"use client";
import {useState,type FormEvent} from "react";
import type {DraftChecks} from "@/lib/draft-structure";
import {replyDraft} from "@/lib/draft-asks";
import {exampleDraft} from "@/lib/example-draft";
import {caseOptions} from "@/lib/conversation-examples";
import {workedReply} from "@/lib/worked-reply";
import {ExternalLink,Mail,MessageCircle,Search,Phone,MessagesSquare} from "lucide-react";
import {repBrand,repLabel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import {localOpening} from "@/lib/local-opening";
import styles from "./WorkspaceTools.module.css";

const markets=[
 ["AE","UAE"],["SA","Saudi Arabia"],["EG","Egypt"],
 ["KW","Kuwait"],["QA","Qatar"],["BH","Bahrain"],
 ["OM","Oman"],["JO","Jordan"],["LB","Lebanon"]
] as const;
const triggers={
 hiring:"Hiring",graduates:"Graduate programmes",
 expansion:"Expansion",leadership:"Leadership change"
};
const noNews={
 skipped:"News search skipped.",
 empty:"No source matched the company, a hiring signal and a date in the last 90 days. Check the company domain in HubSpot.",
 missing_domain:"Add the company's official domain to search.",
 unavailable:"News search is temporarily unavailable.",
 limit:"Daily news search limit reached.",
 disabled:"News search is disabled."
};
export type NewsResult={
 source:{url:string;title:string;date:string;kind:keyof typeof triggers;publisher?:"company"|"linkedin"|"press"}|null;
 newsStatus:"found"|keyof typeof noNews;
 newsReason?:string;
};
type Preview=NewsResult & {
 offline?:boolean;
 drafts:Record<"daniel"|"marita",{draft:DraftSet;reply?:DraftSet;local:boolean;localChannels?:string[];newsChannels?:string[];cached?:boolean;checks?:DraftChecks;issue?:"limit"|"validation"|"unavailable"}>;
};

const explain={
 setting:"AI example with a reviewed opening. The original repeated the example or included extra instructions or a question.",
 trimmed:"Kept the AI observation and removed a second question.",
 format:"Local copy used. The channel format or language did not pass review.",
 voice:"Local copy used. The generated text mixed the two products or speakers.",
 sample:"Local copy used. The two decisions or interview note did not form a usable example.",
 role:"Local copy used. The draft put a hiring action or check with the wrong person.",
 context:"Local copy used. This message needed context the recipient may not have.",
 quality:"Local copy used. Wording, context or evidence did not pass review.",
 question:"Kept the AI body. The reply version uses a reviewed question."
};
const fallback={
 limit:"Daily preview limit reached. Local copy used.",
 validation:"The draft did not pass review. Local copy used.",
 unavailable:"AI or saved drafts were unavailable. Local copy used."
};
const labels={subject:"Subject",call:"Call",email:"Email",linkedin:"LinkedIn",whatsapp:"WhatsApp"};
function DraftReview({result}:{result:Preview}){
 if(result.offline||!Object.values(result.drafts).some(p=>p.checks||p.issue||typeof p.cached==="boolean"))return null;
 return <details className={styles.draftChecks}>
  <summary>Draft checks</summary>
  {(["daniel","marita"] as const).map(owner=>{
   const {cached,checks,issue}=result.drafts[owner],name=repLabel(owner,"en");
   return <div key={owner}>
    <b>{name} · {issue?fallback[issue]:cached?"Reused from cache":"New AI response"}</b>
    {(Object.keys(labels) as (keyof DraftSet)[]).map(k=>{
     const code=checks?.[k];
     return code?<p key={k}>{name} · {labels[k]} — {explain[code]}</p>:null;
    })}
   </div>;
  })}
  <small>AI counts include accepted examples with a reviewed opening or question. Review names, details and the ask before use.</small>
 </details>;
}

function countLocal(data:Preview){
 return Object.values(data.drafts).reduce((n,p)=>n+(p.local?4:new Set([...(p.localChannels??[]),...(p.newsChannels??[])]).size),0);
}
export function NewsEvidence({result}:{result:NewsResult}){
 const {source,newsStatus,newsReason}=result;
 if(!source){
   const reason=newsReason||(newsStatus==="found"?noNews.empty:noNews[newsStatus]??noNews.empty);
   return <p className={styles.warning}>{reason} The draft uses a work example.</p>;
 }
 const publisher=source.publisher==="linkedin"?"LinkedIn company post":source.publisher==="press"?"Press coverage":
   source.publisher==="company"?"Company website":"Public source";
 return <div className={styles.newsEvidence}>
   <strong>{triggers[source.kind]??"Company news"}</strong>
   <span>{publisher}</span>
   <time dir="ltr" dateTime={source.date}>{source.date}</time>
   <a href={source.url} target="_blank" rel="noreferrer" style={{overflowWrap:"anywhere"}}><bdi>{source.title}</bdi><ExternalLink size={15} aria-hidden/></a>
   {newsReason&&source.publisher!=="company"&&<small>{newsReason}</small>}
 </div>;
}

export function NewsPreview({onChecked}:{lang?:OutreachLanguage;onChecked:()=>void}){
 const [domain,setDomain]=useState("");
 const [country,setCountry]=useState("AE");
 const [language,setLanguage]=useState<OutreachLanguage>("en");
 const [searchNews,setSearchNews]=useState(true);
 const [caseId,setCaseId]=useState("");
 const [meeting,setMeeting]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<number>();
 const [result,setResult]=useState<Preview>();
 const [name,setName]=useState("");
 const validName=!name.trim()||(language==="ar"?/^[\u0621-\u064a\u064b-\u065f -]+$/u:/^[\p{Script=Latin}'’ -]+$/u).test(name.trim());
 const show=(body:string)=>localOpening(body,language,validName?name.trim():"","");
 const practiceCase=!searchNews&&result?caseOptions.find(c=>c.id===caseId):undefined;
 const clear=()=>{setError(undefined);setResult(undefined);setName("")};
 function localPreview(){
  const selected=caseOptions.find(c=>c.id===caseId);
  if(busy||searchNews||!selected)return;
  const practice=(owner:"daniel"|"marita")=>{
    const person={owner,country},draft=exampleDraft(person,selected.id,language);
    return {draft,reply:replyDraft(person,language,draft,undefined,selected.id),local:true};
  };
  clear();
  setResult({offline:true,source:null,newsStatus:"skipped",drafts:{daniel:practice("daniel"),marita:practice("marita")}});
 }
 async function preview(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(busy)return;
   const site=domain.trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
   clear();
   if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(site)){setError(400);return}
   setBusy(true);
   try{
     const response=await fetch("/api/workspace/preview",{
       method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({domain:site,country,lang:language,...(searchNews?{}:{research:false,...(caseId?{caseId}:{})})})
     });
     if(!response.ok){setError(response.status);return}
     setResult(await response.json());
   }catch{setError(503)}
   finally{setBusy(false);onChecked()}
 }
 const direction=language==="ar"?"rtl":"ltr";
 return <details className={styles.newsPreview}>
   <summary>Preview without sending · Daniel and Marita across four channels</summary>
   <div className={styles.previewBody}>
     <small>Up to two draft requests. Preview sends no messages and makes no HubSpot changes.</small>
     <label className={styles.inline}><input type="checkbox" checked={searchNews} disabled={busy}
       onChange={e=>{setSearchNews(e.target.checked);clear()}}/>Check the company website, indexed LinkedIn posts and supported news outlets</label>
     {!searchNews&&<label className={styles.row}>Work example
       <select disabled={busy} value={caseId} onChange={e=>{setCaseId(e.target.value);clear()}}>
        <option value="">Choose from company context</option>
        {caseOptions.map(({id,label})=><option key={id} value={id}>{label}</option>)}
       </select>
       <small>Illustration only. No vacancy or customer reference is implied.</small>
     </label>}
     <form className={styles.previewForm} onSubmit={preview} onChange={clear}>
       <label>Company domain
         <input dir="ltr" inputMode="url" placeholder="example.com" autoComplete="off" autoCapitalize="none" spellCheck={false}
           required maxLength={253} disabled={busy} value={domain} onChange={e=>setDomain(e.target.value)}/>
       </label>
       <label>Country
         <select disabled={busy} value={country} onChange={e=>setCountry(e.target.value)}>
           {markets.map(([code,name])=><option key={code} value={code}>{name}</option>)}
         </select>
       </label>
       <label>Draft language
         <select disabled={busy} value={language} onChange={e=>setLanguage(e.target.value as OutreachLanguage)}>
           <option value="en">English</option><option value="ar">Arabic</option>
         </select>
       </label>
       <button className={styles.primary} type="submit" disabled={busy||!domain.trim()}>
         <Search size={16} aria-hidden/>{searchNews?"Search & preview":"Preview without news"}
       </button>
     </form>
     {!searchNews&&caseId&&<button type="button" className={styles.secondary} disabled={busy} onClick={localPreview}>Free preview · no domain required</button>}
     {error&&<p role="alert" className={styles.warning}>{
       error===400||error===422?"Enter only the company domain, such as example.com.":
       error===401||error===403?"Sign in as a manager to preview drafts.":
       error===429?"Usage limit reached. Check the counters above.":
       "Preview is unavailable. Please try again later."
     }</p>}
     <div role="status">{busy?(searchNews?"Checking company news and preparing drafts…":"Preparing example drafts…"):
       result?.offline?"Local examples · no credits used. Company domain and news are ignored.":result?<NewsEvidence result={result}/>:null}</div>
     {result&&!result.offline&&<small>Channel drafts · {8-countLocal(result)} AI-generated · {countLocal(result)} local. Counts include reused drafts.</small>}
      {result&&<DraftReview result={result}/>}
     {result&&<div className={styles.row}>
       <label>First name for this preview
         <input dir={direction} lang={language} value={name} maxLength={40} autoComplete="off"
           onChange={e=>setName(e.target.value)} placeholder={language==="ar"?"سعود":"Saud"}/>
       </label>
       {result.drafts.daniel.reply&&result.drafts.marita.reply&&<label>Closing question
         <select value={meeting?"meeting":"reply"} onChange={e=>setMeeting(e.target.value==="meeting")}>
           <option value="reply">Reply</option><option value="meeting">Meet · 10 min</option>
         </select>
       </label>}
       <small>{validName?"Optional · stays in this tab. Editing it uses no credits.":"Enter the first name in "+(language==="ar"?"Arabic.":"English.")}</small>
     </div>}
     {practiceCase&&<details className={styles.draftChecks}>
       <summary>After a buyer names a need · two sample replies</summary>
       <small>Fictional answers for {practiceCase.label}. Use only the need they raised. No AI request or send.</small>
       <div className={styles.workedReplies}>
         <div><b>Daniel · Evalufy · Reviewers give different scores</b>
           <p lang={language} dir={direction}>{workedReply("daniel",practiceCase.id,language,country)}</p></div>
         <div><b>Marita · Talentera · Interviewers repeat questions</b>
           <p lang={language} dir={direction}>{workedReply("marita",practiceCase.id,language,country)}</p></div>
       </div>
     </details>}
     {result&&<div className={styles.previewGrid}>{(["daniel","marita"] as const).map(owner=>{
       const {draft:original,reply,local,localChannels,newsChannels}=result.drafts[owner];
       const draft=!meeting&&reply?reply:original;
       return <article key={owner}>
         <h3>{repLabel(owner,"en")} · <bdi>{repBrand(owner,"en")}</bdi></h3>
         {local&&!result.offline&&<p className={styles.warning}>{newsChannels?.length?"Local examples. Channels using the source are marked.":"Local draft using a work example, without news."}</p>}
         {draft.call&&<>
           <strong className={styles.inline}><Phone size={16} aria-hidden/>Call opener</strong>
           {!local&&localChannels?.includes("call")&&<small>Local draft · no news used</small>}
           <p dir={direction} lang={language}>{show(draft.call)}</p>
          </>}
          <strong className={styles.inline}><MessageCircle size={16} aria-hidden/>WhatsApp</strong>
         {!local&&localChannels?.includes("whatsapp")&&<small>Local draft · no news used</small>}
         {newsChannels?.includes("whatsapp")&&<small>Local draft · company news</small>}
         <p dir={direction} lang={language}>{show(draft.whatsapp)}</p>
         <strong className={styles.inline}><Mail size={16} aria-hidden/>Email</strong>
         <b dir={direction} lang={language}>{draft.subject}</b>
         {!local&&localChannels?.includes("email")&&<small>Local draft · no news used</small>}
         {newsChannels?.includes("email")&&<small>Local draft · company news</small>}
         <p dir={direction} lang={language}>{show(draft.email)}</p>
          {draft.linkedin&&<>
           <strong className={styles.inline}><MessagesSquare size={16} aria-hidden/>LinkedIn</strong>
           {!local&&localChannels?.includes("linkedin")&&<small>Local draft · no news used</small>}
           <p dir={direction} lang={language}>{show(draft.linkedin)}</p>
          </>}
       </article>;
     })}</div>}
   </div>
 </details>;
}
