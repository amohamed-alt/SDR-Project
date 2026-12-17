"use client";
import {reflectTrials,reflectStop} from "@/lib/trial-sequence";
import Image from "next/image";
import {AskTalentera} from "./AskTalentera";
import {SendChecks} from "./SendChecks";
import {DailyBrief} from "./DailyBrief";
import {WorkspaceReports} from "./WorkspaceReports";
import {TeamAccess,usesWorkGoogle} from "./TeamAccess";
import {PhoneCredits} from "./PhoneCredits";
import {GmailReadiness} from "./WorkspaceGmail";
import {TaskPlanner} from "./TaskPlanner";
import {InventoryReview} from "./InventoryReview";
import {HookPerformance} from "./HookPerformance";
import {QualityMonitor} from "./QualityMonitor";
import {InventoryComparison} from "./InventoryComparison";
import {KSA,UAE} from "@/lib/country-mix";
import {normalizeCountry} from "@/lib/country-normalization";
import type {TaskKind} from "@/lib/workspace-task-kind";
import {useEffect,useRef,useState} from "react";
import {ArrowRight,ArrowUpRight,CalendarDays,ChartNoAxesCombined,CheckCircle2,ChevronDown,Clock3,Headphones,Inbox,LayoutDashboard,ListChecks,LockKeyhole,RefreshCw,Search,Send,ShieldCheck,Sparkles,Target,UsersRound,X} from "lucide-react";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import {repLabel,repBrand,CALL_TARGET} from "@/lib/outreach-copy";
import type {WorkspaceScope,WorkspaceTasksResponse} from "@/lib/workspace-task-types";
import type {DashboardData} from "@/lib/types";
import type {WorkspaceActor} from "@/lib/workspace-auth";
import type {MorningStatus} from "@/lib/morning-schedule";
import {WorkspaceAssign} from "./WorkspaceAssign";
import {WorkspaceContact} from "./WorkspaceContact";
import {WorkspaceScheduler} from "./WorkspaceScheduler";
import {ManagerView,RepShortcuts} from "./ManagerView";
import {TeamView} from "./TeamView";
import {TeamPulse} from "./TeamPulse";
import type {ManagerMode} from "@/lib/rep-view";
import {worklistPosition} from "@/lib/worklist-position";
import {worklistHref} from "@/lib/worklist-entry";
import {useTaskStream} from "./useTaskStream";
import type {DemoReview,OpenOnlineTask} from "@/lib/demo-reply";
import {OnlineLeads} from "./OnlineLeads";
import {clearTabReviews} from "@/lib/channel-review";
import {TodayQueue} from "./TodayQueue";
import {NewsPreview} from "./NewsPreview";
import styles from "./OutreachHome.module.css";

type ManagerName="Abdullah"|"Bassam";
type Session={actor:WorkspaceActor|null;teamPulse?:boolean;managerName?:ManagerName;ai:boolean;demo:boolean;access?:Record<WorkspaceActor,boolean>;pinsPaused?:boolean;googleReady?:boolean;googleTalentera?:boolean;googleEvalufy?:boolean;googleExtra?:boolean};
type Tab="today"|"review"|"outreach"|"goals"|"performance"|"team"|"assign";
const reps=Object.keys(SDR_OWNERS) as SdrKey[];
const returnKey="sdr-manager-return";
// Store only an explicit opt-in to practice. A tab can never grant manager
// permissions or set a different identity through its URL or browser storage.
const practiceKey=(name:ManagerName)=>"sdr-practice-"+name;
function managerModeFor(s:Session):ManagerMode{
 if(s.actor==="manager"){
   try{if(sessionStorage.getItem(practiceKey(s.managerName??"Abdullah"))==="1")return "simulate"}
   catch{ /* Storage is optional. The active view keeps its mode in memory. */ }
 }
 return "live";
}
function managerDestination() {
 const params=new URLSearchParams(window.location.search);
 let rep=params.get("rep"),screen=params.get("screen");
 try {
   const saved=sessionStorage.getItem(returnKey);
   sessionStorage.removeItem(returnKey);
   if(!rep&&saved&&params.get("login")==="success"&&params.get("signin")==="manager"){
     const target=JSON.parse(saved);
     if(target.expires>Date.now()){rep=target.rep;screen=target.screen;}
   }
 }catch{ /* A blocked session store simply returns to Assign. */ }
 if(!rep||!Object.hasOwn(SDR_OWNERS,rep))return;
 if(screen==="worklist")return {owner:rep as SdrKey,tab:"worklist" as const};
 if(screen==="outreach")return {owner:rep as SdrKey,tab:params.get("review")==="contact"?"review" as const:"outreach" as const};
}
const categories={all:"All types",followup:"Follow-up",new:"New",unknown:"Check history"} as const;
type Meetings={status:string;performance?:{booked:number;held:number;inbound:number;outbound:number};syncedAt:string};
type RequestState<T>={data?:T;error?:boolean};
const request=async(url:string,body?:unknown)=>{
 const res=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
};
function useResource<T>(url:string,revision:number):RequestState<T>&{update:(change:(data:T)=>T)=>void}{
 const [item,set]=useState<{key:string;state:RequestState<T>}>();
 const key=url+"|"+revision;
 useEffect(()=>{
  let on=true;
  if(url)request(url).then(data=>{if(on)set({key,state:{data}})}).catch(()=>{if(on)set({key,state:{error:true}})});
  return ()=>{on=false};
 },[url,key]);
 return {...(item?.key===key?item.state:{}),update:change=>set(prev=>
   prev?.key===key&&prev.state.data?{key,state:{data:change(prev.state.data)}}:prev)};
}
const fmt=(n?:number)=>n===undefined?"—":n.toLocaleString("en-US");
const dateOnly=(value:string)=>value?new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"}).format(new Date(value)):"—";

const morningReasons={
 ready:"",inventory:"No more eligible leads",limit:"Scan limit reached",
 verification:"Queue could not be verified",uncertain:"Check HubSpot before adding tasks"
};

function MorningNotice({clock,revision}:{clock:number;revision:number}){
 const {data,error}=useResource<{day:string;firstDay?:string;enabled:boolean;report:MorningStatus|null}>("/api/workspace/morning",revision+Math.floor(clock/300_000));
 if(!clock||(!error&&(!data?.enabled||(data.firstDay&&data.day<data.firstDay))))return null;
 const day=dateOnly(new Date(clock).toISOString());
 const deadline=new Date(day+"T07:30:00+03:00");
 const overdue=deadline.getUTCDay()<=4&&clock>=deadline.getTime();
 const report=data?.day===day&&data.report?.day===day?data.report:null;
 const reps=["marita","daniel"] as const;
 const results=report?.results;
 if(!overdue&&(!report||report.state==="running"))return null;
 if(report?.state==="finished"&&reps.every(rep=>(results?.[rep]?.callable??0)>=CALL_TARGET&&results?.[rep]?.reason==="ready"))return <div className={styles.inline} aria-label="Morning target met">
   <b>Morning queue · {CALL_TARGET} unique numbers each</b>
   {reps.map(rep=><small key={rep}>{repLabel(rep,"en")} · {results?.[rep]?.added} added</small>)}
   <small>Today shows remaining open tasks. The morning run fills once.</small>
 </div>;
 const heading=error?"Morning queue report unavailable. Refresh to check again.":
  !report?"Morning queue report missing after 7:30 AM Riyadh time.":
  report.state==="running"?"Morning queues are still being prepared.":
  report.state==="failed"?"Morning queue update failed. Check HubSpot before adding tasks.":"Morning queues need review";
 return <div className={styles.warning+" "+styles.inline} role="status" aria-label="Morning queues">
  <strong>{heading}</strong>
  {results&&reps.map(rep=>{
   const row=results[rep],count=row?.callable;
   const gap=count==null?0:Math.max(0,CALL_TARGET-count);
   const reason=row&&morningReasons[row.reason];
   return <span key={rep}><b>{repLabel(rep,"en")}</b> · {count==null?"Unverified":count+"/"+CALL_TARGET+" callable"}
    {gap>0&&" · "+gap+" short"}{row&&" · "+row.added+" added"}{reason&&" · "+reason}</span>;
  })}
 </div>;
}

export function OutreachHome({today,from,to,initialOwner,initialLogin}:{today:string;from:string;to:string;initialOwner:SdrKey;initialLogin?:WorkspaceActor}){
 const lang="en";
 const [tab,setTab]=useState<Tab>("today");
 const [session,setSession]=useState<Session>({actor:null,ai:false,demo:false});
 const [owner,setOwner]=useState<SdrKey>(initialOwner),[loginAs,setLoginAs]=useState<WorkspaceActor>(initialLogin||initialOwner);
 const [checked,setChecked]=useState(false),[recovery,setRecovery]=useState(false);
 const googleLogin=usesWorkGoogle(loginAs,session.pinsPaused);
 const optionalGoogle=session.pinsPaused&&session.googleExtra&&(loginAs==="zein"||loginAs==="ursula");
 const [revision,refresh]=useState(0),[scope,setScope]=useState<WorkspaceScope>("today");
 const [wanted,openWanted]=useState("");
 const [enquiry,reviewEnquiry]=useState<DemoReview>();
 const [check,setCheck]=useState<"idle"|"waiting"|"ok"|"cached"|"error">("idle");
 const [search,setSearch]=useState(""),[fromManager,filterByManager]=useState(false);
 const [kind,filterKind]=useState<"all"|TaskKind>("all");
 const [worklistCountry,filterCountry]=useState("");
 const [opened,markOpened]=useState(()=>({key:"",ids:new Set<string>()}));
 const [selected,select]=useState(""),[error,setError]=useState(""),[status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const [returnTab,requestTab]=useState<Tab>("today");
 const [showAsk,ask]=useState(false),[clock,setClock]=useState<number>(0);
 const list=useRef<HTMLDivElement>(null),dialog=useRef<HTMLDialogElement>(null),contact=useRef<HTMLDivElement>(null);
 const actor=session.actor,manager=actor==="manager",logged=!!actor;
 const managerName=session.managerName??"Abdullah";
 const viewer=manager&&managerName==="Bassam";
 const administrator=manager&&!viewer;
 const [workMode,setWorkMode]=useState<ManagerMode>("live");
 const [simDone,setSimDone]=useState<string[]>([]);
 const [simulation,setSimulation]=useState(0);
 const [working,setWorking]=useState(false);
 const [draftDirty,setDraftDirty]=useState(false);
 const mode:ManagerMode|undefined=administrator&&(tab==="review"||tab==="outreach")?workMode:undefined;
 const canLeave=()=>!working&&(!draftDirty||window.confirm("Leave this draft? Unsaved edits will be lost."));
 const resetSimulation=()=>{setSimDone([]);setDraftDirty(false);setWorking(false);setSimulation(n=>n+1);setStatus("")};
 const changeMode=(next:ManagerMode)=>{
   if(!manager||!canLeave())return;
   resetSimulation();
   reviewEnquiry(undefined);setWorkMode(next);
   try{
     if(next==="simulate")sessionStorage.setItem(practiceKey(managerName),"1");
     else sessionStorage.removeItem(practiceKey(managerName));
   }catch{ /* The choice still applies until the page closes. */ }
 };
 const [panel,showPanel]=useState("Assignments");
 const [usageRevision,refreshUsage]=useState(0);
 const [validateCrm,checkCrm]=useState(0);
 const logCheck=useResource<Record<"calls"|"communications"|"emails"|"verification"|"phones",Record<string,boolean>>>(administrator&&tab==="assign"&&validateCrm?"/api/workspace/activity":"",validateCrm);
 const aiUsage=useResource<{verifierConfigured?:boolean;configured:boolean;model:string;workspace?:number;workspaceDailyLimit?:number|null;draft:number;dailyLimit:number;news:number;newsLimit:number;research:boolean}>(administrator&&tab==="assign"?"/api/workspace/ai-check":"",revision+usageRevision);
 async function verifyAI(){
   setCheck("waiting");
   try{
     const result=await request("/api/workspace/ai-check",{action:"verify"});
     setCheck(result.verified?(result.cached?"cached":"ok"):"error");
   }catch{setCheck("error")}
 }
 const oid=SDR_OWNERS[owner].ownerId,month=today.slice(0,7)+"-01";
 const range="ownerId="+oid+"&from="+month+"&to="+today;

 const end=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).toISOString().slice(0,10);
 const summary=useResource<DashboardData>(checked&&!viewer&&(tab==="today"||showAsk)?"/api/dashboard?profile=summary&"+range:"",revision);
 const meetings=useResource<Meetings>(checked&&!viewer&&(owner==="marita"||owner==="daniel")&&["today","review","outreach"].includes(tab)?"/api/dashboard/meeting-sheet?ownerId="+oid+"&from="+month+"&to="+end:"",revision);
 const tasks=useTaskStream(owner,scope,revision,logged&&!viewer&&(tab==="review"||showAsk&&tab!=="outreach"),mode);
 const days=summary.data?.dailyActivities,loggedToday=days?.find(x=>x.date===today)?.calls??(days?0:undefined);
 const targetLeft=loggedToday===undefined?undefined:Math.max(0,CALL_TARGET-loggedToday);
 const performance=meetings.data?.status==="unavailable"?undefined:meetings.data?.performance;
 const country=tab==="review"?worklistCountry:"";
 const countries=tab==="review"?[...new Set([KSA,UAE,country,...(tasks.data?.tasks||[]).map(task=>normalizeCountry(task.country||""))].filter(Boolean))]:[];
 const includesSearch=(x:WorkspaceTasksResponse["tasks"][number],value:string)=>
   [x.firstName,x.lastName,x.subject,x.company,x.phone,x.email,x.title,x.country].join(" ").toLowerCase().includes(value.trim().toLowerCase());
 const matches=tasks.data?.tasks.filter(x=>x.owner===owner&&(!mode||mode==="live"||!simDone.includes(x.id))&&(!country||normalizeCountry(x.country||"")===country)&&(!fromManager||x.assignedByAbdullah)&&includesSearch(x,search))||[];
 const rows=matches.filter(x=>kind==="all"||(x.kind??"unknown")===kind);
 const active=wanted?rows.find(row=>row.id===wanted):rows.find(x=>x.id===selected)||rows[0];
 // A later page may contain an earlier due time. Never swap the contact under an active draft.
 if(active&&(active.id!==selected||wanted)){select(active.id);if(wanted)openWanted("")}
 // Only the active contact card is opened. Keep local history while the
 // filters change. A new scan, role or scope starts an independent pass.
 const viewKey=tab==="review"&&logged?[tasks.key,simulation].join("/"):"";
 const visibleId=viewKey&&active?.id;
 const viewed=opened.key===viewKey?opened.ids:new Set<string>();
 if(opened.key!==viewKey||visibleId&&!viewed.has(visibleId)){
   markOpened({key:viewKey,ids:visibleId?new Set(viewed).add(visibleId):viewed});
 }
 const place=worklistPosition(rows,visibleId||"",viewed,tasks.scan);
 const following=place.next;
 useEffect(()=>{
   const root=list.current,row=root?.querySelector<HTMLButtonElement>("button[aria-pressed=true]");
   if(!root||!row)return;
   const bounds=root.getBoundingClientRect(),rect=row.getBoundingClientRect();
   if(rect.top<bounds.top||rect.bottom>bounds.bottom)root.scrollTop+=rect.top-bounds.top;
 },[active?.id,place.position]);
 const simulated=mode==="simulate"?tasks.data?.tasks.filter(row=>simDone.includes(row.id)).length||0:0;
 const completed=tasks.completed+simulated;
 const remaining=Math.max(0,(tasks.data?.total??0)-simulated);
 const moved=tasks.moved;
 const handled=completed+moved;
 const loading="Loading…";
 const reload=()=>refresh(x=>x+1);
 const clear=()=>{reviewEnquiry(undefined);select("");setSearch("");openWanted("");filterByManager(false);filterKind("all");filterCountry("");setStatus("")};
 const planner=administrator?<TaskPlanner key={owner} owner={owner} today={today} onChanged={()=>{clear();reload()}}/>:null;
 const switchOwner=(s:SdrKey)=>{if(!canLeave())return;clear();resetSimulation();setOwner(s);setLoginAs(s);if(manager)setScope("today")};
 const navigate=(s:Tab)=>{
   if(tab!==s&&!canLeave())return;
   if(tab!==s){setDraftDirty(false);reviewEnquiry(undefined)}
   if(s!=="review"&&s!=="outreach")resetSimulation();
   ask(false);setTab(s);setStatus("");window.scrollTo(0,0)
 };
 const openRep=(rep:SdrKey,scope?:WorkspaceScope)=>{
   if(!canLeave())return;
   window.location.assign(worklistHref({rep,scope,signin:manager?"manager":rep}));
 };
 const leaveTask=()=>{
   if(!canLeave())return false;
   reviewEnquiry(undefined);setDraftDirty(false);
   return true;
 };
 const filterWorklist=(keepActive:boolean,apply:()=>void)=>{
   if(active&&keepActive)select(active.id);
   else{
     if(!leaveTask())return;
     select("");
   }
   apply();
 };
 const switchScope=(s:WorkspaceScope)=>{if(!leaveTask())return;clear();setScope(s)};
 const openOnlineTask:OpenOnlineTask=(id,review)=>{
   if(!leaveTask())return false;
   clear();reviewEnquiry(review);setScope("all");openWanted(id);setTab("review");ask(false);reload();return true;
 };
 const nextTask=()=>{
   if(!following||!leaveTask())return;
   select(following.id);setStatus("");
 };
 const finishTask=(due?:string)=>{
   if(!active)return;
   select(following?.id??"");setDraftDirty(false);setWorking(false);
   if(mode==="simulate"){
     if(!due)setSimDone(ids=>[...ids,active.id]);setStatus("Simulated "+(due?"reschedule":"completion")+" · HubSpot is unchanged.");return;
   }
   tasks.finish(active.id,due);
   setStatus(due?"HubSpot confirmed reschedule · "+dateOnly(due)+" at "+new Date(due).toLocaleTimeString("en-GB",{timeZone:"Asia/Riyadh",hour:"2-digit",minute:"2-digit"})+" Riyadh":"HubSpot confirmed completion · "+(active.company||active.firstName||"Task"));
 };
 const startLogin=(s:WorkspaceActor,back:Tab=tab)=>{requestTab(back);setError("");setRecovery(false);setLoginAs(s);dialog.current?.showModal()};
 useEffect(()=>{
  let open=true;
  const ticker=setInterval(()=>setClock(Date.now()),60_000);
  request("/api/workspace/session").then((s:Session)=>{
    if(open){setClock(Date.now());setWorkMode(managerModeFor(s));setSession(s);setChecked(true);if(s.actor&&s.actor!=="manager")setOwner(s.actor);
      const params=new URLSearchParams(window.location.search);
      const result=params.get("login");
      const target=s.actor==="manager"?managerDestination():undefined;
      if(s.managerName==="Bassam"){setTab("performance");ask(false);return;}
      if(s.actor==="manager"&&s.managerName==="Abdullah"&&params.get("team")==="usage"){setTab("team");return;}
      if(s.actor==="manager"&&(target||initialLogin&&initialLogin!=="manager")){
        if(!target||target.tab==="worklist"){
          window.location.replace(worklistHref({rep:target?.owner||initialOwner,signin:"manager"}));
          return;
        }
        setOwner(target.owner);
        setTab(target.tab);
      }else if(s.actor&&s.actor!=="manager"&&params.get("screen")==="outreach"){
        setTab(params.get("review")==="contact"?"review":"outreach");
      }else if(result==="error"&&!initialLogin){
        if(s.actor)setStatus("The Google sign-in link expired. Your current account is still signed in.");
        else{
          setError("The Google sign-in link expired. Select your name and sign in again.");
          dialog.current?.showModal();
        }
      }else if(initialLogin&&initialLogin!==s.actor){
        if(result==="error"||result==="success")setError("Google sign-in failed. Choose the work account linked to your name.");
        dialog.current?.showModal();
      }else if(result==="error")setStatus("Google sign-in failed. Your current account is still signed in.");
      else if(s.actor==="manager"&&initialLogin==="manager"){
        if(result==="success")setTab("assign");
      }
    }
  }).catch(()=>{if(open){
    setStatus("Could not check your session. Reload the page to try again.");
    setError("Could not check your session. Reload the page to try again.");
  }});
  return ()=>{open=false;clearInterval(ticker)};
 },[initialLogin,initialOwner]);
 async function pauseCodes(paused:boolean){
   const data:Session=await request("/api/workspace/session",{action:"pause-pins",actor:"manager",paused,confirm:true});
   if(data.actor!=="manager"||data.pinsPaused!==paused)throw Error("Session changed");
   setSession(previous=>previous.actor==="manager"?data:previous);
 }
 async function auth(action:"login"|"logout",code=""){
  setBusy(true);setError("");
  try{
   const data=await request("/api/workspace/session",{action,actor:loginAs,code});
   if(action==="logout")clearTabReviews();
   clear();resetSimulation();ask(false);setCheck("idle");setWorkMode(managerModeFor(data));setSession({...data,ai:data.ai??session.ai,demo:data.demo??session.demo,pinsPaused:data.pinsPaused??session.pinsPaused});
   if(data.actor&&data.actor!=="manager")setOwner(data.actor);
   const dest=data.actor&&returnTab!=="assign"?returnTab:data.actor==="manager"?(data.managerName==="Bassam"?"performance":"assign"):"today";
   const target=data.actor==="manager"&&data.managerName!=="Bassam"?managerDestination():undefined;
   if(target?.tab==="worklist"){
     window.location.replace(worklistHref({rep:target.owner,signin:"manager"}));
     return;
   }
   if(target)setOwner(target.owner);
   const team=data.actor==="manager"&&data.managerName==="Abdullah"&&new URLSearchParams(window.location.search).get("team")==="usage";
   setTab(team?"team":target?.tab||dest);dialog.current?.close();reload();
  }catch(e){const msg=e instanceof Error&&e.message==="429"?"Too many attempts. Wait five minutes before trying again.":googleLogin?"Check the admin password and try again.":"Check your code or ask Abdullah for a new one.";if(action==="login")setError(msg);else setStatus("Could not sign out. Check your connection and try again.")}
  finally{setBusy(false)}
 }
 const nav:[Tab|"worklist",string,typeof Target][]=[
  ["today","My day",LayoutDashboard],["worklist","Worklist",ListChecks],["outreach","Outreach",Send],["goals","Goals",Target],["performance","Performance",ChartNoAxesCombined]
 ];
 if(administrator)nav.push(["team","Team",UsersRound]);
 if(administrator||!actor)nav.push(["assign","Assign",Inbox]);
 const chooseOwner=<label className={styles.selector}><UsersRound size={16}/>{manager&&<small>{viewer?"Report for":"View as"}</small>}<select aria-label={"SDR"} value={owner} disabled={working||logged&&!manager} onChange={e=>switchOwner(e.target.value as SdrKey)}>{reps.map(v=><option key={v} value={v}>{repLabel(v,lang)} · {repBrand(v,lang)}</option>)}</select><ChevronDown size={13}/></label>;
 if(viewer)return <div className={styles.app} data-sdr-workspace="daily" data-performance-only="true" lang="en" dir="ltr">
   {session.teamPulse&&<TeamPulse area="Performance"/>}
   <header className={styles.bar}><div className={styles.wrap}>
     <Image src="/talentera-logo-light.svg" alt="Talentera" width={123} height={35} priority/>
     <b>Bassam · Performance only</b>
   </div></header>
   <main className={styles.wrap}>
     <div className={styles.toolbar}>{chooseOwner}<div className={styles.inline}>
      <button className={styles.light} onClick={reload}>Refresh</button>
      <button className={styles.secondary} disabled={busy} onClick={()=>auth("logout")}>Sign out</button>
     </div></div>
     {status&&<div role="status">{status}</div>}
     <WorkspaceReports readOnly tab="performance" owner={owner} today={today} from={from} to={to} revision={revision}/>
   </main>
 </div>;
 const goal=(title:string,value:number|undefined,limit:number)=><div className={styles.goal}><div className={styles.row}><strong>{title}</strong><bdi dir="ltr">{fmt(value)} / {fmt(limit)}</bdi></div><progress max={limit} value={Math.min(limit,value??0)}/></div>;
 const signInPrompt=<section className={styles.card}>
   <div className={styles.empty}><LockKeyhole size={25}/><strong>{"Sign in for your tasks"}</strong>
    <p>{!checked?"Checking sign-in options…":usesWorkGoogle(owner,session.pinsPaused)?"Use your work Google account.":"Choose your name and enter your private workspace code."}</p>
    <div className={styles.inline}><button className={styles.primary} disabled={!checked} onClick={()=>startLogin(owner,tab)}>{"Sign in as "+repLabel(owner,lang)}</button>
    <button className={styles.secondary} disabled={!checked} onClick={()=>startLogin("manager",tab)}>Sign in as manager</button></div></div>
 </section>;
 const contactReview=<div className={styles.review}>
  <section className={styles.card+" "+styles.taskList} inert={working}>
   <div className={styles.row}><h2>Contact review</h2>{mode==="live"&&planner}{logged&&<OnlineLeads key={owner+":"+mode} owner={owner} openTask={openOnlineTask} disabled={working}/>}{logged&&<WorkspaceAssign key={simulation} owner={owner} manager={false} managerMode={mode} today={today} onChanged={manager?()=>{}:reload} lang={lang}/>}</div>
   {logged&&tasks.data&&<section className={styles.pace} aria-label="Task progress">
    <div className={styles.row}><strong>{fmt(remaining)} open</strong>
     <small>{completed} {mode==="simulate"?"simulated":"done"}{moved?" · "+moved+" moved":""} in this view</small>
     <SendChecks onReceipt={tasks.recordMail} owner={owner} mode={mode} tasks={tasks.data.tasks} incomplete={tasks.scan!=="ready"} busy={working}
      openTask={id=>{
       if(active?.id===id)return true;
       if(!leaveTask())return false;
       if(!rows.some(t=>t.id===id))clear();
       select(id);openWanted("");setStatus("");return true;
      }}/>
     <button type="button" className={styles.primary} title="Leave this task open in HubSpot" disabled={!following||working} onClick={nextTask}>{place.label} <ArrowRight size={15}/></button>
    </div>
    {place.position>0&&<small className={styles.position} role="status" aria-label="Worklist position" title="Opened in this view only. Next leaves the task open in HubSpot. Refresh to check new assignments.">
      <span>{place.position} of {rows.length}{tasks.scan!=="ready"?" loaded":""}</span>
      {place.unopened>0?<span>{place.unopened} unopened{place.above===place.unopened?" above":place.above?" · "+place.above+" above":""}</span>:
        <span>{tasks.scan==="ready"?"All opened · "+(rows.length===1?"Only match":"Refresh for new tasks"):tasks.scan==="error"?"Partial list":"Checking more tasks…"}</span>}
    </small>}
    <progress aria-label="Tasks resolved in this view" max={remaining+handled||1} value={handled}/>
    {tasks.scan==="loading"&&<small role="status">Loading more · {fmt(tasks.data.tasks.length)} of {fmt(tasks.data.total)} loaded</small>}
   </section>}
   <details className={styles.contactPicker}>
    <summary>Find another task</summary>
    <div className={styles.pickerControls}>
   <div className={styles.filters}>
     {(["today","overdue","all"] as const).map((s,i)=><button key={s} aria-pressed={scope===s} onClick={()=>switchScope(s)}>{["Today","Overdue","All open"][i]} {scope===s&&logged&&tasks.data?fmt(tasks.data.total):""}</button>)}
   </div>
    <div className={styles.row}><label className={styles.find}><Search size={15}/><input type="search" value={search} onChange={e=>filterWorklist(!!active&&includesSearch(active,e.target.value),()=>setSearch(e.target.value))} placeholder="Search all tasks in this view" aria-label="Search tasks"/></label>
    <button className={styles.light} aria-pressed={fromManager} onClick={()=>filterWorklist(fromManager||!!active?.assignedByAbdullah,()=>filterByManager(!fromManager))}>{"From Abdullah"}</button></div>
    {tab==="review"&&<div className={styles.countryFilter}>
      <label>Country
        <select value={country} onChange={e=>filterWorklist(!e.target.value||normalizeCountry(active?.country||"")===e.target.value,()=>{filterCountry(e.target.value);setStatus("")})}>
          <option value="">All countries</option>
          {countries.map(name=><option key={name} value={name}>{name===UAE?"UAE":name}</option>)}
        </select>
      </label>
      {tasks.data&&<small aria-live="polite">{rows.length} of {tasks.data.tasks.length} shown</small>}
    </div>}
    <div className={styles.categories} role="group" aria-label="Task types">
     {(Object.keys(categories) as (keyof typeof categories)[]).map(key=><button key={key} aria-pressed={kind===key} onClick={()=>filterWorklist(key==="all"||(active?.kind??"unknown")===key,()=>filterKind(key))}>
      {categories[key]}{tasks.data&&<b>{key==="all"?matches.length:matches.filter(x=>(x.kind??"unknown")===key).length}</b>}
     </button>)}
    </div>
    {!tasks.data?(!tasks.error&&<p>{loading}</p>):
    <div ref={list} className={styles.list}>{rows.map(x=>{
     const overdue=!!x.due&&Date.parse(x.due)<clock;
     return <button key={x.id} aria-pressed={active?.id===x.id} onClick={()=>{if(x.id!==active?.id&&!leaveTask())return;openWanted("");select(x.id);setStatus("");if(window.innerWidth<960)contact.current?.scrollIntoView({behavior:"smooth"})}}>
       <span className={styles.row}><b dir="auto">{x.company||x.firstName||x.subject}</b><small className={overdue?styles.late:""}><Clock3 size={13}/>{overdue?"Overdue":dateOnly(x.due)}</small></span>
          <span dir="auto">{[x.firstName,x.subject.replace(/^\[SDR · Abdullah\]\s*/,"")].filter(Boolean).join(" · ")}</span>
       <small><span className={styles.kind} data-kind={x.kind}>{categories[x.kind??"unknown"]}</span>
        {[x.managedNew?"Managed stock":"Fixed schedule",x.assignedByAbdullah?"Created by Abdullah":"",x.country,overdue?dateOnly(x.due):""].filter(Boolean).join(" · ")}</small>
     </button>})}
     {!rows.length&&tasks.scan==="loading"&&<small>Searching the remaining tasks…</small>}
     {!rows.length&&tasks.scan==="ready"&&<div className={styles.empty}><CheckCircle2 size={22}/>{"No matching tasks."}
       {country?<button className={styles.secondary} onClick={()=>{filterCountry("");select("")}}>Clear country filter</button>:
         <button className={styles.secondary} onClick={()=>switchScope(scope==="all"?"today":"all")}>{scope==="all"?"Today":"All open"}</button>}</div>}
    </div>}
    </div>
   </details>
    {tasks.error&&<p className={styles.warning} role="alert">{tasks.data?"Only part of the list loaded.":"Could not load tasks."} Refresh and check your sign-in.</p>}
    {wanted&&tasks.scan!=="loading"&&!active&&<div className={styles.warning}>{tasks.error?"Could not check the selected task.":"This task is no longer available."} <button onClick={()=>{reviewEnquiry(undefined);openWanted("")}}>Show current tasks</button></div>}
   {tasks.data&&!rows.length&&!wanted&&<p role="status">No matching tasks. Use Find another task to change the filters.</p>}
  </section>
  <div ref={contact} className={styles.side}>
   {active?<WorkspaceContact key={[owner,active.id,mode,simulation].join(":")} task={active} demoReview={enquiry} siblings={tasks.data?.tasks} lang={lang} ai={session.ai} canWork={manager||actor===active.owner}
    managerMode={mode} onReceipt={tasks.recordMail} onPending={setWorking} onDirty={setDraftDirty}
    onStop={(key,channels)=>tasks.update(data=>({...data,tasks:reflectStop(data.tasks,active.contactId,key,channels)}))}
        onProgress={trials=>tasks.update(data=>({...data,tasks:reflectTrials(data.tasks,active,trials)}))}
    onComplete={()=>finishTask()} onReschedule={finishTask}/>:
    wanted&&tasks.scan==="loading"?<section className={styles.card} role="status">Finding the selected HubSpot task…</section>:
    <section className={styles.card}><div className={styles.row}><h2>{"Monthly meetings"}</h2><CalendarDays size={22}/></div>
      {performance?<div className={styles.counts}>{[["Booked",performance.booked],["Held",performance.held],["Inbound",performance.inbound],["Outbound",performance.outbound]].map(([key,value])=><div key={key}><b>{value}</b><span>{key}</span></div>)}</div>:
       <p>{meetings.error||meetings.data?.status==="unavailable"||!["marita","daniel"].includes(owner)?"Tracker unavailable.":loading}</p>}
      <div className={styles.row}><small>{"Tracker · meeting date"}</small><a href={"/?acq="+owner+"&view=core&from="+from+"&to="+to}>Inbound vs Outbound <ArrowUpRight size={14}/></a></div>
      <div className={styles.hint}><Headphones size={20}/><span>{"Sign in to Maqsam and keep the dialer open. You can choose any channel directly."}</span></div>
    </section>}
  </div>
 </div>;

 const worklist=(scope:WorkspaceScope)=>openRep(owner,scope);
 return <div className={styles.app} data-sdr-workspace="daily" data-focus={logged&&!showAsk&&(tab==="review"||tab==="outreach")?"work":undefined} lang="en" dir="ltr" translate="no">
  {session.teamPulse&&logged&&<TeamPulse area={tab==="team"?"Team":tab==="assign"?"Assign":tab==="performance"?"Performance":tab==="review"||tab==="outreach"?"Outreach":"Command Center"}/>}
  <header className={styles.bar}><div className={styles.wrap}>
    <button className={styles.brand} onClick={()=>navigate("today")}><Image src="/talentera-logo-light.svg" alt="Talentera" width={123} height={35} unoptimized priority/></button>
    <nav aria-label="Workspace">{nav.map(([k,text,Icon])=><button key={k} aria-current={(tab==="review"?"outreach":tab)===k?"page":undefined} onClick={()=>k==="worklist"?openRep(owner):k==="assign"&&!manager?startLogin("manager","assign"):navigate(k)}><Icon size={16}/>{text}</button>)}</nav>
    <div className={styles.inline}><button disabled={!checked} aria-expanded={showAsk} onClick={()=>ask(!showAsk)}><Sparkles size={16}/>Ask Talentera</button></div>
  </div></header>
  <main className={styles.wrap}>
    <div className={styles.toolbar}>
     <div className={styles.inline}>{chooseOwner}<span><CalendarDays size={15}/>{new Date(today+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</span>{session.demo&&<b>Demo</b>}</div>
     <div className={styles.inline}>{manager&&<b>{managerName} · Manager</b>}
      {actor&&<WorkspaceScheduler key={[actor,managerName,owner,mode].join(":")} actor={mode?owner:actor} managerMode={mode} managerName={session.managerName}/>}
      <button className={styles.light} aria-label="Open GTM command palette" title="Search GTM (Ctrl / Cmd + K)" onClick={()=>window.dispatchEvent(new Event("sdr:search"))}><Search size={15}/>Search</button>
      <button className={styles.light} disabled={working} onClick={()=>{if(!canLeave())return;resetSimulation();reload()}}><RefreshCw size={15}/>Refresh</button>
      <button className={styles.secondary} disabled={busy||working} onClick={()=>logged?auth("logout"):startLogin(owner)}><ShieldCheck size={16}/>{logged?"Sign out":"Sign in"}</button></div>
    </div>
    {administrator&&!session.demo&&!mode&&<MorningNotice clock={clock} revision={revision}/>}
    {mode&&<ManagerView key={owner} owner={owner} mode={mode} managerName={managerName} disabled={working}
      reset={()=>{if(canLeave()){clear();resetSimulation()}}}
      setMode={changeMode}/>}
    {administrator&&(tab==="team"||tab==="assign")&&<RepShortcuts onOpen={openRep}/>}
    {administrator&&tab==="team"&&<TeamView quality={()=>{showPanel("Quality & sync");navigate("assign")}} changed={reload}/>}
    {status&&<div className={styles.hint} role="status">{status}<button aria-label="Dismiss message" onClick={()=>setStatus("")}><X size={14}/></button></div>}
    {summary.error&&<p className={styles.warning}>HubSpot data is unavailable. Refresh to try again.</p>}
    {showAsk&&<section className={styles.card}><div className={styles.row}><h2>Ask Talentera</h2><button aria-label="Close" className={styles.light} onClick={()=>ask(false)}><X size={18}/></button></div>
     {logged?<AskTalentera key={actor+":"+owner} owner={owner} enabled={session.ai}/>:<button className={styles.secondary} onClick={()=>startLogin(owner)}>Sign in to ask about performance</button>}
     <details><summary>How many calls are left?</summary><p>{targetLeft==null?"Waiting for logged calls.":fmt(targetLeft)+" left today based on calls logged in HubSpot."}</p></details>
     <details><summary>Who is next?</summary><p>{active?active.company||active.subject:"Review overdue tasks first."}</p><button className={styles.secondary} onClick={()=>worklist("overdue")}>Review overdue tasks</button></details>
     <details><summary>How do I draft a message?</summary><p>Choose a task and a channel, then edit the draft in English or Arabic. Review it in the app before sending.</p><button className={styles.secondary} onClick={()=>navigate("outreach")}>Open outreach</button></details></section>}
    {tab==="today"&&<DailyBrief key={owner+":"+revision} today={today} owner={owner} summary={summary.data} tracker={performance} trackerUnavailable={!!meetings.error||!!meetings.data&&!performance}
      logged={logged} signIn={()=>startLogin(owner)} worklist={worklist} plan={()=>navigate("goals")} reload={reload}
      start={()=>logged?navigate("outreach"):startLogin(owner,"outreach")}/>}
    {(tab==="goals"||tab==="team"||tab==="performance")&&<WorkspaceReports tab={tab} owner={owner} today={today} from={from} to={to} revision={revision}/>}
    {(tab==="review"||tab==="outreach")&&<>
      <div className={styles.row+" "+styles.workTitle}>
       <h1>Outreach</h1>
       {logged&&<button type="button" className={styles.secondary} disabled={working} onClick={()=>navigate(tab==="review"?"outreach":"review")}>
         {tab==="review"?"Back to today’s queue":"Review a contact"}
       </button>}
      </div>
      {!logged?signInPrompt:tab==="review"?contactReview:<TodayQueue key={[owner,revision,mode,simulation].join(":")} owner={owner} today={today} ai={session.ai}
        managerMode={mode} onPending={setWorking} onDirty={setDraftDirty} openOnlineTask={openOnlineTask}
        simulationDone={simDone} simulateDone={id=>setSimDone(ids=>[...ids,id])} refresh={reload}/>}</>}
    {tab==="assign"&&administrator&&<>
      <div className={styles.row}><h1>Assign tasks</h1>{planner}</div>
      <div className={styles.categories} role="group" aria-label="Manager tools">
       {["Assignments","Inventory review","Quality & sync","Hook performance"].map(label=>
         <button key={label} aria-pressed={panel===label} onClick={()=>showPanel(label)}>{label}</button>)}
      </div>
      {panel==="Inventory review"&&<InventoryReview/>}
      {panel==="Quality & sync"&&<QualityMonitor/>}
      {panel==="Hook performance"&&<HookPerformance/>}
      <div hidden={panel!=="Assignments"} style={panel==="Assignments"?{display:"contents"}:undefined}>
      <InventoryComparison key={revision} onChanged={reload}/>
      <WorkspaceAssign key={owner} owner={owner} manager={true} today={today} lang="en" onChanged={reload}/>
      <PhoneCredits/>
      <TeamAccess access={session.access} onChange={access=>setSession(s=>({...s,access}))}
        pinsPaused={session.pinsPaused} googleReady={session.googleReady} onPause={pauseCodes}/>
      <section className={styles.card}>
       <div className={styles.row}><h2>HubSpot activity logging</h2>
        <button className={styles.secondary} onClick={()=>checkCrm(n=>n+1)}>Check CRM fields</button></div>
       <small>Read-only checks for contact fields, activity links and Gmail connections. No messages, paid lookups or CRM writes.</small>
       {validateCrm>0&&<div role="status">{logCheck.error?"CRM check unavailable.":logCheck.data?
         (["calls","communications","emails","verification","phones"] as const).map(k=>{
           const failures=Object.entries(logCheck.data?.[k]||{status:false}).filter(([,ok])=>!ok).map(([name])=>name);
           const label={calls:"Calls",communications:"WhatsApp & LinkedIn",emails:"Email",verification:"MillionVerifier Status",phones:"Contact creation"};
           return <p key={k}>{label[k]} · {failures.length?"Review "+failures.join(", "):k==="verification"?"Mapping verified":"Fields and links verified"}</p>;
         }):"Checking HubSpot…"}</div>}
       {validateCrm>0&&<GmailReadiness key={validateCrm}/>}
      </section>
      <section className={styles.card}>
        <div className={styles.row}><h2>{"Team usage today"} · OpenAI</h2>
        <button className={styles.secondary} disabled={!aiUsage.data?.configured||check==="waiting"} onClick={verifyAI}>
        {check==="waiting"?loading:"Test connection"}</button></div>
        {aiUsage.data?<><p><bdi>{aiUsage.data.model}</bdi> · {aiUsage.data.configured?"Key configured":"Not configured"}</p>
        <p>MillionVerifier · {aiUsage.data.verifierConfigured?"Key configured · safe addresses only":"Unavailable · email sending blocked"}</p>
        {aiUsage.data.workspace!==undefined&&<p><b>Workspace drafts · {aiUsage.data.workspace}</b> {aiUsage.data.workspaceDailyLimit==null?"requests today · no daily cap":"of "+aiUsage.data.workspaceDailyLimit+" today"} · 30-day reuse for matching inputs</p>}
        {goal("Other AI requests",aiUsage.data.draft,aiUsage.data.dailyLimit)}
        {aiUsage.data.research?goal("News searches",aiUsage.data.news,aiUsage.data.newsLimit):<p>{"News lookup is disabled"}</p>}</>:aiUsage.error?
          <div className={styles.inline}><p role="alert">Could not load usage.</p>
          <button type="button" className={styles.secondary} onClick={()=>refreshUsage(n=>n+1)}>Retry usage</button></div>:
          <p>{loading}</p>}
        <small role="status">{check==="ok"?"Live OpenAI request passed.":check==="cached"?"Verified today using the cached check.":check==="error"?"Check failed. Review key access and credit.":"A brief test uses no customer data. Counts include failed attempts."}</small>
        <NewsPreview lang={lang} onChecked={()=>refreshUsage(n=>n+1)}/>
      </section>
      </div>
    </>}
    <footer className={styles.toolbar}><small>Talentera · SDR Command Center</small><div className={styles.inline}><a href={"?acq="+owner+"&view=core&from="+from+"&to="+to}>Inbound vs Outbound <ArrowUpRight size={15}/></a><a href="?acq=intelligence&studio=tools">SDR Tools <ArrowUpRight size={15}/></a></div></footer>
  </main>

  <dialog aria-labelledby="sign-in-title" className={styles.dialog} ref={dialog} onClose={()=>{setRecovery(false);dialog.current?.querySelector("form")?.reset()}}>
    <form className={styles.card} onSubmit={ev=>{
      ev.preventDefault();
      if(checked&&!busy&&(!googleLogin||recovery&&loginAs==="manager"))void auth("login",String(new FormData(ev.currentTarget).get("code")||""));
    }}>
     <div className={styles.row}><h2 id="sign-in-title">Sign in</h2><button type="button" className={styles.light} aria-label="Close" onClick={()=>dialog.current?.close()}><X/></button></div>
     <label>Account<select value={loginAs} disabled={busy||!checked} onChange={e=>{setError("");setRecovery(false);setLoginAs(e.target.value as WorkspaceActor)}}>{["manager",...reps].map(s=><option key={s} value={s}>{s==="manager"&&session.pinsPaused?"Abdullah or Bassam":repLabel(s,lang)} · {s==="manager"?"Manager":repBrand(s,lang)}</option>)}</select></label>
     {!checked&&!error&&<small>Checking sign-in options…</small>}
     {checked&&(googleLogin||optionalGoogle)&&<>
       <small>{loginAs==="manager"?"Abdullah and Bassam can sign in with their own work Google accounts.":
         loginAs==="daniel"?"Choose the company that matches your primary Google email, then select that account in Google.":
         "Choose the work Google account linked to "+repLabel(loginAs,lang)+"."}</small>
       <a className={styles.primary} href={"/api/workspace/google?actor="+loginAs} onClick={()=>{
         try{
           const target=managerDestination()??(returnTab==="review"||returnTab==="outreach"?{owner,tab:returnTab}:undefined);
           if(loginAs==="manager"&&target)sessionStorage.setItem(returnKey,JSON.stringify({rep:target.owner,screen:target.tab==="worklist"?"worklist":"outreach",expires:Date.now()+600_000}));
         }catch{ /* Continue sign-in even if browser storage is disabled. */ }
       }}><ShieldCheck size={17}/>{loginAs==="daniel"?"Continue with Bayt":"Continue with Google"}</a>
       {loginAs==="daniel"&&<>
         {session.googleTalentera&&<a className={styles.secondary} href="/api/workspace/google?actor=daniel&account=talentera">Continue with Talentera</a>}
         {session.googleEvalufy?<a className={styles.secondary} href="/api/workspace/google?actor=daniel&account=evalufy">Continue with Evalufy</a>:
           <small>Evalufy sign-in is unavailable. Use your {session.googleTalentera?"Bayt or Talentera":"Bayt"} account.</small>}
       </>}
       {loginAs==="manager"&&<button type="button" className={styles.light} aria-expanded={recovery} disabled={busy}
         onClick={()=>{setError("");setRecovery(!recovery)}}>Manager recovery</button>}
       {loginAs==="manager"&&recovery&&<label>Admin password<input type="password" name="code" autoComplete="current-password" required disabled={busy}/></label>}
     </>}
     {checked&&!googleLogin&&<>
       <label>{loginAs==="manager"?"Manager code":"Personal code"}<input key={loginAs} name="code" dir="ltr" type="password" placeholder="6-digit code" inputMode={loginAs==="manager"?"text":"numeric"} required autoComplete="current-password" disabled={busy}/></label>
       <small>{loginAs==="manager"?"Use Abdullah’s private code. The admin password is available for recovery.":optionalGoogle?"You can also sign in with your personal code.":"Use the code Abdullah shared with you privately."}</small>
     </>}
     {error&&<p role="alert">{error}</p>}
     {checked&&(!googleLogin||recovery&&loginAs==="manager")&&<button disabled={busy} className={styles.primary}>{busy?"Signing in…":"Sign in"}</button>}
    </form>
  </dialog>
 </div>
}
