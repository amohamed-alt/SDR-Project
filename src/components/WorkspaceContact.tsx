"use client";
import {useRef,useState} from "react";
import {ArrowLeft,ArrowRight,CheckCircle2,Copy,ExternalLink,Mail,MessageCircle,PhoneCall,Sparkles,UsersRound} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {channelUrl,templates,repLabel,repBrand,contactName,type Channel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import {maqsamPhone} from "@/lib/maqsam-phone";
import {MaqsamCallButton} from "./MaqsamCallButton";
import styles from "./OutreachHome.module.css";

const steps: Channel[]=["call","email","whatsapp","linkedin"];
const icons={call:PhoneCall,email:Mail,whatsapp:MessageCircle,linkedin:UsersRound};
const names={call:["اتصال","Call"],email:["إيميل","Email"],whatsapp:["واتساب","WhatsApp"],linkedin:["لينكدإن","LinkedIn"]};
type News={url:string;title:string;date:string};
export function WorkspaceContact({task,lang,ai,onComplete,canWork}:{task:WorkspaceTask;lang:OutreachLanguage;ai:boolean;canWork:boolean;onComplete:()=>void}){
 const ar=lang==="ar",t=(a:string,b:string)=>ar?a:b;
 const [step,setStep]=useState<Channel>(task.type==="EMAIL"?"email":task.type==="LINKED_IN_MESSAGE"?"linkedin":"call");
 const [language,setLanguage]=useState<OutreachLanguage>(lang);
 const [sets,setSets]=useState({ar:templates(task,"ar"),en:templates(task,"en")});
 const [consent,setConsent]=useState(false);
 const [news,setNews]=useState<Partial<Record<OutreachLanguage,News|null>>>({});
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[confirmDone,setConfirmDone]=useState(false);
 const [paused,setPaused]=useState(false);
 const field=useRef<HTMLTextAreaElement>(null);
 const draft=sets[language],source=news[language],pos=steps.indexOf(step);
 const label=(k:Channel)=>names[k][ar?0:1];
 const declined=("whatsappDeclined" in task&&task.whatsappDeclined===true);
 const allowed=canWork&&!task.doNotContact&&!paused;
 const normalized=maqsamPhone(task.phone,task.country);
 const details={...task,phone:normalized,whatsappOptIn:!declined&&(task.whatsappOptIn||consent)};
 const href=allowed?channelUrl(step,details,draft):"";
 const change=(c:Channel)=>{setStep(c);setMessage("");setConfirmDone(false)};
 const blocked=task.doNotContact||step==="email"&&task.emailOptOut||step==="whatsapp"&&declined;
 async function copy(){
  try{await navigator.clipboard.writeText(draft[step]);setMessage(t("تم النسخ","Copied"))}
  catch{field.current?.select();setMessage(t("النص متحدد، انسخه يدويًا","Select and copy the text."))}
 }
 async function generate(research:boolean) {
  if(busy||!ai||!allowed)return;
  setBusy(true);setMessage(t("بنجهز المسودات…","Preparing drafts…"));
  try{
   const res=await fetch("/api/workspace/draft",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({taskId:task.id,lang:language,research})});
   if(!res.ok)throw Error();
   const result=await res.json() as {draft:DraftSet;source:News|null;local?:boolean};
   if(result.local){
    setMessage(t("خدمة OpenAI مش متاحة حاليًا. احتفظنا بمسودتك، وتقدر تكمل يدويًا.","OpenAI is unavailable. Your draft was kept and can still be edited."));
    return;
   }
   setNews(x=>({...x,[language]:result.source}));setSets(x=>({...x,[language]:result.draft}));
   setMessage(research&&!result.source?t("مفيش خبر مؤكد. المسودات من غير خبر.","No verified news. Drafts use the role only."):t("المسودات جاهزة للمراجعة.","Review your drafts before sending."));
  }catch{setMessage(t("التوليد مش متاح دلوقتي. احتفظنا بمسودتك.","Generation unavailable. Your draft is unchanged."))}
  finally{setBusy(false)}
 }
 async function complete() {
  if(busy||!canWork)return;
  setBusy(true);
  try{
   const res=await fetch("/api/workspace/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"complete",taskId:task.id,confirm:true})});
   if(!res.ok||!(await res.json()).completed)throw Error();
   onComplete();
  }catch{setMessage(t("HubSpot ما أكّدش إتمام المهمة. حدّث القائمة وراجعها.","HubSpot did not confirm completion. Refresh to check."))}
  finally{setBusy(false);setConfirmDone(false)}
 }
 const next=steps[pos+1],arrow=ar?<ArrowLeft size={16}/>:<ArrowRight size={16}/>;
 const edit=(key:keyof DraftSet,value:string)=>setSets(x=>({...x,[language]:{...x[language],[key]:value}}));
 const cp=contactName(task.firstName,language);
 return <section className={styles.contact}>
  <div className={styles.contactHead}>
    <div><small>{repLabel(task.owner,lang)} · {repBrand(task.owner,lang)} · {task.country}</small><h2 dir="auto">{cp||task.firstName||task.company||task.subject}</h2>
    <p dir="auto">{[task.title,task.company].filter(Boolean).join(" · ")}</p></div>
    {(task.contactUrl||task.taskUrl)&&<a href={task.contactUrl||task.taskUrl} target="_blank" rel="noreferrer">HubSpot <ExternalLink size={14}/></a>}
  </div>
  <div className={styles.inset}>
    <div className={styles.subject}><span dir="auto">{task.subject.replace(/^\[SDR · Abdullah\]\s*/,"")}</span>{task.assignedByAbdullah&&<small>{t("أنشأها عبدالله","Created by Abdullah")}</small>}</div>
    {task.context&&<details><summary>{t("تفاصيل المهمة","Task notes")}</summary><p dir="auto">{task.context}</p></details>}
    {!canWork?<p>{t("للمراجعة فقط. المندوب المسؤول يقدر يتواصل أو يكمل المهمة.","Read only. The assigned rep handles contact and completion.")}</p>:<>
    <div className={styles.steps}>{steps.map(k=>{const Icon=icons[k];return <button type="button" aria-pressed={step===k} key={k} onClick={()=>change(k)}><Icon size={18}/>{label(k)}</button>})}</div>
    {blocked?<p className={styles.warning}>{t("التواصل موقوف حسب بيانات العميل في HubSpot. راجع السجل.","Contact blocked by HubSpot preferences. Review the record.")}</p>:paused?
    <button className={styles.secondary} onClick={()=>setPaused(false)}>{t("استكمال بعد مراجعة الرد","Resume after reviewing reply")}</button>:<>
    <div className={styles.row}><strong>{step==="call"?t("بداية المكالمة","Call opener"):t("راجع الرسالة","Review draft")}</strong>
      <div className={styles.lang}>{(["ar","en"] as const).map(l=><button key={l} aria-pressed={language===l} onClick={()=>setLanguage(l)}>{l==="ar"?"عربي":"EN"}</button>)}</div>
    </div>
    {step==="email"&&<input dir={language==="ar"?"rtl":"ltr"} value={draft.subject} disabled={busy} aria-label={t("عنوان الرسالة","Subject")} onChange={ev=>edit("subject",ev.target.value)}/>}
    <textarea lang={language} dir={language==="ar"?"rtl":"ltr"} ref={field} rows={step==="email"?7:4} aria-label={t("المسودة","Draft")} value={draft[step]} disabled={busy} onChange={ev=>edit(step,ev.target.value)}/>
    <div className={styles.inline}>
      <button className={styles.light} disabled={busy||!draft[step].trim()} onClick={copy}><Copy size={14}/>{t("نسخ","Copy")}</button>
      {ai?<><button className={styles.light} disabled={busy} onClick={()=>generate(false)}><Sparkles size={15}/>{t("صياغة جديدة","AI draft")}</button><button className={styles.light} disabled={busy} onClick={()=>generate(true)}>{t("بحث وصياغة","Find news & draft")}</button></>:<small>{t("مسودة محلية مجانية","Free local template")}</small>}
    </div>
    {source&&<a href={source.url} target="_blank" rel="noreferrer">{source.title} · {source.date} <ExternalLink size={16}/></a>}
    {step==="call"?<div className={styles.row}>{task.type==="CALL"?<><MaqsamCallButton phone={task.phone} owner={task.owner} country={task.country} taskId={task.id} disabled={busy||!normalized} className={styles.primary} lang={lang}/><small>{normalized?t("خلّي دايلر مقسم مفتوح ومسجّل دخولك.","Keep your Maqsam dialer open and signed in."):t("راجع رقم العميل في HubSpot.","Check the phone number in HubSpot.")}</small></>:<small>{t("الاتصال من مقسم متاح لمهام المكالمات فقط.","Maqsam is available for call tasks.")}</small>}</div>:<>
      {step==="whatsapp"&&!task.whatsappOptIn&&<label className={styles.inline}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t("العميل وافق على التواصل معاه على واتساب","Contact consented to WhatsApp messages")}</label>}
      <div className={styles.row}><bdi dir="ltr">{step==="whatsapp"?normalized:step==="email"?task.email:task.linkedin}</bdi>
       {href&&!busy?<a className={styles.primary} href={href} target={step==="email"?"_self":"_blank"} rel="noreferrer" onClick={()=>{if(step==="linkedin")void copy()}}>{step==="linkedin"?t("نسخ وفتح البروفايل","Copy & open profile"):t("افتح ","Open ")+label(step)} <ExternalLink size={16}/></a>:<small>{t("راجع بيانات القناة والموافقة قبل الفتح.","Check the contact details and permissions.")}</small>}
      </div><small>{step==="linkedin"?t("الصق الرسالة في لينكدإن وراجع المستلم قبل الإرسال.","Paste the message into LinkedIn and verify the recipient."):t("الإرسال من التطبيق بعد مراجعتك.","Review and send in the app.")}</small>
    </>}
    </>}
    <div className={styles.row}>
     {!paused&&<button className={styles.light} onClick={()=>setPaused(true)}>{t("ردّ العميل · توقّف","Reply received · pause")}</button>}
     {next&&!paused&&<button className={styles.secondary} onClick={()=>change(next)}>{step==="call"?t("مفيش رد · ","No answer · "):t("التالي · ","Next · ")}{label(next)} {arrow}</button>}
    </div>
    {message&&<p role="status">{message}</p>}
    <div className={styles.done}>
    {confirmDone?<><p>{t("هتتقفل المهمة في HubSpot. متأكد؟","Complete this task in HubSpot?")}</p><button className={styles.secondary} disabled={busy} onClick={()=>setConfirmDone(false)}>{t("رجوع","Back")}</button><button className={styles.primary} disabled={busy} onClick={complete}>{t("تأكيد الإتمام","Confirm completion")}</button></>:
      <button className={styles.primary} disabled={busy} onClick={()=>setConfirmDone(true)}><CheckCircle2 size={18}/>{t("تمّت المهمة في HubSpot","Mark done in HubSpot")}</button>}
    </div>
    </>}
  </div>
 </section>
}
