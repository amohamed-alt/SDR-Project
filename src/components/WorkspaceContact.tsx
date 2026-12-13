"use client";
import {useRef,useState} from "react";
import {ArrowRight,CheckCircle2,Copy,ExternalLink,Search,Sparkles} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {channelUrl,templates,repLabel,repBrand,contactName,type Channel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import {maqsamPhone} from "@/lib/maqsam-phone";
import {MaqsamCallButton} from "./MaqsamCallButton";
import {NewsEvidence,type NewsResult} from "./NewsPreview";
import styles from "./OutreachHome.module.css";
import action from "./WorkActions.module.css";

const steps: Channel[]=["call","email","whatsapp","linkedin"];
const names={call:"Call",email:"Email",whatsapp:"WhatsApp",linkedin:"LinkedIn"};
export function WorkspaceContact({task,ai,onComplete,canWork}:{task:WorkspaceTask;lang?:OutreachLanguage;ai:boolean;canWork:boolean;onComplete:()=>void}){
 const [step,setStep]=useState<Channel>(task.type==="EMAIL"?"email":task.type==="LINKED_IN_MESSAGE"?"linkedin":"call");
 const [language,setLanguage]=useState<OutreachLanguage>("en");
 const [sets,setSets]=useState({ar:templates(task,"ar"),en:templates(task,"en")});
 const [consent,setConsent]=useState(false);
 const [news,setNews]=useState<Partial<Record<OutreachLanguage,NewsResult>>>({});
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[confirmDone,setConfirmDone]=useState(false);
 const [paused,setPaused]=useState(false);
 const field=useRef<HTMLTextAreaElement>(null);
 const draft=sets[language],source=news[language],pos=steps.indexOf(step);
 const label=(k:Channel)=>names[k];
 const declined=("whatsappDeclined" in task&&task.whatsappDeclined===true);
 const allowed=canWork&&!task.doNotContact&&!paused;
 const normalized=maqsamPhone(task.phone,task.country);
 const details={...task,phone:normalized,whatsappOptIn:!declined&&(task.whatsappOptIn||consent)};
 const href=allowed?channelUrl(step,details,draft):"";
 const change=(c:Channel)=>{setStep(c);setMessage("");setConfirmDone(false)};
 const blocked=task.doNotContact||step==="email"&&task.emailOptOut||step==="whatsapp"&&declined;
 async function copy(){
  try{await navigator.clipboard.writeText(draft[step]);setMessage("Copied")}
  catch{field.current?.select();setMessage("Select and copy the text.")}
 }
 async function generate(research:boolean) {
  if(busy||!ai||!allowed)return;
  setBusy(true);setMessage("Preparing drafts…");
  try{
   const res=await fetch("/api/workspace/draft",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({taskId:task.id,lang:language,research})});
   if(!res.ok)throw Error();
   const result=await res.json() as NewsResult & {draft:DraftSet;local?:boolean};
   if(result.local){
    setMessage("OpenAI is unavailable. Your draft was kept and can still be edited.");
    return;
   }
   setNews(x=>({...x,[language]:research?{source:result.source,newsStatus:result.newsStatus}:undefined}));setSets(x=>({...x,[language]:result.draft}));
   setMessage("Review your drafts before sending.");
  }catch{setMessage("Generation unavailable. Your draft is unchanged.")}
  finally{setBusy(false)}
 }
 async function complete() {
  if(busy||!canWork)return;
  setBusy(true);
  try{
   const res=await fetch("/api/workspace/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"complete",taskId:task.id,confirm:true})});
   if(!res.ok||!(await res.json()).completed)throw Error();
   onComplete();
  }catch{setMessage("HubSpot did not confirm completion. Refresh to check.")}
  finally{setBusy(false);setConfirmDone(false)}
 }
 const next=steps[pos+1],arrow=<ArrowRight size={16}/>;
 const edit=(key:keyof DraftSet,value:string)=>setSets(x=>({...x,[language]:{...x[language],[key]:value}}));
 const cp=contactName(task.firstName,"en")||task.firstName||task.company||task.subject;
 return <section className={`${styles.contact} ${action.card}`}>
  <div className={action.header}>
    <div className={action.person}>
     <span className={action.avatar} aria-hidden>{cp.slice(0,1).toUpperCase()}</span>
     <div><small>{[repLabel(task.owner,"en"),repBrand(task.owner,"en"),task.country].filter(Boolean).join(" · ")}</small>
      <h2 dir="auto">{cp}</h2>
      <p dir="auto">{[task.title,task.company].filter(Boolean).join(" · ")}</p>
     </div>
    </div>
    {(task.contactUrl||task.taskUrl)&&<a href={task.contactUrl||task.taskUrl} target="_blank" rel="noreferrer">HubSpot <ExternalLink size={14}/></a>}
  </div>
  <div className={styles.inset}>
    <div className={styles.subject}><span dir="auto">{task.subject.replace(/^\[SDR · Abdullah\]\s*/,"")}</span>{task.assignedByAbdullah&&<small>Created by Abdullah</small>}</div>
    {task.context&&<details><summary>Task notes</summary><p dir="auto">{task.context}</p></details>}
    {!canWork?<p>Read only. The assigned rep handles contact and completion.</p>:<>
    <ol className={action.steps} aria-label="Outreach sequence">
      {steps.map((k,i)=><li key={k} aria-current={step===k?"step":undefined}>
        <button type="button" aria-pressed={step===k} disabled={busy} onClick={()=>change(k)}>
          <span aria-hidden>{i+1}</span>{label(k)}
        </button>
      </li>)}
    </ol>
    {blocked?<p className={styles.warning}>Contact blocked by HubSpot preferences. Review the record.</p>:paused?
    <button className={styles.secondary} onClick={()=>setPaused(false)}>Resume after reviewing reply</button>:<>
    <div className={styles.row}><strong>{step==="call"?"Call opener":"Review draft"}</strong>
      <div className={action.languages} role="group" aria-label="Draft language">
        {(["en","ar"] as const).map(l=><button key={l} type="button" aria-pressed={language===l} disabled={busy}
         onClick={()=>{setLanguage(l);setMessage("")}}>{l==="en"?"English":"Arabic"}</button>)}
      </div>
    </div>
    {step==="email"&&<input lang={language} dir={language==="ar"?"rtl":"ltr"} value={draft.subject} disabled={busy} aria-label="Subject" onChange={ev=>edit("subject",ev.target.value)}/>}
    <textarea lang={language} dir={language==="ar"?"rtl":"ltr"} ref={field} rows={step==="email"?7:4} aria-label="Draft" value={draft[step]} disabled={busy} onChange={ev=>edit(step,ev.target.value)}/>
    <div className={`${styles.inline} ${action.tools}`}>
      <button className={styles.light} disabled={busy||!draft[step].trim()} onClick={copy}><Copy size={14}/>Copy</button>
      {ai?<><button className={styles.light} disabled={busy} onClick={()=>generate(false)}><Sparkles size={15}/>AI draft</button><button className={styles.light} disabled={busy} onClick={()=>generate(true)}><Search size={15}/>Find news & draft</button></>:<small>Free local template</small>}
    </div>
    {source&&<NewsEvidence result={source}/>}
    {step==="call"?<div className={styles.row}>{task.type==="CALL"?<><MaqsamCallButton phone={task.phone} owner={task.owner} country={task.country} taskId={task.id} disabled={busy||!normalized} className={styles.primary}/><small>{normalized?"Keep your Maqsam dialer open and signed in.":"Check the phone number in HubSpot."}</small></>:<small>Maqsam is available for call tasks.</small>}</div>:<>
      {step==="whatsapp"&&!task.whatsappOptIn&&<label className={styles.inline}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Contact consented to WhatsApp messages</label>}
      <div className={styles.row}><bdi dir="ltr">{step==="whatsapp"?normalized:step==="email"?task.email:task.linkedin}</bdi>
       {href&&!busy?<a className={styles.primary} href={href} target={step==="email"?"_self":"_blank"} rel="noreferrer" onClick={()=>{if(step==="linkedin")void copy()}}>{step==="linkedin"?"Copy & open profile":"Open "+label(step)} <ExternalLink size={16}/></a>:<small>Check the contact details and permissions.</small>}
      </div><small>{step==="linkedin"?"Paste the message into LinkedIn and verify the recipient.":"Review and send in the app."}</small>
    </>}
    </>}
    <div className={styles.row}>
     {!paused&&<button className={styles.light} disabled={busy} onClick={()=>setPaused(true)}>Reply received · pause</button>}
     {next&&!paused&&<button className={styles.secondary} disabled={busy} onClick={()=>change(next)}>{step==="call"?"No answer · ":"Next · "}{label(next)} {arrow}</button>}
    </div>
    {message&&<p role="status">{message}</p>}
    <div className={styles.done}>
    {confirmDone?<><p>Complete this task in HubSpot?</p><button className={styles.secondary} disabled={busy} onClick={()=>setConfirmDone(false)}>Back</button><button className={styles.primary} disabled={busy} onClick={complete}>Confirm completion</button></>:
      <button className={styles.primary} disabled={busy} onClick={()=>setConfirmDone(true)}><CheckCircle2 size={18}/>Mark done in HubSpot</button>}
    </div>
    </>}
  </div>
 </section>
}
