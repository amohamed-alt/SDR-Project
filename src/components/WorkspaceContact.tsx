"use client";
import {useEffect,useEffectEvent,useMemo,useRef,useState} from "react";
import {ArrowRight,CheckCircle2,Copy,ExternalLink,Eye,Search,Sparkles} from "lucide-react";
import type {WorkspaceTask} from "@/lib/workspace-task-types";
import {repHeaders,type ManagerMode} from "@/lib/rep-view";
import {channelUrl,marketCode,templates,repLabel,repBrand,contactName,type Channel,type DraftSet,type OutreachLanguage} from "@/lib/outreach-copy";
import {privateBriefText} from "@/lib/private-brief";
import {HiringEditor, TaskHiringBrief} from "./HiringBrief";
import {MessageCoach} from "./MessageCoach";
import {OutreachContext} from "./OutreachContext";
import {maqsamPhone} from "@/lib/maqsam-phone";
import {localOpening} from "@/lib/local-opening";
import {ChannelPreferences} from "./ChannelPreferences";
import {availableSteps,channelBlocked, type StopKeys} from "@/lib/channel-preferences";
import {ContactStopNotice} from "./ContactStopNotice";
import {JobExcerpt} from "./JobExcerpt";
import {ContactHistory,useHistory} from "./ContactHistory";
import {MaqsamCallButton} from "./MaqsamCallButton";
import {WorkspaceAts} from "./WorkspaceAts";
import {FindPhone} from "./FindPhone";
import {TrialRecovery} from "./TrialRecovery";
import {invitationHeld,reviewHold,replyKinds, replyLabels, type ReplyKind} from "@/lib/reply-options";
import {summarizeTrials,suggestedStep,type Trials} from "@/lib/trial-sequence";
import {WorkspaceLog} from "./WorkspaceLog";
import {SyncedComment,useCallComment} from "./CallComment";
import {safeLinkedInProfileUrl} from "@/lib/linkedin-profile";
import {clearReview,tabReviews,type ReturnTicket} from "@/lib/channel-review";
import {ReturnedMessage} from "./ReturnedMessage";
import {ExternalAction,ExternalOutreach,type PendingMessage} from "./ExternalOutreach";
import {TaskReschedule} from "./TaskReschedule";
import {WorkspaceGmail} from "./WorkspaceGmail";
import {sharedNumber} from "@/lib/queue-capacity";
import {relatedTasks} from "@/lib/workspace-queue";
import {marketTime} from "@/lib/market-time";
import {ReplyCoach} from "./ReplyCoach";
import {ReplyExample} from "./ReplyExample";
import {ConversationGuide} from "./ConversationGuide";
import {firstWorkExample,caseOptions} from "@/lib/conversation-examples";
import {chooseCase,caseFor,meetingAgenda,sampleText,type ExampleId} from "@/lib/conversation-kit";
import {exampleDraft} from "@/lib/example-draft";
import {replyDraft} from "@/lib/draft-asks";
import {greeting} from "@/lib/outreach-copy";
import {demoReply,type DemoReview} from "@/lib/demo-reply";
import {formSummary,productReview,possibleRepeats} from "@/lib/inbound-evidence";
import {WorkspaceScheduler} from "./WorkspaceScheduler";
import {sectorHook} from "@/lib/sector-hooks";
import {inferSector} from "@/lib/outreach-personal";
import {NewsEvidence,type NewsResult} from "./NewsPreview";
import styles from "./OutreachHome.module.css";
import action from "./WorkActions.module.css";
import local from "./ContactOpening.module.css";
import preview from "./RepMessagePreview.module.css";

const steps: Channel[]=["call","email","whatsapp","linkedin"];
const names={call:"Call",email:"Email",whatsapp:"WhatsApp",linkedin:"LinkedIn"};
type Detail={name:string;opening:string};
type Generation={differentEmail?:boolean;questions?:import("@/lib/draft-asks").ReplyQuestions;caseId?:ExampleId;suggestedExample?:ExampleId;angle?:number;angleLabel?:string;angleCount?:number;local?:boolean;cached?:boolean;fallbackReason?:"limit"|"validation"|"unavailable";localChannels?:Channel[];newsChannels?:Channel[]};
type Edited=Partial<Record<keyof DraftSet,{text:string;source?:string}>>;
const empty:Detail={name:"",opening:""};
function checkDetail(value:Detail,lang:OutreachLanguage) {
 const name=value.name.trim(),opening=value.opening.trim();
 const letters=lang==="ar"?/^[\u0621-\u064A\u064B-\u065F'’ -]+$/u:/^[\p{Script=Latin}\p{M}'’ -]+$/u;
 const correctScript=(text:string)=>[...text].filter(c=>/\p{L}/u.test(c)).every(c=>letters.test(c));
 const nameError=name&&(!letters.test(name)||!/\p{L}/u.test(name))?"Use the recipient’s first name in "+(lang==="ar"?"Arabic.":"English."):"";
 const openingError=opening&&(!correctScript(opening)||!/\p{L}/u.test(opening)||
   /[@:/\\<>#\p{Cf}]|https?|www\.|[.。!?؟…].*\S/iu.test(opening)||(opening.match(/\p{N}/gu)?.length??0)>4)
   ?"Use one "+(lang==="ar"?"Arabic":"English")+" sentence without links, phone numbers or email addresses.":"";
 return {name:nameError?"":name,opening:openingError?"":opening,nameError,openingError};
}

// Reapply only the original, untouched opening. If the rep rewrote that part,
// keep their exact text until they explicitly choose to restore the draft.
function formatBody(base:string,edited:Edited[Channel],language:OutreachLanguage,detail:Detail) {
 const render=(value:string)=>localOpening(value,language,detail.name,detail.opening);
 if(!edited?.source)return {text:render(edited?.text??base),conflict:false};
 const next=render(base);
 if(next===edited.source)return {text:edited.text,conflict:false};
 let suffix=0;
 while(suffix<Math.min(next.length,edited.source.length)&&next.at(-1-suffix)===edited.source.at(-1-suffix))suffix++;
 const prefix=edited.source.slice(0,edited.source.length-suffix);
 if(!edited.text.startsWith(prefix))return {text:edited.text,conflict:true};
 return {text:next.slice(0,next.length-suffix)+edited.text.slice(prefix.length),conflict:false};
}
function PreviewMessage({task,step,recipient,draft,language}:{
 task:WorkspaceTask;step:Exclude<Channel,"call">;recipient:string;draft:DraftSet;language:OutreachLanguage;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const dir=language==="ar"?"rtl":"ltr";
 return <>
   <button type="button" className={styles.primary} onClick={()=>dialog.current?.showModal()}>
    <Eye size={16} aria-hidden/>Preview {names[step]}
   </button>
   <dialog className={styles.dialog+" "+preview.modal} ref={dialog} aria-label={names[step]+" preview"}>
    <form method="dialog" className={styles.card}>
     <div className={styles.row}><h2>{names[step]} preview</h2><small>Simulation</small></div>
     <div className={preview.address}>
      <small>From</small><strong>{repLabel(task.owner,"en")} · {repBrand(task.owner,"en")}</strong>
      <small>To</small><bdi dir="ltr">{recipient}</bdi>
     </div>
     {step==="email"&&<strong lang={language} dir={dir}>{draft.subject}</strong>}
     <div className={preview.message} lang={language} dir={dir} data-channel={step}>{draft[step]}</div>
     <small>Nothing was sent or saved. The draft stays in this task.</small>
     <button type="submit" className={styles.secondary}>Back to draft</button>
    </form>
   </dialog>
 </>;
}

function MarketClock({country,now}:{country:string;now:number}){
 const label=marketTime(country,now);
 return label?<span title="Market time based on country. Confirm the buyer’s location."> · {label}</span>:null;
}
function DemoReplyButton({channel,disabled,edited,insert}:{
 channel:"email"|"whatsapp";disabled:boolean;edited:boolean;insert:(channel:"email"|"whatsapp",at:number)=>void;
}){
 function prepare(){
  if(edited&&!window.confirm("Replace your edits for this channel with the demo reply?"))return;
  insert(channel,Date.now());
 }
 return <button type="button" className={styles.secondary} disabled={disabled}
   onClick={prepare}>Draft {channel==="email"?"email":"WhatsApp"} reply</button>;
}

type ContactProps={
 task:WorkspaceTask;siblings?:WorkspaceTask[];demoReview?:DemoReview;lang?:OutreachLanguage;ai:boolean;canWork:boolean;managerMode?:ManagerMode;
 onStop?:(key:string,channels?:StopKeys)=>void;
 onReceipt?:(task:WorkspaceTask,receipt:NonNullable<WorkspaceTask["mailReceipt"]>)=>void;
 onProgress?:(value:NonNullable<WorkspaceTask["trials"]>)=>void;
 onComplete:()=>void;onReschedule?:(due:string)=>void;onPending?:(value:boolean)=>void;onDirty?:(value:boolean)=>void;
};
export function WorkspaceContact(props:ContactProps){
 // Consent, drafts, simulated logs and pending confirmations belong to one mode.
 return <Contact key={[props.task.owner,props.task.id,props.task.contactId,props.task.companyId,props.managerMode].join("/")} {...props}/>;
}
function Contact({task,siblings,demoReview,onStop,ai,onComplete,onReschedule,canWork,onPending,onDirty,managerMode,onProgress,onReceipt}:ContactProps){
 const simulate=managerMode==="simulate";
 const headers={"Content-Type":"application/json",...repHeaders(task.owner,managerMode)};
 const [now,update]=useState(()=>Date.now());
 useEffect(()=>{const id=window.setInterval(()=>update(Date.now()),30000);return ()=>window.clearInterval(id)},[]);
 const repeatForm=useMemo(()=>Boolean(task.form&&possibleRepeats(siblings??[]).has(task.contactId)),[task,siblings]);
 const checkProduct=productReview(task.form,task.owner);
 const related=useMemo(()=>relatedTasks(task,siblings,now),[task,siblings,now]);
 const relatedTime=related?.scheduled?Date.parse(related.scheduled):NaN;
 const timeLabels=[...new Set([marketTime("SA",relatedTime),marketTime(task.country,relatedTime)].filter(Boolean))];
 const [progress,updateProgress]=useState<Trials>(()=>task.trials??summarizeTrials([]));
 const lastProgress=useRef(progress);
 useEffect(()=>{
   if(!simulate&&progress!==lastProgress.current)onProgress?.(progress);
   lastProgress.current=progress;
 },[progress,onProgress,simulate]);
 const linked=!!task.contactId&&!!task.companyId;
 const guided=task.type==="CALL"&&linked;
 const recovery=guided&&!progress.connected&&!progress.replied&&(progress.wrong||progress.exhausted);
 const history=useHistory(task,managerMode);
 const [priorAttempts]=useState(progress.attempts);
 const [returning]=useState(()=>!!task.insights&&guided&&progress.attempts===1&&!progress.connected&&!progress.wrong&&!progress.replied);
 const [selectedStep,setStep]=useState<Channel>(returning?"call":guided&&progress.attempts?suggestedStep(progress)??"call":task.type==="EMAIL"?"email":task.type==="LINKED_IN_MESSAGE"?"linkedin":"call");
 const [response,setResponse]=useState("unknown");
 const stopDialog=useRef<(()=>void)|null>(null);
 const narrow=guided&&task.insights&&!progress.connected&&!recovery&&history?.contact!=="connected"&&
   (returning||(!priorAttempts&&history?.count===1&&history.contact==="attempted"&&history.lastCall?.outcome==="Unanswered"));
 // Don't switch away from a channel already open while CRM history is arriving.
 const short=!!narrow&&selectedStep!=="email"&&selectedStep!=="linkedin";
 const sequence:Channel[]=short?progress.whatsapp&&selectedStep!=="whatsapp"?["call"]:["call","whatsapp"]:steps;
 const lane=task.workspaceChannels?availableSteps(task,sequence):sequence;
 const step=task.workspaceChannels&&!lane.includes(selectedStep)?lane[0]??selectedStep:selectedStep;
 const taskChannel=task.type==="CALL"?"call":task.type==="EMAIL"?"email":task.type==="LINKED_IN_MESSAGE"?"linkedin":undefined;
 const defaultWritten:OutreachLanguage=!simulate&&marketCode(task.country)!=="OTHER"?"ar":"en";
 const [language,setLanguage]=useState<OutreachLanguage>(step==="call"&&!task.insights?"en":defaultWritten);
 const [ctaTest,setCtaTest]=useState<import('@/lib/cta-test').CtaReceipt>();
 const [explicitLanguage,chooseLanguage]=useState(step!=="call");
 const [tried,setTried]=useState<Partial<Record<OutreachLanguage,boolean>>>({});
 const [writing,write]=useState(false);
 const [initial]=useState(()=>related?.scheduled||related?.emailed?undefined:firstWorkExample(task));
 const [sets,setSets]=useState(()=>initial?
   {ar:exampleDraft(task,initial,"ar"),en:exampleDraft(task,initial,"en")}:
   {ar:templates(task,"ar"),en:templates(task,"en")});
 // Dial can be faster than the model. Preserve the words already on
 // screen while updating the other channels from the same paid response.
 const spoken=useRef<OutreachLanguage|null>(null);
 const [example,selectExample]=useState(()=>chooseCase(task));
 const scheduler=useRef<HTMLButtonElement>(null);
 const [meetingAsks,setMeetingAsks]=useState<Record<OutreachLanguage,Partial<Record<Channel,boolean>>>>({ar:{},en:{}});
 const [inputs,setInputs]=useState({ar:empty,en:empty});
 const [edited,setEdited]=useState<Record<OutreachLanguage,Edited>>({ar:{},en:{}});
 const [requestReplace,setRequestReplace]=useState<{research:boolean;caseId?:ExampleId}>();
 const [origin,setOrigin]=useState<Partial<Record<OutreachLanguage,Generation>>>({});
 const [consent,setConsent]=useState(false);
 const [news,setNews]=useState<Partial<Record<OutreachLanguage,NewsResult>>>({});
 const [message,setMessage]=useState(""),[busy,updateBusy]=useState(false),[confirmDone,setConfirmDone]=useState(false);
 const [logged,record]=useState<Channel[]>(()=>steps.filter(c=>c!=="call"&&progress[c]));
 const [dialedAt,setDialedAt]=useState(0);
 const comment=useCallComment();
 const modified=useRef(false),version=useRef(0);
 function markDirty(){
   version.current++;
   modified.current=true;
   onDirty?.(true);
 }
 const [returns,updateReturns]=useState<(ReturnTicket&{active?:PendingMessage})[]>(()=>tabReviews(task,managerMode));
 const returned=returns.find(t=>!channelBlocked(task,t.channel)&&!progress[t.channel]);
 const [paused,setPaused]=useState(progress.replied);
 const [uncertain,setUncertain]=useState<boolean|"review">(false);
 const reviewLocked=paused&&(!!progress.evidenceUnavailable||reviewHold(progress.evidence?.value));
 const holdInvite=reviewLocked||paused&&invitationHeld(progress.evidence?.value);
 const externalPending=!!returned&&!paused&&!uncertain&&!recovery;
 const notifyEdits=useEffectEvent(()=>onDirty?.(comment.dirty||modified.current||externalPending));
 useEffect(()=>{notifyEdits()},[comment.dirty]);
 function discardReturns(keys?:StopKeys){
   for(const c of ["whatsapp","linkedin"] as const)if(!keys||keys[c])clearReview(task,managerMode,c);
   updateReturns(prev=>keys?prev.filter(t=>!keys[t.channel]):[]);
   if(!keys||returned&&keys[returned.channel])onDirty?.(modified.current||comment.dirty);
 }
 const [sector,chooseSector]=useState(inferSector(task));
 const hook=sectorHook(task,language,sector);
 const hookText=hook&&(step==="call"||meetingAsks[language][step]?hook.draft:replyDraft(task,language,hook.draft));
 const setBusy=(value:boolean)=>{updateBusy(value);onPending?.(value)};
 async function stopOutreach(){
   if(!onStop||!linked||simulate||busy)return;
   version.current++;
   setBusy(true);setPaused(true);
   try{
     const r=await fetch("/api/workspace/contact-stop",{method:"POST",headers,body:JSON.stringify({
       action:"stop",taskId:task.id,companyId:task.companyId,contactId:task.contactId,confirm:true})});
     if(!r.ok)throw Error();
     const {key}=await r.json();
     if(typeof key!=="string"||!/^[a-f0-9]{32}$/.test(key))throw Error();
     discardReturns();onStop(key);
     setMessage("Workspace stop recorded. Update the contact’s permissions in HubSpot.");
   }catch{setUncertain(true);setMessage("Stop not confirmed. Do not contact. Refresh and record the opt-out in HubSpot.")}
   finally{setBusy(false)}
 }
 async function pause(value:boolean,attribute=true){
   if(busy||!value&&reviewLocked)return;
   version.current++;
   if(linked&&!simulate){
     setBusy(true);
     try{
       const r=await fetch("/api/workspace/trials",{method:"POST",headers,body:JSON.stringify({
         action:value?"reply":"resume",taskId:task.id,contactId:task.contactId,companyId:task.companyId,
         ...(!value?{reviewedAt:progress.replyAt,revision:progress.evidence?.revision}:attribute?{}:{pauseOnly:true}),
         ...(attribute&&value&&response!=="unknown"?{channel:response.split("-")[0],outcome:response.split("-")[1]}:{})})});
       if(r.status===409){
         setPaused(true);setUncertain("review");
         setMessage("The reply changed or is restricted. Refresh and review it first.");return;
       }
       if(!r.ok)throw Error();
       const result=await r.json();
       updateProgress(result.trials);
       setPaused(result.trials.replied);
       if(result.trials.replied!==value){setMessage("A new reply needs review. Outreach is still paused.");return;}
       setMessage(value?"Outreach paused for this contact across your tasks for this company.":"Outreach resumed after review.");
       if(attribute&&value&&response!=="unknown")setMessage(result.linked?"Reply recorded against the latest confirmed message.":"Outreach paused. No recent confirmed send matched this channel.");
     }catch{setMessage("Could not save the pause. Refresh before continuing.");if(value)setPaused(true);return;}
     finally{setBusy(false)}
   }
   setPaused(value);
   if(!value)setResponse("unknown");
 }
 async function labelReply(value:ReplyKind){
   const info=progress.evidence;
   if(busy||simulate||!linked||!paused||!info||!progress.replyAt)return;
   setBusy(true);
   try{
     const r=await fetch("/api/workspace/trials",{method:"POST",headers,body:JSON.stringify({
       action:"label",taskId:task.id,contactId:task.contactId,companyId:task.companyId,
       reviewedAt:progress.replyAt,revision:info.revision,value:info.value===value?"unknown":value})});
     if(!r.ok)throw Error();
     const {trials}=await r.json();
     if(!trials?.replied||!trials?.evidence||trials.replyAt!==progress.replyAt||
        trials.evidence.revision!==info.revision+1||trials.evidence.value!==(info.value===value?"unknown":value))throw Error();
     updateProgress(trials);
     setMessage("Reply label saved. Outreach is still paused.");
   }catch{setUncertain("review");setMessage("Label not confirmed. Refresh to check the latest reply before continuing.")}
   finally{setBusy(false)}
 }
 function mark(channel:Channel,outcome?:string,reused?:boolean){
   record(prev=>prev.includes(channel)?prev:[...prev,channel]);
   if(reused){setMessage(names[channel]+" already logged. Refresh the queue to check the latest progress.");return;}
   if(channel!=="call"){updateProgress(prev=>({...prev,[channel]:true}));return;}
   if(!outcome)return;
   version.current++;
   updateProgress(prev=>{
     if(outcome==="connected")return {...prev,connected:true};
     if(outcome==="wrong_number")return {...prev,wrong:true};
     if(!["busy","voicemail","no_answer"].includes(outcome))return prev;
     const attempts=prev.attempts+1;
     return {...prev,attempts,lastAttempt:Date.now(),exhausted:!prev.connected&&attempts>=3};
   });
 }
 const field=useRef<HTMLTextAreaElement>(null);
 const input=inputs[language],detail=checkDetail(input,language),manual=edited[language];
 const current=origin[language];
 const replyCase=current?(current.differentEmail?undefined:current.caseId??current.suggestedExample):initial;
 const meeting=sets[language],cold=replyDraft(task,language,meeting,current?.questions,replyCase);
 const base={...meeting};
 for(const k of steps)if(!meetingAsks[language][k])base[k]=cold[k];
 const draft={...base,subject:manual.subject?.text??base.subject};
 let conflict=false;
 for(const channel of steps){
  const body=formatBody(draft[channel],manual[channel],language,detail);
  draft[channel]=body.text;
  if(channel===step)conflict=body.conflict;
 }
 const generated=origin[language],localWithNews=generated?.newsChannels?.includes(step)&&!generated?.localChannels?.includes(step);
 const localChannel=!localWithNews&&(generated?.local||generated?.localChannels?.includes(step));
 const source=localChannel&&news[language]?.source?undefined:news[language],pos=steps.indexOf(step);
 const label=(k:Channel)=>names[k];
 const declined=("whatsappDeclined" in task&&task.whatsappDeclined===true);
 const researchTask=task.type==="TODO"&&/^Follow-up · (Wrong number|All trials) ·/i.test(task.subject);
 const allowed=canWork&&!uncertain&&!task.doNotContact&&!paused&&!recovery&&!researchTask;
 const normalized=maqsamPhone(task.phone,task.country);
 const sameRecipient=returned?.active?.destination===(returned?.channel==="whatsapp"?normalized:safeLinkedInProfileUrl(task.linkedin));
 const details={...task,phone:normalized,whatsappOptIn:!declined&&(task.whatsappOptIn||consent)};
 const privateText=privateBriefText(draft[step])||(step==="email"&&privateBriefText(draft.subject));
 const href=allowed?channelUrl(step,details,draft):"";
 const recipient=step==="whatsapp"?normalized:step==="email"?task.email:task.linkedin;
 const change=(c:Channel)=>{
   if(externalPending)return;
   if(c==="call"&&step!=="call"&&progress.attempts&&!recovery&&comment.activityId===undefined){
     record(prev=>prev.filter(k=>k!=="call"));setDialedAt(0);
   }
   if(!explicitLanguage&&c!=="call"){
     if(!generated&&!input.name&&!input.opening&&!Object.values(manual).some(Boolean))setLanguage(defaultWritten);
     chooseLanguage(true);
   }
   setStep(c);setMessage("");setConfirmDone(false);setRequestReplace(undefined)};
 const blocked=channelBlocked(task,step);
 function channelsSaved(keys:StopKeys){
   version.current++;
   discardReturns(keys);setConsent(false);setConfirmDone(false);setRequestReplace(undefined);
   onStop?.("",keys);
   setMessage("Team restrictions saved. Close external drafts and record the request in HubSpot.");
 }
 async function copy(){
  try{await navigator.clipboard.writeText(draft[step]);setMessage("Copied")}
  catch{field.current?.select();setMessage("Select and copy the text.")}
 }
 async function generate(research:boolean,replace=false,background=false,caseId=research?undefined:generated?.caseId) {
  if(busy||!ai||!allowed||blocked||writing||externalPending)return;
  if(!replace&&Object.values(manual).some(Boolean)){setRequestReplace({research,caseId});return}
  setRequestReplace(undefined);
  setTried(x=>({...x,[language]:true}));
  const revision=version.current;
  if(!background)setBusy(true);
  write(true);setMessage("");
  try{
   const res=await fetch("/api/workspace/draft",{method:"POST",headers,signal:AbortSignal.timeout(45000),body:JSON.stringify({taskId:task.id,lang:language,research,...(caseId?{caseId}:{}),...(caseId&&caseId!==generated?.caseId?{}:generated?.angleCount?{angle:((generated.angle??0)+(research?0:1))%generated.angleCount}:!research&&generated&&!generated.local?{alternate:true}:{})})});
   if(!res.ok)throw Error(res.status===429?"limit":"unavailable");
   const result=await res.json() as NewsResult & Generation & {draft:DraftSet};
   if(!result.draft||![...steps,"subject" as const].every(k=>typeof result.draft[k]==="string"&&result.draft[k].trim()))throw Error();
   if(revision!==version.current)return;
   if(background&&spoken.current===language){
     result.draft={...result.draft,call:meeting.call};
     result.localChannels=[...new Set<Channel>([...result.localChannels??[],"call"])];
     result.newsChannels=result.newsChannels?.filter(k=>k!=="call");
   }
   setNews(x=>({...x,[language]:(research||result.source)?{source:result.source,newsStatus:result.newsStatus,newsReason:result.newsReason}:undefined}));
   setOrigin(x=>({...x,[language]:{caseId,suggestedExample:result.suggestedExample,questions:result.questions,angle:result.angle,angleLabel:result.angleLabel,angleCount:result.angleCount,cached:result.cached,fallbackReason:result.fallbackReason,local:result.local,localChannels:result.localChannels,newsChannels:result.newsChannels}}));
   const hint=result.suggestedExample;
   if(!caseId&&hint)selectExample(current=>current===example?hint:current);
   setSets(x=>({...x,[language]:result.draft}));
   setEdited(x=>({...x,[language]:{}}));
   if(!background)setMessage("");
  }catch(e){if(!background||version.current===revision)setMessage(e instanceof Error&&e.message==="limit"?"Team AI limit reached. Your draft is unchanged.":"Generation unavailable. Your draft is unchanged.")}
  finally{write(false);if(!background)setBusy(false)}
 }
 // One request covers all channels. Let fast navigation settle and never replace manual edits.
 const pendingDemo=task.form?.kind==="demo"&&Date.parse(task.form.at)>now-90*86400000;
 const auto=Boolean(ai&&allowed&&!pendingDemo&&!repeatForm&&!checkProduct&&step===selectedStep&&!related?.scheduled&&!related?.emailed&&!simulate&&!progress.connected&&history?.contact!=="connected"&&!blocked&&!writing&&task.company&&
   (step==="call"?task.insights&&guided&&normalized&&!dialedAt:recipient)&&
   !busy&&!tried[language]&&!generated&&!input.name&&!input.opening&&!Object.values(manual).some(Boolean)&&
   !logged.includes(step)&&!externalPending&&!confirmDone);
 const startDraft=useEffectEvent(()=>{if(auto)void generate(false,false,step==="call")});
 useEffect(()=>{
   if(!auto)return;
   const timer=window.setTimeout(()=>startDraft(),step==="call"?1200:300);
   return ()=>window.clearTimeout(timer);
 },[auto,language,step]);
 const preparing=writing||auto;
 async function complete() {
  if(busy||!canWork||externalPending||comment.dirty)return;
  if(simulate){setConfirmDone(false);onComplete();return;}
  setBusy(true);
  try{
   const res=await fetch("/api/workspace/tasks",{method:"POST",headers,body:JSON.stringify({action:"complete",taskId:task.id,confirm:true})});
   if(!res.ok||!(await res.json()).completed)throw Error();
   onComplete();
  }catch{setMessage("HubSpot did not confirm completion. Refresh to check.")}
  finally{setBusy(false);setConfirmDone(false)}
 }
 const trial=guided&&progress.attempts>0&&!progress.connected&&!recovery;
 const proposed=progress.connected||recovery||researchTask?undefined:short?
   step==="call"&&!progress.whatsapp&&!declined?"whatsapp":undefined:!trial?steps[pos+1]:
   step==="call"?suggestedStep(progress):step==="email"?"whatsapp":step==="whatsapp"&&progress.attempts===1?"call":step==="linkedin"?"call":"linkedin";
 const next=proposed&&!channelBlocked(task,proposed)?proposed:undefined;
 const arrow=<ArrowRight size={16}/>;
 const edit=(key:keyof DraftSet,text:string)=>{
  markDirty();
  const source=key!=="subject"&&(detail.name||detail.opening)
   ?localOpening(base[key],language,detail.name,detail.opening):undefined;
  setEdited(x=>({...x,[language]:{...x[language],[key]:{text,source}}}));
 };
 const personalize=(patch:Partial<Detail>)=>{
  markDirty();
  setInputs(x=>({...x,[language]:{...x[language],...patch}}));setMessage("");
 };
 function localDrafts(){
   if(!allowed||busy||blocked||writing||externalPending)return;
   if(Object.values(manual).some(Boolean)&&!window.confirm("Replace your edited drafts in this language with the selected example?"))return;
   version.current++;
   // Only the active language changes. Keep local details and each channel's closing choice.
   setNews(x=>({...x,[language]:undefined}));
   setOrigin(x=>({...x,[language]:{caseId:example,local:true}}));
   setSets(x=>({...x,[language]:exampleDraft(task,example,language)}));
   setEdited(x=>({...x,[language]:{}}));
   setRequestReplace(undefined);
   setMessage("Local drafts ready. Check the example against this contact before use.");
 }
 function useSample(){
   if((manual.email||manual.subject)&&!window.confirm("Replace your edited email with this example?"))return;
   const ar=language==="ar",role=caseFor(example,language,marketCode(task.country)).role;
   const sample=[greeting(task,language,"email"),sampleText(task.owner,example,language,task.country),
     repLabel(task.owner,language)+"\n"+repBrand(task.owner,language)].join("\n\n");
   markDirty();
   setEdited(x=>({...x,[language]:{...x[language],
     email:{text:localOpening(sample,language,detail.name,""),source:localOpening(base.email,language,detail.name,detail.opening)},
     subject:{text:(ar?"مثال عملي عن ":"An example for ")+role}}}));
   chooseLanguage(true);setStep("email");setRequestReplace(undefined);
   setMessage("Example only · check the recipient, language and permission. Nothing sent.");
 }
 const replyReady=allowed&&!!demoReview&&pendingDemo&&!repeatForm&&!checkProduct&&!externalPending&&!logged.length&&
   !related&&!dialedAt&&!short&&(!task.insights||history?.contact==="none");
 const replyFor=(via:"email"|"whatsapp",at:number)=>replyReady&&
   (via==="email"||normalized&&!sharedNumber(task,siblings))?demoReply({...task,trials:progress},demoReview,at,language,via):undefined;
 const insertDemoReply=(via:"email"|"whatsapp",at:number)=>{
   if(busy||writing)return;
   const answer=replyFor(via,at);
   if(!answer){setMessage("Recheck the latest demo request in Online leads.");return}
   markDirty();
   setEdited(x=>({...x,[language]:{...x[language],
     [via]:{text:localOpening(answer[via],language,detail.name,""),source:localOpening(base[via],language,detail.name,detail.opening)},
     ...(via==="email"?{subject:{text:answer.subject}}:{})}}));
   chooseLanguage(true);setStep(via);setRequestReplace(undefined);
   setMessage("Demo reply · check the details and timing. Nothing sent.");
 };
 const preferences=linked&&!simulate&&onStop&&!task.doNotContact&&!task.ownershipConflict?<>
      <ChannelPreferences task={task} mode={managerMode} busy={busy} lock={setBusy} onSaved={channelsSaved}
        onUncertain={()=>{version.current++;setUncertain(true);setPaused(true);setMessage("Preferences unconfirmed. Refresh before continuing.")}}/>
    </>:null;
 const cp=contactName(task.firstName,"en")||task.firstName||task.company||task.subject;
 return <section className={`${styles.contact} ${action.card}`}>
  <div className={action.header}>
    <div className={action.person}>
     <span className={action.avatar} aria-hidden>{cp.slice(0,1).toUpperCase()}</span>
     <div><small>{[repLabel(task.owner,"en"),repBrand(task.owner,"en"),task.country].filter(Boolean).join(" · ")}<MarketClock country={task.country} now={now}/></small>
      <h2 dir="auto">{cp}</h2>
      <p dir="auto">{[task.title,task.company].filter(Boolean).join(" · ")}</p>
     </div>
    </div>
    {simulate?<strong>Simulation</strong>:(task.contactUrl||task.taskUrl)&&<a href={task.contactUrl||task.taskUrl} target="_blank" rel="noreferrer">HubSpot <ExternalLink size={14}/></a>}
  </div>
  <div className={styles.inset}>
    <OutreachContext task={task}/>
    <TaskHiringBrief task={task}/>
    <div className={styles.subject}><span dir="auto">{task.subject.replace(/^\[SDR · Abdullah\]\s*/,"")}</span>{task.assignedByAbdullah&&<small>Created by Abdullah</small>}</div>
    {task.context&&<details><summary>Task notes</summary><p dir="auto">{task.context}</p></details>}
    {task.form&&!task.doNotContact&&<div role="note" aria-label="Online request" className={local.notice}>
      <strong>{formSummary(task.form)} · {new Date(Date.parse(task.form.at)+10800000).toISOString().slice(0,10)}</strong>
      {checkProduct&&<span>Check product and owner before using this seller’s draft.</span>}
      {repeatForm&&<span>Possible repeat. Same name and company on another demo form within 15 minutes.</span>}
      <span>Check the original request, prior replies and permission for this channel. Keep existing follow-ups.</span>
      {replyFor("email",now)&&<DemoReplyButton channel="email" disabled={busy||writing}
        edited={!!(manual.email||manual.subject)} insert={insertDemoReply}/>}
      {replyFor("whatsapp",now)&&<DemoReplyButton channel="whatsapp" disabled={busy||writing}
        edited={!!manual.whatsapp} insert={insertDemoReply}/>}
    </div>}
    {!task.doNotContact&&sharedNumber(task,siblings)&&<div role="note" aria-label="Shared number" className={local.notice}>
      Another contact in this list has the same number. Verify the recipient before calling or using WhatsApp.
    </div>}
    {linked&&!related&&!task.doNotContact&&<small>Loaded list only · Check All open for other callbacks.</small>}
    {related&&<div role="note" aria-label="Related tasks" className={local.notice}>
     {related.count} other open task{related.count===1?"":"s"} for this contact in the loaded list.
     {related.scheduled&&<> Next follow-up · {timeLabels.join(" / ")}. Check before reaching out.</>}
    </div>}
    {(progress.email||related?.emailed)&&!paused&&!simulate&&!task.doNotContact&&<small>Check your inbox before the next touch. Gmail is send-only here. Pause if they replied.</small>}
    {task.insights&&<ContactHistory history={history} unknown={task.kind==="unknown"}/>}
    {!canWork?<p>Read only. The assigned rep handles contact and completion.</p>:<>
    {guided&&!recovery&&<div className={styles.row}>
      <small>{progress.connected?"Connected · Review the next step":short?"Second attempt · keep it brief":progress.attempts+" of 3 unsuccessful calls"}</small>
      {!progress.connected&&<small>{task.workspaceChannels?(lane.length?"Review channel preferences":"No eligible channel in this step"):short?progress.whatsapp?"WhatsApp already logged · call only":"Call → WhatsApp once":"Call → Email → WhatsApp → Call → LinkedIn → Call"}</small>}
    </div>}
    {!uncertain&&(recovery||researchTask)&&preferences&&<div className={styles.inline}>{preferences}</div>}
    {uncertain?<p role="alert" className={styles.warning}>{uncertain==="review"?"Refresh the list to check the recipient and permissions before continuing.":"Restriction not confirmed. Refresh the list and check permissions before contacting this person."}</p>:
    recovery&&!task.doNotContact&&task.workspaceChannels?.call?<p>Calls stopped. Review the contact’s preferences before looking for a number.</p>:
    recovery&&!task.doNotContact?<TrialRecovery task={task} mode={managerMode} wrong={progress.wrong} disabled={busy} lock={setBusy}/>:
    researchTask?<p>Verify the contact details in HubSpot before making another call. See the task instructions above.</p>:<>
    {lane.length>0&&<ol className={action.steps} aria-label="Outreach sequence">
      {lane.map((k,i)=><li key={k} aria-current={step===k?"step":undefined}>
        <button type="button" aria-pressed={step===k} disabled={busy||externalPending} onClick={()=>change(k)}>
          <span aria-hidden>{i+1}</span>{label(k)}
        </button>
      </li>)}
    </ol>}
    {canWork&&!task.doNotContact&&!task.ownershipConflict&&!recovery&&!researchTask&&<div className={styles.row}>
      <ConversationGuide restricted={reviewLocked} stopRef={stopDialog} task={task} language={language} example={example} onSelect={selectExample}
       paused={paused} connected={!!progress.connected} pending={busy}
       onCalendar={!holdInvite&&!externalPending&&!channelBlocked(task,"email")&&task.email?()=>scheduler.current?.click():undefined}
       onStop={linked&&!simulate&&onStop?stopOutreach:undefined}
       onPause={linked&&!paused?()=>void pause(true,false):undefined}
       onLocal={allowed&&!blocked&&!writing&&!progress.connected&&!externalPending?localDrafts:undefined}
       onDraft={!paused&&!blocked&&!writing&&!externalPending&&ai&&!progress.connected?()=>void generate(false,false,false,example):undefined}
       onEmail={!paused&&!short&&!externalPending&&task.email&&!channelBlocked(task,"email")?useSample:undefined}/>
      {preferences}
      {progress.connected&&!paused&&<small>Connected · check what they asked for before reaching out again.</small>}
      {!externalPending&&!blocked&&!paused&&step!=="call"&&cold[step]!==meeting[step]&&<div className={action.languages} role="group" aria-label="Closing question">
       {([false,true] as const).map(v=><button key={String(v)} type="button" disabled={busy||!!manual[step]}
         aria-pressed={!!meetingAsks[language][step]===v}
         onClick={()=>{version.current++;setMeetingAsks(prev=>({...prev,[language]:{...prev[language],[step]:v}}));setMessage("")}}>
          {v?"Meet · 10 min":"Reply"}</button>)}
      </div>}
    </div>}
    {returned&&paused&&<p tabIndex={-1} data-message-review={task.id} role="status" className={styles.warning}>Send unconfirmed. Check {names[returned.channel]} and the HubSpot timeline before resuming. Finishing the task won’t log a send.</p>}
    {returned&&!paused&&!task.doNotContact&&!task.ownershipConflict?<ReturnedMessage
      key={returned.channel+String(returned.expiresAt)+String(sameRecipient)} active={sameRecipient?returned.active:undefined}
      ticket={returned} task={task} mode={managerMode} busy={busy} lock={setBusy}
      done={(result,reused)=>{
       clearReview(task,managerMode,returned.channel);
       updateReturns(prev=>prev.filter(t=>t.channel!==returned.channel));
       onDirty?.(modified.current||comment.dirty);
       if(result==="logged"){
        mark(returned.channel,undefined,reused);
        if(!reused&&step!==returned.channel)setMessage(names[returned.channel]+" logged in HubSpot.");
       }else if(result==="cleared"){
        setUncertain("review");
        setMessage("Reminder cleared. Refresh before continuing. No new log was created.");
       }else setMessage("Not sent. No new log was created.");
      }}/>:
     task.workspaceStop?<ContactStopNotice task={task} mode={managerMode} disabled={busy} lock={setBusy}/>:blocked&&(!paused||task.doNotContact||task.ownershipConflict)?<p className={styles.warning}>{task.workspaceChannels?.[step]?"This channel is stopped for the team. Review the buyer’s preferences.":task.ownershipConflict?"The contact or company has another SDR. Review ownership with Abdullah before outreach.":"Contact blocked by HubSpot preferences. Review the record."}</p>:paused?
    <>
     {progress.evidenceUnavailable&&<small role="alert">Reply history unavailable. Keep outreach paused and refresh to check their request.</small>}
     {linked&&!simulate&&!progress.evidenceUnavailable&&progress.evidence&&<div className={local.signals} role="group" aria-label="Label this reply">
      <strong>{names[progress.evidence.channel]} reply · optional</strong>
      <div>{replyKinds.filter(k=>k!=="unknown").map(k=><button type="button" disabled={busy} key={k}
       aria-pressed={progress.evidence?.value===k} onClick={()=>labelReply(k)}>{replyLabels[k]}</button>)}</div>
      <small>{progress.evidence.value==="declined"?"Keep outreach paused. Record a stop if they asked for no further contact. Select again only to correct this label.":
       progress.evidence.value==="price"?"Use the approved price on the requested channel only. No call or meeting. Change the label if their request changes.":
       holdInvite?"Share only what they asked for. Review their reply before offering a time.":
       "Pick what they said. Select again to clear. A label never sends an invite or resumes outreach."}</small>
      {progress.evidence.value==="meeting"&&!holdInvite&&!returned&&task.email&&!channelBlocked(task,"email")&&
        <div><button type="button" disabled={busy} onClick={()=>scheduler.current?.click()}>Check host calendars</button></div>}
      {progress.evidence.value==="declined"&&onStop&&<div><button type="button" disabled={busy} onClick={()=>stopDialog.current?.()}>Asked for no further contact…</button></div>}
     </div>}
     {!reviewLocked&&progress.evidence?.value==="example"&&!channelBlocked(task,progress.evidence.channel)&&
       <ReplyExample key={progress.replyAt} owner={task.owner} country={task.country} channel={names[progress.evidence.channel]}
         matched={progress.evidence.pack} suggested={example} language={language} busy={busy}/>}
     {!reviewLocked&&!returned&&linked&&!simulate&&progress.evidence&&!channelBlocked(task,progress.evidence.channel)&&
       (progress.evidence.value==="process"||progress.evidence.value==="need")&&
       <ReplyCoach key={progress.replyAt+"-"+progress.evidence.revision} owner={task.owner} country={task.country}
        signal={progress.evidence.value} language={progress.evidence.pack?.language??language}
        example={progress.evidence.pack?.example??example} busy={busy} allowCopy/>}
     {!reviewLocked&&<button className={styles.secondary} disabled={busy} onClick={()=>pause(false)}>Resume after reviewing reply</button>}
    </>:<>
    <div className={styles.row}><strong>{step==="call"?"Call opener":"Review draft"}</strong>
      {preparing?<small role="status" className={styles.writing}><Sparkles size={14}/>{step==="call"?"Preparing opener and messages…":"Writing email and follow-ups…"}</small>:
       !generated&&!manual[step]&&(initial?<small>Suggested example · {caseOptions.find(c=>c.id===initial)?.label}</small>:ai&&<small>Local draft · review before use</small>)}
      <div className={action.languages} role="group" aria-label="Draft language">
        {(["en","ar"] as const).map(l=><button key={l} type="button" aria-pressed={language===l} disabled={busy}
         onClick={()=>{chooseLanguage(true);setLanguage(l);setMessage("");setRequestReplace(undefined)}}>{l==="en"?"English":"Arabic"}</button>)}
      </div>
    </div>
    {(detail.nameError||detail.openingError)&&<p role="alert" className={styles.warning}>{detail.nameError||detail.openingError}</p>}
    {conflict&&<div className={local.notice}>Your edited opening is unchanged.
      <button className={styles.secondary} onClick={()=>setEdited(x=>({...x,[language]:{...x[language],[step]:undefined}}))}>
        Replace my {label(step)} edits with the personalized draft
      </button>
    </div>}
    {allowed&&!blocked&&!externalPending&&!privateText&&!(step==="email"&&task.mailReceipt)&&
      <HiringEditor key={["hiring",task.id,task.contactId,step,language].join("/")} task={task} channel={step} lang={language}
        body={draft[step]} subject={draft.subject} disabled={!!(busy||preparing||detail.name||detail.opening||conflict)}
        change={({body,subject})=>{
          edit(step,body);
          if(step==="email"&&subject!==draft.subject)edit("subject",subject);
          setRequestReplace(undefined);
          setMessage("");
        }}/>}
    {step==="email"&&<input lang={language} dir={language==="ar"?"rtl":"ltr"} value={draft.subject} disabled={busy} aria-label="Subject" onChange={ev=>edit("subject",ev.target.value)}/>}
    {privateText&&<p role="alert">Remove the private sales brief from this draft before sharing it.</p>}
    <textarea lang={language} dir={language==="ar"?"rtl":"ltr"} ref={field} rows={step==="email"?7:4} aria-label="Draft" value={draft[step]} disabled={busy} onChange={ev=>edit(step,ev.target.value)}/>
    <div className={`${styles.inline} ${action.tools}`}>
      <button className={styles.light} disabled={busy||preparing||privateText||!draft[step].trim()} onClick={copy}><Copy size={14}/>Copy</button>
      {ai?<><button className={styles.light} disabled={busy||writing||externalPending} onClick={()=>generate(false)}><Sparkles size={15}/>{generated&&(!generated.local||generated.angleCount)?"New angle":"AI draft"}</button><button className={styles.light} disabled={busy||writing||externalPending} onClick={()=>generate(true)}><Search size={15}/>Find news & draft</button></>:<small>Free local template</small>}
    </div>
    {step!=="call"&&allowed&&!blocked&&!externalPending&&!privateText&&!(step==="email"&&task.mailReceipt)&&
      <MessageCoach onCtaTest={setCtaTest} key={[task.id,task.contactId,step,language].join("/")} task={task}
        lang={language} channel={step} body={draft[step]} subject={draft.subject}
        disabled={busy||preparing} onApply={detail.name||detail.opening||conflict?undefined:({body,subject})=>{
          if(busy||preparing)return;
          edit(step,body);
          if(step==="email"&&subject!==draft.subject)edit("subject",subject);
          setRequestReplace(undefined);
          setMessage("");
        }}/>}
    {externalPending&&ai&&<small>Confirm or cancel the open message before drafting another set.</small>}
    {simulate&&ai&&<small>New AI requests use account credit. News search has a separate daily limit.</small>}
    {requestReplace!==undefined&&<div className={local.notice}>
      <span>Replace your edited {language==="ar"?"Arabic":"English"} drafts? Your personal details will stay.</span>
      <button type="button" className={styles.secondary} onClick={()=>setRequestReplace(undefined)}>Keep edits</button>
      <button type="button" className={styles.primary} onClick={()=>generate(requestReplace.research,true,false,requestReplace.caseId)}>Replace drafts</button>
    </div>}
    {generated&&!preparing&&<small role="status">{generated.caseId?"Work example · ":""}{localChannel?"Local draft · review the details":localWithNews?"Local draft · company news":source?.source?"AI draft · company news":"AI draft · no news used"}{generated.angleLabel&&!localChannel&&!localWithNews?" · "+generated.angleLabel:""}{generated.cached&&!localChannel?" · reused":""}
      {generated.fallbackReason==="limit"?" · team AI limit reached":generated.fallbackReason==="validation"?" · AI text failed review":generated.fallbackReason==="unavailable"?" · AI unavailable":""}</small>}
    {source&&(simulate&&source.source?<small>Company news · {source.source.date} · <bdi>{source.source.title}</bdi></small>:<NewsEvidence result={source}/>)}
    {step==="call"?<div className={styles.row}>{task.type==="CALL"?<>
      <MaqsamCallButton phone={task.phone} owner={task.owner} country={task.country} taskId={task.id}
        managerMode={managerMode} onPending={value=>{if(value)spoken.current=language;setBusy(value)}} onAccepted={()=>{spoken.current=language;comment.newAttempt();record(prev=>prev.filter(c=>c!=="call"));setDialedAt(Date.now())}} disabled={busy||!normalized||(comment.activityId!==undefined&&comment.dirty)} className={styles.primary}/>
      <small>{!normalized?"Check the phone number in HubSpot.":simulate?"Practice without calling the contact.":managerMode==="live"?
        "One click starts a live call on "+repLabel(task.owner,"en")+"’s open Maqsam dialer.":"Keep your Maqsam dialer open and signed in."}</small>
    </>:<small>Maqsam is available for call tasks.</small>}</div>:<>
      {step==="whatsapp"&&!task.whatsappOptIn&&!logged.includes(step)&&<label className={styles.inline}><input type="checkbox" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/>Contact consented to WhatsApp messages</label>}
      <div className={styles.row}><bdi dir="ltr">{recipient}</bdi>
       {simulate&&step!=="email"&&<ExternalAction channel={step}/>}
       {step==="email"&&href&&!simulate?<WorkspaceGmail ctaTest={ctaTest} onReceipt={onReceipt} lang={language} task={task} onSent={()=>mark("email")} draft={draft} managerMode={managerMode} onPending={setBusy} disabled={busy||preparing}/>:
        href&&simulate&&!busy?<PreviewMessage task={task} step={step} recipient={recipient} draft={draft} language={language}/>:
        !simulate&&step!=="email"?<ExternalOutreach key={step} task={details} channel={step} href={href}
          body={draft[step]} managerMode={managerMode} disabled={busy||preparing} lock={setBusy}
          remember={value=>{
            version.current++;
            setConfirmDone(false);
            updateReturns([{channel:step,expiresAt:value.expiresAt,receipt:"",active:value}]);
            onDirty?.(true);
          }} logged={logged.includes(step)}
          mark={reused=>mark(step,undefined,reused)}/>:step==="whatsapp"?<small>{!normalized?"Add a valid phone in HubSpot.":!details.whatsappOptIn?"Confirm existing consent to open WhatsApp.":"Enter a message first."}</small>:<small>Check the contact details and permissions.</small>}
      </div>{simulate&&<small>Preview here without opening an external app.</small>}
    </>}
    {(step==="call"||dialedAt>0)&&<div hidden={step!=="call"}>
      <WorkspaceLog key={"call"+dialedAt} comment={comment} task={{...task,trials:progress}} channel="call" body={draft.call} managerMode={managerMode} dialedAt={dialedAt}
        consent={false} disabled={busy} lock={setBusy} logged={logged.includes("call")} mark={(outcome,reused)=>mark("call",outcome,reused)}/>
    </div>}
    {simulate&&step!=="email"&&step!=="call"&&href&&<WorkspaceLog key={step} task={task} channel={step} body={draft[step]} managerMode={managerMode}
      consent={details.whatsappOptIn} disabled={busy} lock={setBusy} logged={logged.includes(step)} mark={()=>mark(step)}/>}
    {step!=="call"&&dialedAt>0&&!simulate&&<small role="status">{logged.includes("call")?"Call logged in HubSpot":"Checking Maqsam call status in the background"}</small>}
    <details className={local.fold}>
      <summary>Personalize{(detail.name||detail.opening)&&<span>Applied · {language==="ar"?"Arabic":"English"}</span>}</summary>
      <div className={local.fields}>
        <label>Recipient first name
          <input autoComplete="off" spellCheck={false} lang={language} dir={language==="ar"?"rtl":"ltr"} aria-label="Recipient first name"
            maxLength={40} disabled={busy} value={input.name} placeholder={contactName(task.firstName||"",language)}
            aria-invalid={!!detail.nameError} onChange={ev=>personalize({name:ev.target.value})}/>
        </label>
        <label>Personal opening
          <input autoComplete="off" spellCheck={false} lang={language} dir={language==="ar"?"rtl":"ltr"} aria-label="Personal opening"
            maxLength={180} disabled={busy} value={input.opening} aria-invalid={!!detail.openingError}
            onChange={ev=>personalize({opening:ev.target.value})}/>
        </label>
        <small>Optional · Use one detail you know. These fields stay in this task’s {language==="ar"?"Arabic":"English"} drafts and are never sent to AI.</small>
        {!simulate&&<JobExcerpt key={language} task={task} language={language} current={input.opening} disabled={busy}
          apply={opening=>personalize({opening})}/>}
        {(input.name||input.opening)&&<button type="button" className={styles.light} disabled={busy} onClick={()=>personalize(empty)}>Clear details</button>}
      </div>
    </details>
    <details className={local.fold}>
      <summary>Industry hook · {hook?.proof?.name||"choose an example"}<span>No AI credits</span></summary>
      <div className={local.fields}>
       <label>Industry for this draft
        <select value={sector} disabled={busy} onChange={e=>chooseSector(e.target.value as typeof sector)}>
          {!(task.owner==="daniel"?["healthcare","sports","education"]:["healthcare","sports","banking","airline"]).includes(sector)&&<option value={sector}>Choose a verified sector</option>}
          <option value="healthcare">Healthcare</option><option value="sports">Sports</option>
          {task.owner==="daniel"?<option value="education">Education</option>:<><option value="banking">Banking</option><option value="airline">Aviation</option></>}
        </select>
       </label>
       {hook&&hookText&&<>
        <p dir={language==="ar"?"rtl":"ltr"} style={{whiteSpace:"pre-line"}}>{localOpening(hookText[step],language,detail.name,detail.opening)}</p>
        {hook.proof?(simulate?<small>{hook.proof.kind} · {hook.proof.name}</small>:<a href={hook.proof.url} target="_blank" rel="noreferrer">{hook.proof.kind} · {hook.proof.name}<ExternalLink size={14}/></a>):<small>Example only · no customer endorsement</small>}
        <button className={styles.secondary} disabled={busy} onClick={()=>{
          if((manual[step]||step==="email"&&manual.subject)&&!window.confirm("Replace your edits for this channel with this example?"))return;
          markDirty();
          setSets(s=>({...s,[language]:{...s[language],[step]:hook.draft[step],...(step==="email"?{subject:hook.draft.subject}:{})}}));
          setEdited(s=>({...s,[language]:{...s[language],[step]:undefined,...(step==="email"?{subject:undefined}:{})}}));
          setOrigin(s=>({...s,[language]:{...s[language],differentEmail:step==="email"||s[language]?.differentEmail,questions:{...s[language]?.questions,[step]:undefined},localChannels:[...(s[language]?.localChannels||[]),step]}}));
          setMessage("Industry hook applied to "+label(step)+". Review before using.");
        }}>Use for {label(step)}</button>
       </>}
      </div>
    </details>
    </>}
    </>}
    <div className={styles.row}>
     {!holdInvite&&!uncertain&&!externalPending&&!channelBlocked(task,"email")&&!recovery&&!researchTask&&<WorkspaceScheduler actor={task.owner} task={{...task,trials:progress}} managerMode={managerMode} triggerRef={scheduler}
       suggestedAgenda={meetingAgenda(task.owner,example,language,task.country)}
       topic={task.owner==="daniel"||task.owner==="marita"?{owner:task.owner,example,country:task.country,language,evidence:progress.evidence}:undefined}/>}
     {!paused&&!recovery&&!researchTask&&!task.doNotContact&&<div className={styles.inline}>
      {linked&&!simulate&&(task.insights||onStop)&&<select aria-label="Reply channel and outcome" value={response} disabled={busy} onChange={e=>{
        if(e.target.value==="stop"){setResponse("unknown");stopDialog.current?.();return;}
        setResponse(e.target.value);
       }}>
       <option value="unknown">Reply · unknown channel</option>
       {onStop&&!task.ownershipConflict&&<option value="stop">Asked for no further contact…</option>}
       {(["email","whatsapp","linkedin"] as const).map(c=><optgroup key={c} label={names[c]}>
         <option value={c+"-reply"}>{names[c]} · replied</option>
         <option value={c+"-positive"}>{names[c]} · positive reply</option>
       </optgroup>)}
      </select>}
      <button className={styles.light} disabled={busy} onClick={()=>pause(true)}>{linked||simulate?"Reply received · pause":"Pause this view"}</button>
     </div>}
    </div>
    {trial&&!paused&&step==="call"&&!logged.includes("call")&&<small>Use Maqsam for attempt {progress.attempts+1}. A skipped step never counts as a call.</small>}
    </>}
    {logged.includes("call")&&(step==="call"||comment.dirty||recovery)&&<SyncedComment task={task} mode={managerMode} comment={comment} disabled={busy} lock={setBusy}/>}
    <div className={styles.research}>
    <WorkspaceAts key={task.id} task={task} canWork={canWork} ai={ai} onPending={setBusy} disabled={busy} managerMode={managerMode}/>
    {canWork&&!uncertain&&!externalPending&&!simulate&&!channelBlocked(task,"call")&&!paused&&<FindPhone task={task} mode={managerMode} disabled={busy} lock={setBusy}/>}
    </div>
  </div>
  {canWork&&<div className={styles.done}>
    {comment.dirty&&<small role="status">Save or clear your call comment before completing or rescheduling this task.</small>}
    {message&&<p role="status" className={styles.feedback}>{message}</p>}
     {!uncertain&&!externalPending&&!confirmDone&&next&&next!==step&&!paused&&!task.doNotContact&&<button className={styles.secondary} disabled={busy} onClick={()=>change(next)}>{step==="call"?"No answer · ":"Next · "}{label(next)}{next==="call"?" "+(progress.attempts+1):""} {arrow}</button>}
    {!uncertain&&!externalPending&&!confirmDone&&onReschedule&&!task.workspaceStop&&(!taskChannel||!task.workspaceChannels?.[taskChannel])&&<TaskReschedule task={{...task,trials:progress}} disabled={busy||comment.dirty} mode={managerMode} lock={setBusy} onSaved={onReschedule} onComplete={onComplete}/>}
    {confirmDone&&!externalPending?<><p>{simulate?"Advance in this simulation? The HubSpot task will stay open.":managerMode==="live"?
      "Complete "+repLabel(task.owner,"en")+"’s task in HubSpot?":"Complete this task in HubSpot?"}</p>
      {!simulate&&task.mailReceipt&&task.mailReceipt!=="logged"&&<p role="status" className={styles.warning}>
       {task.mailReceipt==="uncertain"?"Check the sender’s Gmail Sent folder first.":"Check sends has an unresolved HubSpot log for this email."} Completing removes this task from the open list.
      </p>}
      <button className={styles.secondary} disabled={busy} onClick={()=>setConfirmDone(false)}>Back</button>
      <button className={styles.primary} disabled={busy||comment.dirty} onClick={complete}>{simulate?"Confirm simulation":"Confirm completion"}</button></>:
      <button className={styles.primary} disabled={busy||externalPending||comment.dirty} onClick={()=>setConfirmDone(true)}><CheckCircle2 size={18}/>{simulate?"Simulate completion":progress.exhausted?"All trials done · Complete in HubSpot":"Mark done in HubSpot"}</button>}
    </div>}
 </section>
}
