"use client";

import {useEffect,useState} from "react";
import {ArrowRight,ArrowUpRight,BriefcaseBusiness,CalendarDays,ChevronDown,Inbox,Layers,PhoneCall,Video} from "lucide-react";
import {monthlyPacing} from "@/lib/meeting-performance";
import {CALL_TARGET,MONTH_TARGET,WORK_DAYS} from "@/lib/outreach-copy";
import {SDR_OWNERS,type SdrKey} from "@/lib/sdr-owners";
import type {DashboardData} from "@/lib/types";
import type {WorkspaceScope} from "@/lib/workspace-task-types";
import s from "./DailyBrief.module.css";

type Props={
 today:string;owner:SdrKey;summary?:DashboardData;tracker?:{inbound:number;outbound:number};trackerUnavailable:boolean;
 logged:boolean;signIn:()=>void;worklist:(scope:WorkspaceScope)=>void;plan:()=>void;start:()=>void;reload:()=>void
};
type RecordRow={id:string;name?:string;subject?:string;relatedContactName?:string;stage?:string;company?:string;country?:string;url?:string;relatedContactUrl?:string};
const fmt=(n?:number)=>n==null?"—":n.toLocaleString("en-US");
const hubspot=(url?:string)=>url&&/^https:\/\/(?:[\w-]+\.)*hubspot\.com\//i.test(url)?url:undefined;
const bar=(actual:number|undefined,target:number)=>Math.min(100,(actual??0)/target*100);
function Records({query,reload}:{query:string;reload:()=>void}){
 const [offset,page]=useState(0);
 const [data,setData]=useState<{rows:RecordRow[];total:number;key:string;error?:boolean}>();
 const url="/api/dashboard/records?"+query+"&limit=25&offset="+offset;
 useEffect(()=>{
   const controller=new AbortController();
   fetch(url,{signal:controller.signal,cache:"no-store"}).then(async response=>{
     if(!response.ok)throw Error();
     const record=await response.json();
     if(!controller.signal.aborted)setData({...record,key:url});
   }).catch(()=>{if(!controller.signal.aborted)setData({key:url,error:true,rows:[],total:0})});
   return ()=>controller.abort();
 },[url]);
 if(data?.key!==url)return <small role="status">Loading records…</small>;
 if(data.error)return <div className={s.row}>Records unavailable. <button onClick={reload}>Refresh brief</button></div>;
 return <div className={s.records}>
   {data.rows.map((r,i)=>{
    const href=hubspot(r.relatedContactUrl)||hubspot(r.url);
    const title=r.relatedContactName||r.name||r.subject||"HubSpot record";
    const info=[r.company,r.stage,r.country,r.relatedContactName&&r.subject].filter(Boolean).join(" · ");
    return <div key={r.id+":"+i} className={s.row}><div><b dir="auto">{title}</b>{info&&<small dir="auto">{info}</small>}</div>
     {href&&<a href={href} target="_blank" rel="noopener noreferrer">HubSpot <ArrowUpRight size={14}/></a>}</div>
   })}
   <div className={s.row}>
    <small>{data.total?fmt(offset+1)+"–"+fmt(offset+data.rows.length)+" of "+fmt(data.total):"No records in this queue"}</small>
    {offset>0&&<button onClick={()=>page(offset-25)}>Previous</button>}
    {offset+25<data.total&&<button onClick={()=>page(offset+25)}>Next</button>}
   </div>
 </div>;
}

export function DailyBrief({today,owner,summary,tracker,trackerUnavailable,logged,signIn,worklist,plan,start,reload}:Props){
 const [open,choose]=useState(0),[show,inspect]=useState(false);
 const signals=summary?.intelligence, kpis=summary?.kpis, leads=summary?.workspaceSummary;
 const review=signals?.meetingsWithoutFollowUp?.count;
 const queues=[
   {Icon:Video,title:"Meeting follow-ups",count:review,desc:"No follow-up logged after a meeting or no-show.",
    advice:"Check attendance and the last message. Send attendees a recap or offer two new times to anyone who missed the meeting.",
    selection:{kind:"activities",signal:"meetingsWithoutFollowUp"}},
   {Icon:Inbox,title:"Online leads awaiting contact",count:leads?.untouchedOnlineLeads,
    desc:leads?fmt(leads.untouchedOnlineLeads)+" of "+fmt(leads.onlineLeads)+" online leads have no recorded contact.":"Online enquiries with no contact logged.",
    advice:"Start with demo requests. Check the latest activity so two reps don’t reply to the same person.",
    selection:{kind:"contacts",scope:"workspace-untouched-online"}},
   {Icon:PhoneCall,title:"Connected without a meeting",count:signals?.contactsWithConnectedCallsWithoutMeeting?.count,desc:"People who answered but have no meeting in this report.",
    advice:"Check the call notes for callback requests. Skip anyone who opted out or has since booked.",
    selection:{kind:"contacts",signal:"contactsWithConnectedCallsWithoutMeeting"}},
   {Icon:BriefcaseBusiness,title:"Stalled open deals",count:signals?.staleDeals?.count,desc:"Open deals with no recent contact activity.",
    advice:"Check the last update with the deal owner. Agree who will follow up and when.",
    selection:{kind:"deals",signal:"staleDeals"}}
 ];
 const month=today.slice(0,7), pacing=monthlyPacing(month,today);
 const name=new Date(today+"T12:00:00Z").toLocaleDateString("en-US",{month:"long",timeZone:"UTC"});
 const days=summary?.dailyActivities;
 const calls=days?.reduce((sum,row)=>sum+row.calls,0);
 const daily=days?.find(row=>row.date===today)?.calls??(days?0:undefined);
 const lanes=owner==="marita"?[{name:"Inbound",value:tracker?.inbound,goal:20},{name:"Outbound",value:tracker?.outbound,goal:20}]:
   owner==="daniel"?[{name:"Outbound",value:tracker?.outbound,goal:50}]:[];
 const meetingGoal=lanes.length>0;
 const target=meetingGoal?lanes.reduce((sum,l)=>sum+l.goal,0):MONTH_TARGET;
 const actual=meetingGoal?(tracker?lanes.reduce((sum,l)=>sum+(l.value??0),0):undefined):calls;
 const gap=actual==null?undefined:Math.round(target*pacing.fraction)-actual;
 const left=actual==null?undefined:(meetingGoal?lanes.reduce((sum,l)=>sum+Math.max(0,l.goal-(l.value??0)),0):Math.max(0,target-actual));
 const remaining=pacing.total-pacing.elapsed;
 const toCall=daily==null?undefined:Math.max(0,CALL_TARGET-daily);
 const queueCount=queues.find(q=>q.count)?.count;
 const insight=toCall==null?"Review each contact’s latest HubSpot activity before reaching out.":
   (toCall?fmt(toCall)+" more logged "+(toCall===1?"call":"calls")+" to reach today’s goal. ":"Today’s call goal is complete. ")+
   (review?"Check attendance for "+fmt(review)+" "+(review===1?"meeting":"meetings")+" before following up.":queueCount?"Start with the first open queue, then work through today’s tasks.":"Review your worklist for any new assignments.");
 return <div className={s.brief}>
  <div className={s.header}>
   <div><div className={s.eyebrow}>Sales · Daily brief</div>
    <h1>{review==null?"Your daily brief":review===0?"Meeting follow-ups are clear":fmt(review)+(review===1?" meeting":" meetings")+" to review today"}</h1>
    <p>Check the last activity before you follow up.</p></div>
   <div className={s.facts} aria-label="Open tasks">
    <button onClick={()=>worklist("today")}><strong>{fmt(kpis?.dueToday)}</strong>Due today</button>
    <button onClick={()=>worklist("overdue")}><strong>{fmt(kpis?.overdueTasks)}</strong>Overdue</button>
    <div><strong>{fmt(kpis?.dueTomorrow)}</strong>Due tomorrow</div>
   </div>
  </div>
  <div className={s.grid}>
    <section className={s.queues}>
      <div className={s.row}><h2>Who’s next?</h2><small>Suggested order</small></div>
      {queues.map(({Icon,title,desc,advice,count,selection},i)=>{
       const expanded=open===i;
       const query=summary?.meta?.generatedAt&&new URLSearchParams({ownerId:SDR_OWNERS[owner].ownerId,from:month+"-01",to:today,version:summary.meta.generatedAt,selection:JSON.stringify(selection)}).toString();
       return <div className={s.item} key={title}>
        <button className={s.choose} aria-expanded={expanded} aria-controls={"queue-"+i} onClick={()=>{choose(expanded?-1:i);inspect(false)}}>
         <span><Icon size={20}/></span><span><b>{title}</b><small>{desc}</small></span><strong>{fmt(count)}</strong><ChevronDown size={17}/>
        </button>
        <div className={s.detail} id={"queue-"+i} hidden={!expanded}>
         <p><b>Next step</b> · {count===0?"No follow-up needed in this queue. Move to the next one.":advice}</p>
         <div className={s.row}><small><Layers size={15}/>{i===1?SDR_OWNERS[owner].shortName+" workspace":"Intelligence Studio"}</small>
          {count===0?<button onClick={()=>worklist("today")}>Open worklist <ArrowRight size={15}/></button>:
           <button className={s.cta} disabled={!query} onClick={()=>logged?inspect(!show):signIn()}>{show?"Hide records":logged?"Review records":"Sign in to review"}<ArrowRight size={15}/></button>}
         </div>
         {expanded&&show&&logged&&query&&<Records query={query} reload={reload}/>}
        </div>
       </div>
      })}
    </section>
    <section className={s.goals}>
      <div className={s.row}><h2>{name} goal</h2>
       {gap!=null&&<span className={s.badge} data-ontrack={gap<=0}>{gap>0?fmt(gap)+" behind pace":gap<0?fmt(-gap)+" ahead of pace":"On pace"}</span>}</div>
      <div className={s.total}><div className={s.ring} style={{background:"conic-gradient(#0b8860 "+bar(actual,target)+"%,#d7ebe6 0)"}}>
       <span>{actual==null?"—":Math.round(100*actual/target)+"%"}</span></div>
       <div><strong>{fmt(actual)} / {fmt(target)}</strong> {meetingGoal?"meetings":"calls"}
       <small>{meetingGoal?(trackerUnavailable?"Meeting tracker unavailable.":"Includes later bookings in "+name+"."):"Logged in HubSpot this month."}</small></div></div>
      {lanes.map(l=><div key={l.name} className={s.lane}>
       <div className={s.row}><b>{l.name}</b><b>{fmt(l.value)} / {l.goal}</b></div>
       <progress aria-label={l.name} value={l.value??0} max={l.goal}/>
       <div className={s.row}><small>{l.value==null?"—":fmt(Math.max(0,l.goal-l.value))+" to go"}</small><small>Expected by today · {Math.round(l.goal*pacing.fraction)}</small></div>
      </div>)}
      <div className={s.lane}>
       <div className={s.row}><b>Logged calls today</b><b>{fmt(daily)} / {CALL_TARGET}</b></div>
       <progress aria-label="Calls today" value={daily??0} max={CALL_TARGET}/>
       <div className={s.row}><small>{WORK_DAYS} workdays</small><small>This month · {fmt(calls)} / {fmt(MONTH_TARGET)}</small></div>
      </div>
      <div className={s.plan}>
       {left!=null&&<p>{!left?"Monthly target reached":fmt(left)+(meetingGoal?" meetings":" calls")+" left · "+(remaining?remaining+" workdays after today":"no workdays after today")}</p>}
       <button onClick={plan}><CalendarDays size={16}/>Plan the remaining days <ArrowRight size={15}/></button>
      </div>
    </section>
  </div>
  <div className={s.insight}><b>So what</b><span>{insight}</span><button onClick={start}>Start outreach <ArrowRight size={16}/></button></div>
  <div className={s.row}><small>HubSpot · Month to date · Riyadh time{summary?.meta?.generatedAt&&" · Updated "+new Date(summary.meta.generatedAt).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Riyadh"})}</small>
    <small>Overdue includes tasks whose deadline passed today.</small></div>
 </div>
}
