"use client";
import {useState,type FormEvent} from "react";
import {ExternalLink,Mail,MessageCircle,Search} from "lucide-react";
import {repBrand,repLabel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import styles from "./OutreachHome.module.css";

const markets=[
 ["AE","الإمارات","UAE"],["SA","السعودية","Saudi Arabia"],["EG","مصر","Egypt"],
 ["KW","الكويت","Kuwait"],["QA","قطر","Qatar"],["BH","البحرين","Bahrain"],
 ["OM","عُمان","Oman"],["JO","الأردن","Jordan"],["LB","لبنان","Lebanon"]
] as const;
const triggers={
 hiring:["توظيف","Hiring"],graduates:["برامج الخريجين","Graduate programmes"],
 expansion:["توسّع","Expansion"],leadership:["تغيير في الإدارة","Leadership change"]
};
const noNews={
 empty:["ملقيناش خبر حديث ومناسب من موقع الشركة.","No relevant recent news from the company website."],
 missing_domain:["محتاجين موقع الشركة الرسمي عشان نبحث.","Add the company's official domain to search."],
 unavailable:["تعذّر الوصول لخدمة البحث دلوقتي.","News search is temporarily unavailable."],
 limit:["وصلنا للحد اليومي لبحث الأخبار.","Daily news search limit reached."],
 disabled:["البحث عن الأخبار غير مفعّل.","News search is disabled."]
};
export type NewsResult={
 source:{url:string;title:string;date:string;kind:keyof typeof triggers}|null;
 newsStatus:"found"|keyof typeof noNews;
};
type Preview=NewsResult & {
 drafts:Record<"daniel"|"marita",{draft:Pick<DraftSet,"email"|"subject"|"whatsapp">;local:boolean}>;
};

export function NewsEvidence({result,lang}:{result:NewsResult;lang:OutreachLanguage}){
 const {source,newsStatus}=result,index=lang==="ar"?0:1;
 if(!source){
   const reason=newsStatus==="found"?noNews.empty:noNews[newsStatus]??noNews.empty;
   return <p className={styles.warning}>{reason[index]} {lang==="ar"?"المسودات من غير خبر.":"Drafts use no news."}</p>;
 }
 return <div className={styles.newsEvidence}>
   <strong>{triggers[source.kind]?.[index]??(lang==="ar"?"خبر الشركة":"Company news")}</strong>
   <time dir="ltr" dateTime={source.date}>{source.date}</time>
   <a href={source.url} target="_blank" rel="noreferrer"><bdi>{source.title}</bdi><ExternalLink size={15} aria-hidden/></a>
 </div>;
}

export function NewsPreview({lang,onChecked}:{lang:OutreachLanguage;onChecked:()=>void}){
 const ar=lang==="ar",t=(a:string,b:string)=>ar?a:b;
 const [domain,setDomain]=useState("");
 const [country,setCountry]=useState("AE");
 const [language,setLanguage]=useState(lang);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<number>();
 const [result,setResult]=useState<Preview>();
 const clear=()=>{setError(undefined);setResult(undefined)};
 async function preview(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(busy)return;
   const site=domain.trim().toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"");
   clear();
   if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(site)){setError(400);return}
   setBusy(true);
   try{
     const response=await fetch("/api/workspace/preview",{
       method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({domain:site,country,lang:language})
     });
     if(!response.ok){setError(response.status);return}
     setResult(await response.json());
   }catch{setError(503)}
   finally{setBusy(false);onChecked()}
 }
 const direction=language==="ar"?"rtl":"ltr";
 return <details className={styles.newsPreview}>
   <summary>{t("معاينة بدون إرسال","Preview without sending")} · {t("واتساب وإيميل دانيال وماريتا","Daniel and Marita’s WhatsApp and email drafts")}</summary>
   <div className={styles.previewBody}>
     <small>{t("بحث واحد وطلبان للصياغة بحد أقصى. المعاينة مش بتبعت رسائل ولا بتغيّر بيانات HubSpot.","Up to one search and two draft requests. Preview sends no messages and makes no HubSpot changes.")}</small>
     <form className={styles.previewForm} onSubmit={preview} onChange={clear}>
       <label>{t("موقع الشركة","Company domain")}
         <input dir="ltr" inputMode="url" placeholder="example.com" autoComplete="off" autoCapitalize="none" spellCheck={false}
           required maxLength={253} disabled={busy} value={domain} onChange={e=>setDomain(e.target.value)}/>
       </label>
       <label>{t("الدولة","Country")}
         <select disabled={busy} value={country} onChange={e=>setCountry(e.target.value)}>
           {markets.map(([code,a,b])=><option key={code} value={code}>{t(a,b)}</option>)}
         </select>
       </label>
       <label>{t("لغة الرسائل","Draft language")}
         <select disabled={busy} value={language} onChange={e=>setLanguage(e.target.value as OutreachLanguage)}>
           <option value="ar">العربية</option><option value="en">English</option>
         </select>
       </label>
       <button className={styles.primary} type="submit" disabled={busy||!domain.trim()}>
         <Search size={16} aria-hidden/>{t("بحث ومعاينة","Search & preview")}
       </button>
     </form>
     {error&&<p role="alert" className={styles.warning}>{
       error===400||error===422?t("اكتب نطاق الشركة فقط، زي example.com.","Enter only the company domain, such as example.com."):
       error===401||error===403?t("سجّل الدخول بحساب المدير عشان تفتح المعاينة.","Sign in as a manager to preview drafts."):
       error===429?t("وصلنا لحد الاستخدام. راجع العدادات فوق.","Usage limit reached. Check the counters above."):
       t("المعاينة مش متاحة دلوقتي. جرّب تاني بعد شوية.","Preview is unavailable. Please try again later.")
     }</p>}
     <div role="status">{busy?t("بندور على خبر من الشركة وبنجهز المسودات…","Checking company news and preparing drafts…"):
       result?<NewsEvidence result={result} lang={lang}/>:null}</div>
     {result&&<div className={styles.previewGrid}>{(["daniel","marita"] as const).map(owner=>{
       const {draft,local}=result.drafts[owner];
       return <article key={owner}>
         <h3>{repLabel(owner,lang)} · <bdi>{repBrand(owner,lang)}</bdi></h3>
         {local&&<p className={styles.warning}>{t("تعذرت صياغة OpenAI. ده قالب محلي من غير خبر.","OpenAI drafting unavailable. This is a local template without news.")}</p>}
         <strong className={styles.inline}><MessageCircle size={16} aria-hidden/>{t("واتساب","WhatsApp")}</strong>
         <p dir={direction} lang={language}>{draft.whatsapp}</p>
         <strong className={styles.inline}><Mail size={16} aria-hidden/>{t("إيميل","Email")}</strong>
         <b dir={direction} lang={language}>{draft.subject}</b>
         <p dir={direction} lang={language}>{draft.email}</p>
       </article>;
     })}</div>}
   </div>
 </details>;
}
