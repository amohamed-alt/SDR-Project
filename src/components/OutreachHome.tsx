"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowUpRight,CalendarDays,ChartNoAxesCombined,CheckCircle2,ChevronDown,Clock3,Headphones,Inbox,LayoutDashboard,ListChecks,LockKeyhole,PhoneCall,RefreshCw,Search,Send,ShieldCheck,Sparkles,Target,UsersRound,X} from "lucide-react";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import {repLabel,repBrand,CALL_TARGET,MONTH_TARGET,WORK_DAYS,type OutreachLanguage} from "@/lib/outreach-copy";
import type {WorkspaceScope,WorkspaceTasksResponse} from "@/lib/workspace-task-types";
import type {DailyActivityDatum} from "@/lib/types";
import type {WorkspaceActor} from "@/lib/workspace-auth";
import {WorkspaceAssign} from "./WorkspaceAssign";
import {WorkspaceContact} from "./WorkspaceContact";
import {NewsPreview} from "./NewsPreview";
import styles from "./OutreachHome.module.css";

type Session={actor:WorkspaceActor|null;ai:boolean;demo:boolean};
type Tab="today"|"tasks"|"outreach"|"goals"|"performance"|"team"|"assign";
const reps=Object.keys(SDR_OWNERS) as SdrKey[];
type Report={dailyActivities:DailyActivityDatum[];meta:{generatedAt:string;warnings:string[]}};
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
const totalCalls=(days?:DailyActivityDatum[])=>days?.reduce((a,d)=>a+d.calls,0);
const fmt=(n?:number)=>n===undefined?"—":n.toLocaleString("en-US");
const dateOnly=(value:string)=>value?new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"}).format(new Date(value)):"—";

export function OutreachHome({today,from,to,initialOwner}:{today:string;from:string;to:string;initialOwner:SdrKey}){
 const [lang,setLang]=useState<OutreachLanguage>("ar"),[tab,setTab]=useState<Tab>("today");
 const ar=lang==="ar",t=(a:string,b:string)=>ar?a:b;
 const [session,setSession]=useState<Session>({actor:null,ai:false,demo:false});
 const [owner,setOwner]=useState<SdrKey>(initialOwner),[loginAs,setLoginAs]=useState<WorkspaceActor>(initialOwner);
 const [revision,refresh]=useState(0),[scope,setScope]=useState<WorkspaceScope>("today"),[after,setAfter]=useState(""),[prev,setPrev]=useState<string[]>([]);
 const [check,setCheck]=useState<"idle"|"waiting"|"ok"|"cached"|"error">("idle");
 const [search,setSearch]=useState(""),[fromManager,filterByManager]=useState(false);
 const [selected,select]=useState(""),[error,setError]=useState(""),[status,setStatus]=useState("");
 const [accessCode,setCode]=useState(""),[rotate,askRotate]=useState(false),[busy,setBusy]=useState(false);
 const [showAsk,ask]=useState(false),[clock,setClock]=useState<number>(0);
 const dialog=useRef<HTMLDialogElement>(null),contact=useRef<HTMLDivElement>(null);
 const actor=session.actor,manager=actor==="manager",logged=!!actor;
 const [usageRevision,refreshUsage]=useState(0);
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
 const history="ownerId="+oid+"&from="+from+"&to="+to;
 const summary=useResource<Report>("/api/dashboard?profile=summary&"+range,revision);
 const report=useResource<Report>(history!==range&&tab==="performance"?"/api/dashboard?profile=summary&"+history:"",revision);
 const meetings=useResource<Meetings>(owner==="marita"||owner==="daniel"?"/api/dashboard/meeting-sheet?"+(tab==="performance"?history:range):"",revision);
 const tasks=useResource<WorkspaceTasksResponse>(logged?"/api/workspace/tasks?owner="+owner+"&scope="+scope+(after?"&after="+encodeURIComponent(after):""):"",revision);
 const days=summary.data?.dailyActivities,loggedToday=days?.find(x=>x.date===today)?.calls??(days?0:undefined);
 const monthTotal=totalCalls(days);
 const targetLeft=loggedToday===undefined?undefined:Math.max(0,CALL_TARGET-loggedToday);
 const performance=meetings.data?.performance;
 const rows=tasks.data?.tasks.filter(x=>(!fromManager||x.assignedByAbdullah)&&[x.firstName,x.lastName,x.subject,x.company,x.phone].join(" ").toLowerCase().includes(search.trim().toLowerCase()))||[];
 const active=rows.find(x=>x.id===selected)||rows[0];
 const loading=t("جاري التحميل…","Loading…");
 const reload=()=>refresh(x=>x+1);
 const clear=()=>{select("");setSearch("");setAfter("");setPrev([]);filterByManager(false);setCode("");askRotate(false);setStatus("")};
 const switchOwner=(s:SdrKey)=>{clear();setOwner(s);setLoginAs(s)};
 const navigate=(s:Tab)=>{setTab(s);setStatus("");window.scrollTo(0,0)};
 const switchScope=(s:WorkspaceScope)=>{clear();setScope(s)};
 const startLogin=(s:WorkspaceActor)=>{setError("");setLoginAs(s);dialog.current?.showModal()};
 useEffect(()=>{
  let open=true;
  const ticker=setInterval(()=>setClock(Date.now()),60_000);
  request("/api/workspace/session").then((s:Session)=>{
    if(open){setClock(Date.now());setSession(s);if(s.actor&&s.actor!=="manager")setOwner(s.actor)}
  }).catch(()=>{if(open)setStatus("تعذّر التحقق من الجلسة · Check your connection")});
  return ()=>{open=false;clearInterval(ticker)};
 },[]);
 async function auth(action:"login"|"logout"|"rotate",code=""){
  setBusy(true);setError("");
  try{
   const data=await request("/api/workspace/session",{action,actor:action==="rotate"?owner:loginAs,code,confirm:action==="rotate"});
   if(action==="rotate"){setCode(data.code);askRotate(false);return}
   clear();setSession(data);if(data.actor&&data.actor!=="manager")setOwner(data.actor);
   setTab(data.actor==="manager"?"assign":"today");dialog.current?.close();reload();
  }catch(e){const msg=e instanceof Error&&e.message==="429"?t("جرّب بعد دقيقة.","Try again in a minute."):t("راجع كود الدخول أو اطلب كود جديد من عبدالله.","Check your code or ask Abdullah for a new one.");if(action==="login")setError(msg);else setStatus(msg)}
  finally{setBusy(false)}
 }
 const nav:[Tab,string,typeof Target][]=[
  ["today",t("يومي","My day"),LayoutDashboard],["tasks",t("المهام","Worklist"),ListChecks],["outreach",t("التواصل","Outreach"),Send],["goals",t("الأهداف","Goals"),Target],["performance",t("الأداء","Performance"),ChartNoAxesCombined],["team",t("الفريق","Team"),UsersRound]
 ];
 if(manager||!actor)nav.push(["assign",t("التوزيع","Assign"),Inbox]);
 const chooseOwner=<label className={styles.selector}><UsersRound size={16}/><select aria-label={t("المندوب","SDR")} value={owner} disabled={logged&&!manager} onChange={e=>switchOwner(e.target.value as SdrKey)}>{reps.map(v=><option key={v} value={v}>{repLabel(v,lang)} · {repBrand(v,lang)}</option>)}</select><ChevronDown size={13}/></label>;
 const goal=(title:string,value:number|undefined,limit:number)=><div className={styles.goal}><div className={styles.row}><strong>{title}</strong><bdi dir="ltr">{fmt(value)} / {fmt(limit)}</bdi></div><progress max={limit} value={Math.min(limit,value??0)}/></div>;
 const goals=<><div className={styles.row}><h2>{t("هدف المكالمات","Logged calls")}</h2><Target size={21}/></div>
   {goal(t("النهارده","Today"),loggedToday,CALL_TARGET)}
   {goal(t("الشهر ده","This month"),monthTotal,MONTH_TARGET)}
   <small>{t("٧٥ مكالمة مسجّلة × ٢٢ يوم عمل","75 logged calls × 22 workdays")} · {t("توقيت الرياض","Riyadh")}</small></>;
 const work=<div className={styles.work}>
  <section className={styles.card}>
   <div className={styles.row}><h2>{t("مهام HubSpot","HubSpot tasks")}</h2>{logged&&!manager&&<WorkspaceAssign owner={owner} manager={false} today={today} onChanged={reload} lang={lang}/>}</div>
   <div className={styles.filters}>
     {(["today","overdue","all"] as const).map((s,i)=><button key={s} aria-pressed={scope===s} onClick={()=>switchScope(s)}>{[t("اليوم","Today"),t("المتأخرة","Overdue"),t("كل المفتوح","All open")][i]} {scope===s&&logged&&tasks.data?fmt(tasks.data.total):""}</button>)}
   </div>
   {!actor?<div className={styles.empty}><LockKeyhole size={25}/><strong>{t("مهامك متاحة بعد تسجيل الدخول","Sign in for your tasks")}</strong>
    <p>{t("اختار اسمك وادخل الكود مرة واحدة عشان تفتح قائمة التواصل.","Choose your name and enter your private workspace code.")}</p><button className={styles.primary} onClick={()=>startLogin(owner)}>{t("دخول ","Sign in as ")+repLabel(owner,lang)}</button></div>:
   <>
    <div className={styles.row}><label className={styles.find}><Search size={15}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("ابحث في الصفحة","Search this page")}/></label>
    <button className={styles.light} aria-pressed={fromManager} onClick={()=>filterByManager(!fromManager)}>{t("من عبدالله","From Abdullah")}</button></div>
    {tasks.error?<p className={styles.warning}>{t("تعذّر تحميل المهام. حدّث الصفحة وراجع تسجيل الدخول.","Could not load tasks. Refresh and check your sign-in.")}</p>:!tasks.data?<p>{loading}</p>:
    <div className={styles.list}>{rows.map(x=>{
     const overdue=!!x.due&&Date.parse(x.due)<clock;
     return <button key={x.id} aria-pressed={active?.id===x.id} onClick={()=>{select(x.id);setStatus("");if(window.innerWidth<840)contact.current?.scrollIntoView({behavior:"smooth"})}}>
       <span className={styles.row}><b dir="auto">{x.company||x.firstName||x.subject}</b><small className={overdue?styles.late:""}><Clock3 size={13}/>{overdue?t("متأخرة","Overdue"):dateOnly(x.due)}</small></span>
       <span dir="auto">{[x.firstName,x.subject.replace(/^\[SDR · Abdullah\]\s*/,"")].filter(Boolean).join(" · ")}</span>
       <small>{x.assignedByAbdullah?t("أنشأها عبدالله","Created by Abdullah"):t("متابعة","Follow-up")} · {x.country} {overdue&&dateOnly(x.due)}</small>
     </button>})}
     {!rows.length&&<div className={styles.empty}><CheckCircle2 size={22}/>{t("مفيش مهام مطابقة في الصفحة دي.","No matching tasks on this page.")}<button className={styles.secondary} onClick={()=>switchScope(scope==="all"?"today":"all")}>{scope==="all"?t("ارجع لليوم","Today"):t("اعرض كل المفتوح","All open")}</button></div>}
    </div>}
    {(prev.length>0||tasks.data?.after)&&<div className={styles.row}>
      <button className={styles.light} disabled={!prev.length} onClick={()=>{setAfter(prev.at(-1)||"");setPrev(prev.slice(0,-1));select("")}}>{t("السابق","Previous")}</button>
      <button className={styles.light} disabled={!tasks.data?.after} onClick={()=>{setPrev([...prev,after]);setAfter(tasks.data?.after||"");select("")}}>{t("التالي","Next")}</button></div>}
   </>}
  </section>
  <div ref={contact} className={styles.side}>
   {active?<WorkspaceContact key={active.id} task={active} lang={lang} ai={session.ai} canWork={actor===active.owner}
    onComplete={()=>{select("");setStatus(t("اتسجّلت كمكتملة في HubSpot. بنحدّث القائمة.","HubSpot confirmed completion. Refreshing tasks."));reload()}}/>:
    <section className={styles.card}><div className={styles.row}><h2>{t("اجتماعات الشهر","Monthly meetings")}</h2><CalendarDays size={22}/></div>
      {performance?<div className={styles.counts}>{[[t("محجوزة","Booked"),performance.booked],[t("تمّت","Held"),performance.held],["Inbound",performance.inbound],["Outbound",performance.outbound]].map(([key,value])=><div key={key}><b>{value}</b><span>{key}</span></div>)}</div>:
       <p>{meetings.error||meetings.data?.status==="unavailable"||!["marita","daniel"].includes(owner)?t("بيانات الشيت غير متاحة.","Tracker unavailable."):loading}</p>}
      <div className={styles.row}><small>{t("حسب تاريخ الاجتماع في الشيت","Tracker · meeting date")}</small><a href={"/?acq="+owner+"&view=core&from="+from+"&to="+to}>Inbound vs Outbound <ArrowUpRight size={14}/></a></div>
      <div className={styles.hint}><Headphones size={20}/><span>{t("افتح مقسم وسجّل دخولك قبل أول مكالمة. اختار أي قناة من المهمة مباشرة.","Sign in to Maqsam and keep the dialer open. You can choose any channel directly.")}</span></div>
    </section>}
  </div>
 </div>;
 const metrics=tab==="performance"&&history!==range?report:summary;
 return <div className={styles.app} data-sdr-workspace="daily" lang={lang} dir={ar?"rtl":"ltr"}>
  <header className={styles.bar}><div className={styles.wrap}>
    <button dir="ltr" className={styles.brand} onClick={()=>navigate("today")}>Talentera</button>
    <nav>{nav.map(([k,text,Icon])=><button key={k} aria-current={tab===k?"page":undefined} onClick={()=>k==="assign"&&!manager?startLogin("manager"):navigate(k)}><Icon size={16}/>{text}</button>)}</nav>
    <div className={styles.inline}><button onClick={()=>ask(!showAsk)}><Sparkles size={16}/>{t("اسأل","Ask")}</button><button onClick={()=>setLang(ar?"en":"ar")}>{t("English","عربي")}</button></div>
  </div></header>
  <main className={styles.wrap}>
    <div className={styles.toolbar}>
     <div className={styles.inline}>{chooseOwner}<span><CalendarDays size={15}/><bdi>{today}</bdi></span>{session.demo&&<b>Demo</b>}</div>
     <div className={styles.inline}>{manager&&<b>{t("عبدالله · مدير","Abdullah · Manager")}</b>}
      <button className={styles.light} onClick={reload}><RefreshCw size={15}/>{t("تحديث","Refresh")}</button>
      <button className={styles.secondary} disabled={busy} onClick={()=>logged?auth("logout"):startLogin(owner)}><ShieldCheck size={16}/>{logged?t("خروج","Sign out"):t("دخول الفريق","Sign in")}</button></div>
    </div>
    {status&&<div className={styles.hint} role="status">{status}</div>}
    {summary.error&&<p className={styles.warning}>{t("أرقام المكالمات غير متاحة حاليًا.","Call data is currently unavailable.")}</p>}
    {showAsk&&<section className={styles.card}><div className={styles.row}><h2>{t("اسأل تالنتيرا","Ask Talentera")}</h2><button aria-label="Close" className={styles.light} onClick={()=>ask(false)}><X size={18}/></button></div>
     <details><summary>{t("فاضل كام مكالمة؟","How many calls are left?")}</summary><p>{fmt(targetLeft)} {t("النهارده حسب المكالمات المسجّلة.","left today based on logged calls.")}</p></details>
     <details><summary>{t("أبدأ بمين؟","Who is next?")}</summary><p>{active?active.company||active.subject:t("راجع مهامك المتأخرة الأول.","Review overdue tasks first.")}</p></details>
     <details><summary>{t("أجهّز رسالة إزاي؟","How do I draft a message?")}</summary><p>{t("اختار مهمة ثم القناة. عدّل المسودة قبل فتح التطبيق. صياغة الذكاء الاصطناعي اختيارية لو مفعّلة.","Choose a task, select a channel, edit the draft and open the app. AI drafting is optional when configured.")}</p></details></section>}
    {tab==="today"&&<div className={styles.heroGrid}><section className={styles.hero}>
     <div className={styles.inline}><PhoneCall size={18}/> {t("خطة اليوم","Daily plan")} · {repLabel(owner,lang)}</div>
     <h1>{targetLeft===undefined?t("مكالمات اليوم","Calls today"):targetLeft===0?t("حققت هدف المكالمات","Call goal reached"):t("فاضلك ","")+fmt(targetLeft)+t(" مكالمة النهارده"," calls left today")}</h1>
     <p>{t("بنحسب المكالمات المسجّلة في HubSpot بعد المزامنة مع مقسم.","Only calls logged in HubSpot after sync count toward the goal.")}</p>
     <div className={styles.inline}><button onClick={()=>{if(!logged)return startLogin(owner);navigate("outreach")}}><Send size={17}/>{t("ابدأ التواصل","Start outreach")}</button>
     <button onClick={()=>{switchScope("overdue");navigate("tasks")}}><Clock3 size={16}/>{t("راجع المتأخر","Overdue tasks")}</button></div>
    </section><section className={styles.card}>{goals}</section></div>}
    {tab!=="today"&&<h1>{nav.find(n=>n[0]===tab)?.[1]}</h1>}
    {["tasks","today","outreach"].includes(tab)&&work}
    {tab==="assign"&&manager&&<>
      <WorkspaceAssign owner={owner} manager={true} today={today} lang={lang} onChanged={reload}/>
      <section className={styles.card}>
        <div className={styles.row}><h2>{t("استخدام الفريق اليوم","Team usage today")} · OpenAI</h2>
        <button className={styles.secondary} disabled={!aiUsage.data?.configured||check==="waiting"} onClick={verifyAI}>
        {check==="waiting"?loading:t("اختبار الاتصال","Test connection")}</button></div>
        {aiUsage.data?<><p><bdi>{aiUsage.data.model}</bdi> · {aiUsage.data.configured?t("المفتاح موجود","Key configured"):t("الخدمة غير مفعّلة","Not configured")}</p>
        {goal(t("طلبات صياغة الرسائل","Draft requests"),aiUsage.data.draft,aiUsage.data.dailyLimit)}
        {aiUsage.data.research?goal(t("طلبات بحث الأخبار","News searches"),aiUsage.data.news,aiUsage.data.newsLimit):<p>{t("البحث عن الأخبار غير مفعّل","News lookup is disabled")}</p>}</>:<p>{aiUsage.error?t("تعذّر تحميل الاستهلاك","Could not load usage"):loading}</p>}
        <small role="status">{check==="ok"?t("نجح طلب فعلي من السيرفر إلى OpenAI.","Live OpenAI request passed."):check==="cached"?t("تم التحقق اليوم، استخدمنا نتيجة الفحص المحفوظة.","Verified today using the cached check."):check==="error"?t("فشل التحقق. راجع صلاحية المفتاح والرصيد.","Check failed. Review key access and credit."):t("الاختبار بيستخدم طلب قصير بدون بيانات عملاء. العدّادات بتشمل المحاولات الفاشلة.","A brief test uses no customer data. Counts include failed attempts.")}</small>
        <NewsPreview lang={lang} onChecked={()=>refreshUsage(n=>n+1)}/>
      </section>
      <section className={styles.card}><div className={styles.row}><h2>{t("دخول الفريق","Team access")} · {repLabel(owner,lang)}</h2>
       <button className={styles.secondary} onClick={()=>{askRotate(!rotate);setCode("")}}>{t("إدارة كود الدخول","Manage sign-in code")}</button></div>
       {rotate&&<div className={styles.row}><p>{t("إصدار كود جديد بيلغي الكود والجلسات القديمة للمندوب ده.","A new code revokes this rep’s previous code and sessions.")}</p><button className={styles.primary} disabled={busy} onClick={()=>auth("rotate")}>{t("تأكيد إصدار الكود","Issue code")}</button></div>}
       {accessCode&&<div className={styles.row}><code dir="ltr">{accessCode}</code><small>{t("بيظهر مرة واحدة. شاركه مع المندوب ده فقط.","Shown once. Share privately with this rep.")}</small><button className={styles.secondary} onClick={()=>setCode("")}>{t("إخفاء","Hide")}</button></div>}
      </section></>}
    {tab==="goals"&&<section className={styles.card}>{goals}<p>{t("المتبقي للشهر","Remaining this month")} · {fmt(monthTotal===undefined?undefined:Math.max(0,MONTH_TARGET-monthTotal))} / {fmt(MONTH_TARGET)} · {WORK_DAYS} {t("يوم عمل","workdays")}</p></section>}
    {tab==="performance"&&<section className={styles.card}>
     <div className={styles.row}><h2>{t("أداء المكالمات","Call performance")}</h2><bdi>{from} – {to}</bdi></div>
     {metrics.error?<p>{t("تعذّر تحميل التقرير","Report unavailable")}</p>:metrics.data?.dailyActivities.map(x=><div key={x.date} className={styles.metric}><bdi>{x.date}</bdi><progress value={x.calls} max={Math.max(x.calls,CALL_TARGET)}/><b>{fmt(x.calls)}</b><span>{fmt(x.connected)} {t("ردّ","connected")}</span></div>)}
     <a href={"?acq="+owner+"&view=core&from="+from+"&to="+to}>{t("تحليل الأداء والاجتماعات","Performance and meetings")} <ArrowUpRight size={16}/></a>
    </section>}
    {tab==="team"&&<section className={styles.card}><h2>{t("نشاط الفريق","Team activity")}</h2><p>{t("قارن المكالمات والردود والاجتماعات للفترة المختارة.","Compare calls, connections and meetings for this period.")}</p><a className={styles.primary} href={"?acq=comparison&from="+from+"&to="+to}><UsersRound size={17}/>{t("مقارنة دانيال وماريتا","Compare Daniel and Marita")}</a></section>}
    <footer className={styles.toolbar}><small>Talentera · SDR Command Center</small><div className={styles.inline}><a href={"?acq="+owner+"&view=core&from="+from+"&to="+to}>{t("التقارير التفصيلية","Detailed reports")}</a><a href="?acq=intelligence&studio=tools">SDR Tools <ArrowUpRight size={15}/></a></div></footer>
  </main>
  <dialog className={styles.dialog} ref={dialog} onClose={()=>dialog.current?.querySelector("form")?.reset()}>
    <form className={styles.card} onSubmit={ev=>{ev.preventDefault();void auth("login",String(new FormData(ev.currentTarget).get("code")||""))}}>
     <div className={styles.row}><h2>{t("دخول الفريق","Team sign-in")}</h2><button type="button" className={styles.light} aria-label={t("إغلاق","Close")} onClick={()=>dialog.current?.close()}><X/></button></div>
     <select value={loginAs} aria-label={t("الحساب","Account")} onChange={e=>setLoginAs(e.target.value as WorkspaceActor)}>{[...reps,"manager"].map(s=><option key={s} value={s}>{repLabel(s,lang)}</option>)}</select>
     <label>{loginAs==="manager"?t("كلمة مرور الإدارة الحالية","Existing admin password"):t("كود الدخول من عبدالله","Access code from Abdullah")}<input name="code" dir="ltr" type="password" required autoComplete="current-password"/></label>
     {error&&<p role="alert">{error}</p>}<button disabled={busy} className={styles.primary}>{t("دخول","Sign in")}</button>
    </form>
  </dialog>
 </div>
}
