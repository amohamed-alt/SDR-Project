"use client";
import Image from "next/image";
import {DailyBrief} from "./DailyBrief";
import {WorkspaceReports} from "./WorkspaceReports";
import {TeamAccess,usesWorkGoogle} from "./TeamAccess";
import {TaskPlanner} from "./TaskPlanner";
import {InventoryComparison} from "./InventoryComparison";
import {KSA,UAE} from "@/lib/country-mix";
import {normalizeCountry} from "@/lib/country-normalization";
import type {TaskKind} from "@/lib/workspace-task-kind";
import {useEffect,useRef,useState} from "react";
import {ArrowUpRight,CalendarDays,ChartNoAxesCombined,CheckCircle2,ChevronDown,Clock3,Headphones,Inbox,LayoutDashboard,ListChecks,LockKeyhole,RefreshCw,Search,Send,ShieldCheck,Sparkles,Target,UsersRound,X} from "lucide-react";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import {repLabel,repBrand,CALL_TARGET} from "@/lib/outreach-copy";
import type {WorkspaceScope,WorkspaceTasksResponse} from "@/lib/workspace-task-types";
import type {DashboardData} from "@/lib/types";
import type {WorkspaceActor} from "@/lib/workspace-auth";
import type {MorningStatus} from "@/lib/morning-schedule";
import {WorkspaceAssign} from "./WorkspaceAssign";
import {WorkspaceContact} from "./WorkspaceContact";
import {WorkspaceScheduler} from "./WorkspaceScheduler";
import {TodayQueue} from "./TodayQueue";
import {NewsPreview} from "./NewsPreview";
import styles from "./OutreachHome.module.css";

type Session={actor:WorkspaceActor|null;ai:boolean;demo:boolean;access?:Record<WorkspaceActor,boolean>;pinsPaused?:boolean;googleReady?:boolean};
type Tab="today"|"tasks"|"outreach"|"goals"|"performance"|"team"|"assign";
const reps=Object.keys(SDR_OWNERS) as SdrKey[];
const categories={all:"All types",followup:"Follow-up",new:"New",unknown:"Unclassified"} as const;
type Meetings={status:string;performance?:{booked:number;held:number;inbound:number;outbound:number};syncedAt:string};
type RequestState<T>={data?:T;error?:boolean};
const request=async(url:string,body?:unknown)=>{
 const res=await fetch(url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
};
function useResource<T>(url:string,revision:number):RequestState<T>{
 const [item,set]=useState<{key:string;state:RequestState<T>}>();
 const key=url+"|"+revision;
 useEffect(()=>{
  let on=true;
  if(url)request(url).then(data=>{if(on)set({key,state:{data}})}).catch(()=>{if(on)set({key,state:{error:true}})});
  return ()=>{on=false};
 },[url,key]);
 return item?.key===key?item.state:{};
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
 if(report?.state==="finished"&&reps.every(rep=>(results?.[rep]?.callable??0)>=CALL_TARGET&&results?.[rep]?.reason==="ready"))return null;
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
 const [revision,refresh]=useState(0),[scope,setScope]=useState<WorkspaceScope>("today"),[after,setAfter]=useState(""),[prev,setPrev]=useState<string[]>([]);
 const [check,setCheck]=useState<"idle"|"waiting"|"ok"|"cached"|"error">("idle");
 const [search,setSearch]=useState(""),[fromManager,filterByManager]=useState(false);
 const [kind,filterKind]=useState<"all"|TaskKind>("all");
 const [worklistCountry,filterCountry]=useState("");
 const [selected,select]=useState(""),[error,setError]=useState(""),[status,setStatus]=useState("");
 const [busy,setBusy]=useState(false);
 const [returnTab,requestTab]=useState<Tab>("today");
 const [showAsk,ask]=useState(false),[clock,setClock]=useState<number>(0);
 const dialog=useRef<HTMLDialogElement>(null),contact=useRef<HTMLDivElement>(null);
 const actor=session.actor,manager=actor==="manager",logged=!!actor;
 const [usageRevision,refreshUsage]=useState(0);
 const [validateCrm,checkCrm]=useState(0);
 const logCheck=useResource<Record<"calls"|"communications",Record<string,boolean>>>(manager&&tab==="assign"&&validateCrm?"/api/workspace/activity":"",validateCrm);
 const aiUsage=useResource<{configured:boolean;model:string;draft:number;dailyLimit:number;news:number;newsLimit:number;research:boolean}>(manager&&tab==="assign"?"/api/workspace/ai-check":"",revision+usageRevision);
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
 const summary=useResource<DashboardData>(tab==="today"||showAsk?"/api/dashboard?profile=summary&"+range:"",revision);
 const meetings=useResource<Meetings>((owner==="marita"||owner==="daniel")&&["today","tasks","outreach"].includes(tab)?"/api/dashboard/meeting-sheet?ownerId="+oid+"&from="+month+"&to="+end:"",revision);
 const tasks=useResource<WorkspaceTasksResponse>(logged&&(tab==="tasks"||showAsk&&tab!=="outreach")?"/api/workspace/tasks?owner="+owner+"&scope="+scope+(after?"&after="+encodeURIComponent(after):""):"",revision);
 const days=summary.data?.dailyActivities,loggedToday=days?.find(x=>x.date===today)?.calls??(days?0:undefined);
 const targetLeft=loggedToday===undefined?undefined:Math.max(0,CALL_TARGET-loggedToday);
 const performance=meetings.data?.status==="unavailable"?undefined:meetings.data?.performance;
 const country=tab==="tasks"?worklistCountry:"";
 const countries=tab==="tasks"?[...new Set([KSA,UAE,country,...(tasks.data?.tasks||[]).map(task=>normalizeCountry(task.country||""))].filter(Boolean))]:[];
 const matches=tasks.data?.tasks.filter(x=>(!country||normalizeCountry(x.country||"")===country)&&(!fromManager||x.assignedByAbdullah)&&[x.firstName,x.lastName,x.subject,x.company,x.phone].join(" ").toLowerCase().includes(search.trim().toLowerCase()))||[];
 const rows=matches.filter(x=>kind==="all"||(x.kind??"unknown")===kind);
 const active=rows.find(x=>x.id===selected)||rows[0];
 const loading="Loading…";
 const reload=()=>refresh(x=>x+1);
 const clear=()=>{select("");setSearch("");setAfter("");setPrev([]);filterByManager(false);filterKind("all");filterCountry("");setStatus("")};
 const planner=manager?<TaskPlanner key={owner} owner={owner} today={today} onChanged={()=>{clear();reload()}}/>:null;
 const switchOwner=(s:SdrKey)=>{clear();setOwner(s);setLoginAs(s)};
 const navigate=(s:Tab)=>{ask(false);setTab(s);setStatus("");window.scrollTo(0,0)};
 const switchScope=(s:WorkspaceScope)=>{clear();setScope(s)};
 const startLogin=(s:WorkspaceActor,back:Tab=tab)=>{requestTab(back);setError("");setRecovery(false);setLoginAs(s);dialog.current?.showModal()};
 useEffect(()=>{
  let open=true;
  const ticker=setInterval(()=>setClock(Date.now()),60_000);
  request("/api/workspace/session").then((s:Session)=>{
    if(open){setClock(Date.now());setSession(s);setChecked(true);if(s.actor&&s.actor!=="manager")setOwner(s.actor);
      const result=new URLSearchParams(window.location.search).get("login");
      if(result==="error"&&!initialLogin){
        if(s.actor)setStatus("The Google sign-in link expired. Your current account is still signed in.");
        else{
          setError("The Google sign-in link expired. Select your name and sign in again.");
          dialog.current?.showModal();
        }
      }else if(initialLogin&&initialLogin!==s.actor){
        if(result==="error"||result==="success")setError("Google sign-in failed. Choose the work account linked to your name.");
        dialog.current?.showModal();
      }else if(result==="error")setStatus("Google sign-in failed. Your current account is still signed in.");
      else if(result==="success"&&s.actor==="manager"&&initialLogin==="manager")setTab("assign");
    }
  }).catch(()=>{if(open){
    setStatus("Could not check your session. Reload the page to try again.");
    setError("Could not check your session. Reload the page to try again.");
  }});
  return ()=>{open=false;clearInterval(ticker)};
 },[initialLogin]);
 async function pauseCodes(paused:boolean){
   const data:Session=await request("/api/workspace/session",{action:"pause-pins",actor:"manager",paused,confirm:true});
   if(data.actor!=="manager"||data.pinsPaused!==paused)throw Error("Session changed");
   setSession(previous=>previous.actor==="manager"?data:previous);
 }
 async function auth(action:"login"|"logout",code=""){
  setBusy(true);setError("");
  try{
   const data=await request("/api/workspace/session",{action,actor:loginAs,code});
   clear();ask(false);setCheck("idle");setSession({...data,ai:data.ai??session.ai,demo:data.demo??session.demo,pinsPaused:data.pinsPaused??session.pinsPaused});
   if(data.actor&&data.actor!=="manager")setOwner(data.actor);
   const dest=data.actor&&returnTab!=="assign"?returnTab:data.actor==="manager"?"assign":"today";
   setTab(dest);dialog.current?.close();reload();
  }catch(e){const msg=e instanceof Error&&e.message==="429"?"Too many attempts. Wait five minutes before trying again.":googleLogin?"Check the admin password and try again.":"Check your code or ask Abdullah for a new one.";if(action==="login")setError(msg);else setStatus("Could not sign out. Check your connection and try again.")}
  finally{setBusy(false)}
 }
 const nav:[Tab,string,typeof Target][]=[
  ["today","My day",LayoutDashboard],["tasks","Worklist",ListChecks],["outreach","Outreach",Send],["goals","Goals",Target],["performance","Performance",ChartNoAxesCombined],["team","Team",UsersRound]
 ];
 if(manager||!actor)nav.push(["assign","Assign",Inbox]);
 const chooseOwner=<label className={styles.selector}><UsersRound size={16}/><select aria-label={"SDR"} value={owner} disabled={logged&&!manager} onChange={e=>switchOwner(e.target.value as SdrKey)}>{reps.map(v=><option key={v} value={v}>{repLabel(v,lang)} · {repBrand(v,lang)}</option>)}</select><ChevronDown size={13}/></label>;
 const goal=(title:string,value:number|undefined,limit:number)=><div className={styles.goal}><div className={styles.row}><strong>{title}</strong><bdi dir="ltr">{fmt(value)} / {fmt(limit)}</bdi></div><progress max={limit} value={Math.min(limit,value??0)}/></div>;
 const work=<div className={styles.work}>
  <section className={styles.card}>
   <div className={styles.row}><h2>HubSpot tasks</h2>{planner}{logged&&!manager&&<WorkspaceAssign owner={owner} manager={false} today={today} onChanged={reload} lang={lang}/>}</div>
   <div className={styles.filters}>
     {(["today","overdue","all"] as const).map((s,i)=><button key={s} aria-pressed={scope===s} onClick={()=>switchScope(s)}>{["Today","Overdue","All open"][i]} {scope===s&&logged&&tasks.data?fmt(tasks.data.total):""}</button>)}
   </div>
   {!actor?<div className={styles.empty}><LockKeyhole size={25}/><strong>{"Sign in for your tasks"}</strong>
    <p>{!checked?"Checking sign-in options…":usesWorkGoogle(owner,session.pinsPaused)?"Use your work Google account.":"Choose your name and enter your private workspace code."}</p><button className={styles.primary} onClick={()=>startLogin(owner,tab)}>{"Sign in as "+repLabel(owner,lang)}</button></div>:
   <>
    <div className={styles.row}><label className={styles.find}><Search size={15}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={"Search this page"}/></label>
    <button className={styles.light} aria-pressed={fromManager} onClick={()=>filterByManager(!fromManager)}>{"From Abdullah"}</button></div>
    {tab==="tasks"&&<div className={styles.countryFilter}>
      <label>Country on this page
        <select value={country} onChange={e=>{filterCountry(e.target.value);select("");setStatus("")}}>
          <option value="">All countries</option>
          {countries.map(name=><option key={name} value={name}>{name===UAE?"UAE":name}</option>)}
        </select>
      </label>
      {tasks.data&&<small aria-live="polite">{rows.length} of {tasks.data.tasks.length} shown</small>}
    </div>}
    <div className={styles.categories} role="group" aria-label="Task types on this page">
     {(Object.keys(categories) as (keyof typeof categories)[]).map(key=><button key={key} aria-pressed={kind===key} onClick={()=>{select("");filterKind(key)}}>
      {categories[key]}{tasks.data&&<b>{key==="all"?matches.length:matches.filter(x=>(x.kind??"unknown")===key).length}</b>}
     </button>)}
    </div>
    {tasks.error?<p className={styles.warning}>{"Could not load tasks. Refresh and check your sign-in."}</p>:!tasks.data?<p>{loading}</p>:
    <div className={styles.list}>{rows.map(x=>{
     const overdue=!!x.due&&Date.parse(x.due)<clock;
     return <button key={x.id} aria-pressed={active?.id===x.id} onClick={()=>{select(x.id);setStatus("");if(window.innerWidth<840)contact.current?.scrollIntoView({behavior:"smooth"})}}>
       <span className={styles.row}><b dir="auto">{x.company||x.firstName||x.subject}</b><small className={overdue?styles.late:""}><Clock3 size={13}/>{overdue?"Overdue":dateOnly(x.due)}</small></span>
       <span dir="auto">{[x.firstName,x.subject.replace(/^\[SDR · Abdullah\]\s*/,"")].filter(Boolean).join(" · ")}</span>
       <small><span className={styles.kind} data-kind={x.kind}>{categories[x.kind??"unknown"]}</span>
        {x.managedNew?"Managed stock":"Fixed schedule"}
        {[x.assignedByAbdullah?"Created by Abdullah":"",x.country,overdue?dateOnly(x.due):""].filter(Boolean).join(" · ")}</small>
     </button>})}
     {!rows.length&&<div className={styles.empty}><CheckCircle2 size={22}/>{"No matching tasks on this page."}
       {country?<button className={styles.secondary} onClick={()=>{filterCountry("");select("")}}>Clear country filter</button>:
         <button className={styles.secondary} onClick={()=>switchScope(scope==="all"?"today":"all")}>{scope==="all"?"Today":"All open"}</button>}</div>}
    </div>}
    {(prev.length>0||tasks.data?.after)&&<div className={styles.row}>
      <button className={styles.light} disabled={!prev.length} onClick={()=>{setAfter(prev.at(-1)||"");setPrev(prev.slice(0,-1));select("")}}>{"Previous"}</button>
      <button className={styles.light} disabled={!tasks.data?.after} onClick={()=>{setPrev([...prev,after]);setAfter(tasks.data?.after||"");select("")}}>{"Next"}</button></div>}
   </>}
  </section>
  <div ref={contact} className={styles.side}>
   {active?<WorkspaceContact key={owner+":"+active.id} task={active} lang={lang} ai={session.ai} canWork={actor===active.owner}
    onComplete={()=>{select("");setStatus("HubSpot confirmed completion. Refreshing tasks.");reload()}}/>:
    <section className={styles.card}><div className={styles.row}><h2>{"Monthly meetings"}</h2><CalendarDays size={22}/></div>
      {performance?<div className={styles.counts}>{[["Booked",performance.booked],["Held",performance.held],["Inbound",performance.inbound],["Outbound",performance.outbound]].map(([key,value])=><div key={key}><b>{value}</b><span>{key}</span></div>)}</div>:
       <p>{meetings.error||meetings.data?.status==="unavailable"||!["marita","daniel"].includes(owner)?"Tracker unavailable.":loading}</p>}
      <div className={styles.row}><small>{"Tracker · meeting date"}</small><a href={"/?acq="+owner+"&view=core&from="+from+"&to="+to}>Inbound vs Outbound <ArrowUpRight size={14}/></a></div>
      <div className={styles.hint}><Headphones size={20}/><span>{"Sign in to Maqsam and keep the dialer open. You can choose any channel directly."}</span></div>
    </section>}
  </div>
 </div>;

 const worklist=(s:WorkspaceScope)=>{switchScope(s);if(!logged)startLogin(owner,"tasks");else navigate("tasks")};
 return <div className={styles.app} data-sdr-workspace="daily" lang="en" dir="ltr" translate="no">
  <header className={styles.bar}><div className={styles.wrap}>
    <button className={styles.brand} onClick={()=>navigate("today")}><Image src="/talentera-logo-light.svg" alt="Talentera" width={123} height={35} unoptimized priority/></button>
    <nav aria-label="Workspace">{nav.map(([k,text,Icon])=><button key={k} aria-current={tab===k?"page":undefined} onClick={()=>k==="assign"&&!manager?startLogin("manager","assign"):navigate(k)}><Icon size={16}/>{text}</button>)}</nav>
    <div className={styles.inline}><button aria-expanded={showAsk} onClick={()=>ask(!showAsk)}><Sparkles size={16}/>Ask Talentera</button></div>
  </div></header>
  <main className={styles.wrap}>
    <div className={styles.toolbar}>
     <div className={styles.inline}>{chooseOwner}<span><CalendarDays size={15}/>{new Date(today+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"})}</span>{session.demo&&<b>Demo</b>}</div>
     <div className={styles.inline}>{manager&&<b>Abdullah · Manager</b>}
      {actor&&<WorkspaceScheduler key={actor} actor={actor}/>}
      <button className={styles.light} aria-label="Open GTM command palette" title="Search GTM (Ctrl / Cmd + K)" onClick={()=>window.dispatchEvent(new Event("sdr:search"))}><Search size={15}/>Search</button>
      <button className={styles.light} onClick={reload}><RefreshCw size={15}/>Refresh</button>
      <button className={styles.secondary} disabled={busy} onClick={()=>logged?auth("logout"):startLogin(owner)}><ShieldCheck size={16}/>{logged?"Sign out":"Sign in"}</button></div>
    </div>
    {manager&&!session.demo&&<MorningNotice clock={clock} revision={revision}/>}
    {status&&<div className={styles.hint} role="status">{status}</div>}
    {summary.error&&<p className={styles.warning}>HubSpot data is unavailable. Refresh to try again.</p>}
    {showAsk&&<section className={styles.card}><div className={styles.row}><h2>Ask Talentera</h2><button aria-label="Close" className={styles.light} onClick={()=>ask(false)}><X size={18}/></button></div>
     <details><summary>How many calls are left?</summary><p>{targetLeft==null?"Waiting for logged calls.":fmt(targetLeft)+" left today based on calls logged in HubSpot."}</p></details>
     <details><summary>Who is next?</summary><p>{active?active.company||active.subject:"Review overdue tasks first."}</p><button className={styles.secondary} onClick={()=>worklist("overdue")}>Review overdue tasks</button></details>
     <details><summary>How do I draft a message?</summary><p>Choose a task and a channel, then edit the draft in English or Arabic. Review it in the app before sending.</p><button className={styles.secondary} onClick={()=>navigate("outreach")}>Open outreach</button></details></section>}
    {tab==="today"&&<DailyBrief key={owner+":"+revision} today={today} owner={owner} summary={summary.data} tracker={performance} trackerUnavailable={!!meetings.error||!!meetings.data&&!performance}
      logged={logged} signIn={()=>startLogin(owner)} worklist={worklist} plan={()=>navigate("goals")} reload={reload}
      start={()=>logged?navigate("outreach"):startLogin(owner,"outreach")}/>}
    {(tab==="goals"||tab==="team"||tab==="performance")&&<WorkspaceReports tab={tab} owner={owner} today={today} from={from} to={to} revision={revision}/>}
    {(tab==="tasks"||tab==="outreach")&&<>
      <div className={styles.row}><h1>{tab==="tasks"?"Worklist":"Outreach"}</h1>
       <p>{tab==="tasks"?"Choose a task to review the contact and next step.":"Call, email, WhatsApp or LinkedIn. You choose when to send."}</p></div>
      {tab==="outreach"&&logged?<TodayQueue key={owner+":"+revision} owner={owner} today={today} ai={session.ai} manager={manager} refresh={reload}/>:work}</>}
    {tab==="assign"&&manager&&<>
      <div className={styles.row}><h1>Assign tasks</h1>{planner}</div>
      <InventoryComparison key={revision} onChanged={reload}/>
      <WorkspaceAssign key={owner} owner={owner} manager={true} today={today} lang="en" onChanged={reload}/>
      <TeamAccess access={session.access} onChange={access=>setSession(s=>({...s,access}))}
        pinsPaused={session.pinsPaused} googleReady={session.googleReady} onPause={pauseCodes}/>
      <section className={styles.card}>
       <div className={styles.row}><h2>HubSpot activity logging</h2>
        <button className={styles.secondary} onClick={()=>checkCrm(n=>n+1)}>Check CRM fields</button></div>
       <small>Checks the fields and activity links for calls, WhatsApp and LinkedIn. No activity is created.</small>
       {validateCrm>0&&<div role="status">{logCheck.error?"CRM check unavailable.":logCheck.data?
         (["calls","communications"] as const).map(k=>{
           const failures=Object.entries(logCheck.data?.[k]||{}).filter(([,ok])=>!ok).map(([name])=>name);
           return <p key={k}>{k==="calls"?"Calls":"WhatsApp & LinkedIn"} · {failures.length?"Review "+failures.join(", "):"Fields and links verified"}</p>;
         }):"Checking HubSpot…"}</div>}
      </section>
      <section className={styles.card}>
        <div className={styles.row}><h2>{"Team usage today"} · OpenAI</h2>
        <button className={styles.secondary} disabled={!aiUsage.data?.configured||check==="waiting"} onClick={verifyAI}>
        {check==="waiting"?loading:"Test connection"}</button></div>
        {aiUsage.data?<><p><bdi>{aiUsage.data.model}</bdi> · {aiUsage.data.configured?"Key configured":"Not configured"}</p>
        {goal("Draft requests",aiUsage.data.draft,aiUsage.data.dailyLimit)}
        {aiUsage.data.research?goal("News searches",aiUsage.data.news,aiUsage.data.newsLimit):<p>{"News lookup is disabled"}</p>}</>:<p>{aiUsage.error?"Could not load usage":loading}</p>}
        <small role="status">{check==="ok"?"Live OpenAI request passed.":check==="cached"?"Verified today using the cached check.":check==="error"?"Check failed. Review key access and credit.":"A brief test uses no customer data. Counts include failed attempts."}</small>
        <NewsPreview lang={lang} onChecked={()=>refreshUsage(n=>n+1)}/>
      </section>

    </>}
    <footer className={styles.toolbar}><small>Talentera · SDR Command Center</small><div className={styles.inline}><a href={"?acq="+owner+"&view=core&from="+from+"&to="+to}>Inbound vs Outbound <ArrowUpRight size={15}/></a><a href="?acq=intelligence&studio=tools">SDR Tools <ArrowUpRight size={15}/></a></div></footer>
  </main>

  <dialog aria-labelledby="sign-in-title" className={styles.dialog} ref={dialog} onClose={()=>{setRecovery(false);dialog.current?.querySelector("form")?.reset()}}>
    <form className={styles.card} onSubmit={ev=>{
      ev.preventDefault();
      if(checked&&!busy&&(!googleLogin||recovery&&loginAs==="manager"))void auth("login",String(new FormData(ev.currentTarget).get("code")||""));
    }}>
     <div className={styles.row}><h2 id="sign-in-title">Sign in</h2><button type="button" className={styles.light} aria-label="Close" onClick={()=>dialog.current?.close()}><X/></button></div>
     <label>Account<select value={loginAs} disabled={busy||!checked} onChange={e=>{setError("");setRecovery(false);setLoginAs(e.target.value as WorkspaceActor)}}>{["manager",...reps].map(s=><option key={s} value={s}>{repLabel(s,lang)} · {s==="manager"?"Manager":repBrand(s,lang)}</option>)}</select></label>
     {!checked&&!error&&<small>Checking sign-in options…</small>}
     {checked&&googleLogin&&<>
       <small>Choose the work Google account linked to {repLabel(loginAs,lang)}.</small>
       <a className={styles.primary} href={"/api/workspace/google?actor="+loginAs}><ShieldCheck size={17}/>Continue with Google</a>
       {loginAs==="manager"&&<button type="button" className={styles.light} aria-expanded={recovery} disabled={busy}
         onClick={()=>{setError("");setRecovery(!recovery)}}>Manager recovery</button>}
       {loginAs==="manager"&&recovery&&<label>Admin password<input type="password" name="code" autoComplete="current-password" required disabled={busy}/></label>}
     </>}
     {checked&&!googleLogin&&<>
       <label>{loginAs==="manager"?"Manager code":"Personal code"}<input key={loginAs} name="code" dir="ltr" type="password" placeholder="6-digit code" inputMode={loginAs==="manager"?"text":"numeric"} required autoComplete="current-password" disabled={busy}/></label>
       <small>{loginAs==="manager"?"Use Abdullah’s private code. The admin password is available for recovery.":"Use the code Abdullah shared with you privately."}</small>
     </>}
     {error&&<p role="alert">{error}</p>}
     {checked&&(!googleLogin||recovery&&loginAs==="manager")&&<button disabled={busy} className={styles.primary}>{busy?"Signing in…":"Sign in"}</button>}
    </form>
  </dialog>
 </div>
}
