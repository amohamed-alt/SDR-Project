"use client";
import {useState,type FormEvent} from "react";
import {ExternalLink,Mail,MessageCircle,Search} from "lucide-react";
import {repBrand,repLabel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import {localOpening} from "@/lib/local-opening";
import styles from "./OutreachHome.module.css";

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
 drafts:Record<"daniel"|"marita",{draft:Pick<DraftSet,"email"|"subject"|"whatsapp">;local:boolean;localChannels?:string[];newsChannels?:string[]}>;
};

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
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<number>();
 const [result,setResult]=useState<Preview>();
 const [name,setName]=useState("");
 const validName=!name.trim()||(language==="ar"?/^[\u0621-\u064a\u064b-\u065f -]+$/u:/^[\p{Script=Latin}'’ -]+$/u).test(name.trim());
 const show=(body:string)=>localOpening(body,language,validName?name.trim():"","");
 const clear=()=>{setError(undefined);setResult(undefined);setName("")};
 async function preview(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(busy)return;
   const site=domain.trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
   clear();
   if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(site)){setError(400);return}
   setBusy(true);
   try{
     const response=await fetch("/api/workspace/preview",{
       method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({domain:site,country,lang:language,...(searchNews?{}:{research:false})})
     });
     if(!response.ok){setError(response.status);return}
     setResult(await response.json());
   }catch{setError(503)}
   finally{setBusy(false);onChecked()}
 }
 const direction=language==="ar"?"rtl":"ltr";
 return <details className={styles.newsPreview}>
   <summary>Preview without sending · Daniel and Marita’s WhatsApp and email drafts</summary>
   <div className={styles.previewBody}>
     <small>Up to two draft requests. Preview sends no messages and makes no HubSpot changes.</small>
     <label className={styles.inline}><input type="checkbox" checked={searchNews} disabled={busy}
       onChange={e=>{setSearchNews(e.target.checked);clear()}}/>Check the company website, indexed LinkedIn posts and supported news outlets</label>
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
     {error&&<p role="alert" className={styles.warning}>{
       error===400||error===422?"Enter only the company domain, such as example.com.":
       error===401||error===403?"Sign in as a manager to preview drafts.":
       error===429?"Usage limit reached. Check the counters above.":
       "Preview is unavailable. Please try again later."
     }</p>}
     <div role="status">{busy?"Checking company news and preparing drafts…":
       result?<NewsEvidence result={result}/>:null}</div>
     {result&&<div className={styles.row}>
       <label>First name for this preview
         <input dir={direction} lang={language} value={name} maxLength={40} autoComplete="off"
           onChange={e=>setName(e.target.value)} placeholder={language==="ar"?"سعود":"Saud"}/>
       </label>
       <small>{validName?"Optional · stays in this tab. Editing it uses no credits.":"Enter the first name in "+(language==="ar"?"Arabic.":"English.")}</small>
     </div>}
     {result&&<div className={styles.previewGrid}>{(["daniel","marita"] as const).map(owner=>{
       const {draft,local,localChannels,newsChannels}=result.drafts[owner];
       return <article key={owner}>
         <h3>{repLabel(owner,"en")} · <bdi>{repBrand(owner,"en")}</bdi></h3>
         {local&&<p className={styles.warning}>Local draft using a work example, without news.</p>}
         <strong className={styles.inline}><MessageCircle size={16} aria-hidden/>WhatsApp</strong>
         {!local&&localChannels?.includes("whatsapp")&&<small>Local draft · no news used</small>}
         {newsChannels?.includes("whatsapp")&&<small>Local draft · company news</small>}
         <p dir={direction} lang={language}>{show(draft.whatsapp)}</p>
         <strong className={styles.inline}><Mail size={16} aria-hidden/>Email</strong>
         <b dir={direction} lang={language}>{draft.subject}</b>
         {!local&&localChannels?.includes("email")&&<small>Local draft · no news used</small>}
         {newsChannels?.includes("email")&&<small>Local draft · company news</small>}
         <p dir={direction} lang={language}>{show(draft.email)}</p>
       </article>;
     })}</div>}
   </div>
 </details>;
}
