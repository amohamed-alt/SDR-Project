import assert from "node:assert/strict";
import { test } from "node:test";
import {
  channelFor, dateFrom, dateKey, due, fetchCompleted, fetchQueue, fetchReport, isUnqualified, leadLabel, mapQueue, niceTime,
} from "../src/app/worklist/queue.ts";
import { taskKind } from "../src/lib/workspace-task-kind.ts";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { repHeaders } from "../src/lib/rep-view.ts";

const owner="marita";
const ownerId=SDR_OWNERS[owner].ownerId;
const rep={owner,actor:owner,headers:{}};
const manager={actor:"manager",owner,headers:repHeaders(owner,"simulate")};
const task={
  owner,id:"99999999999999990",contactId:"123",companyId:"10",type:"CALL",
  firstName:"A",lastName:"B",company:"Company",title:"",country:"",phone:"1",
  email:"test@example.invalid",linkedin:"linkedin",priority:"HIGH",status:"NOT_STARTED",
  subject:"First call",kind:"new",context:"",due:"2025-12-31T21:02:00.000Z",
};
const signal=()=>new AbortController().signal;

test("unqualified records never enter the queue or its contact picker",()=>{
  const rejected=[
    {...task,id:"1",contactId:"1",leadStatus:" UNQUALIFIED "},
    {...task,id:"2",contactId:"2",companyLeadStatus:"Unqualified",leadStatus:"NEW"},
  ];
  const regular={...task,context:"Review unqualified leads",leadStatus:"IN_PROGRESS"};
  assert.ok(rejected.every(isUnqualified));
  assert.equal(isUnqualified(regular),false);
  const {tasks,people}=mapQueue([...rejected,regular]);
  assert.deepEqual(tasks.map(t=>t.id),[regular.id]);
  assert.deepEqual(people.map(p=>p.id),[regular.contactId]);
  assert.equal(tasks[0].leadLabel,"In progress");
  assert.equal(leadLabel({...task,leadStatus:"NEW"}),"New / Non contacted");
  assert.equal(leadLabel({...task,leadStatus:"ATTEMPTED_TO_CONTACT"}),"Attempted / No reply");
  assert.equal(leadLabel({...task,companyLeadStatus:"NEW"}),"Unknown");
});

test("online, no outreach, absent history and missing task associations are separate",()=>{
  const raw={...task,kind:"unknown",subject:"Call",priority:"LOW",onlineSource:true,lastContacted:""};
  const get=(change={})=>mapQueue([{...raw,...change}]).tasks[0];
  assert.equal(get().reason,"Online lead · No contact");
  assert.equal(get().online,true);
  assert.equal(get({lastContacted:undefined}).reason,"Online lead");
  assert.equal(get({lastContacted:"2026-01-01"}).reason,"Online lead");
  assert.equal(get({mailReceipt:"logged"}).reason,"Online lead");
  assert.equal(get({contactId:""}).reason,"Unlinked task");
  assert.equal(get({contactId:""}).online,false);
  assert.equal(get({onlineSource:false}).reason,"No outreach");
  assert.equal(get({onlineSource:false,form:{kind:"demo"}}).reason,"Demo request");
  assert.equal(get({kind:"followup"}).reason,"Follow-up");
  assert.equal(get({kind:"followup"}).online,true);
});

test("classic campaign labels distinguish first touches, retries and sales signals",()=>{
  for(const [subject,context,reason] of [
    ["[SDR · Abdullah] Call · Sam · Example","","New account"],
    ["[SDR · Abdullah] Call · Sam · Example","Call back tomorrow","Follow-up"],
    ["🔥 Meeting Creator | Call Sam | Example","Motion: new_contact | Prior failed attempts: 0","New account"],
    ["🔥 Meeting Creator | Call Sam | Example","Motion: reactivation | Prior failed attempts: 2","Follow-up"],
    ["🔥 SALES SIGNAL — Sam","","Sales signal"],
    ["متابعة · واتساب · سعيد","","Follow-up"],
    ["Call · Sam · Example","","Type not set"],
  ]){
    const raw={...task,subject,context,kind:taskKind(subject,context)};
    const [mapped]=mapQueue([raw]).tasks;
    assert.equal(mapped.reason,reason,subject);
    assert.equal(mapped.newAccount,reason==="New account");
    assert.equal(mapped.followup,reason==="Follow-up");
    assert.equal(mapped.urgent,true);
  }
});

test("cached day labels roll over exactly at Riyadh midnight",t=>{
  let now=Date.parse("2026-12-31T20:59:59.999Z");
  t.mock.method(Date,"now",()=>now);
  assert.equal(dateFrom(),"2026-12-31");
  assert.equal(dateFrom(1),"2027-01-01");
  now++;
  assert.equal(dateFrom(),"2027-01-01");
  assert.equal(dateFrom(-1),"2026-12-31");
});

test("Worklist keeps associations, date boundaries, raw task IDs and priority",()=>{
  const other={...task,id:"99999999999999991",kind:"followup",status:"IN_PROGRESS",priority:"LOW"};
  const unlinked={...task,contactId:"",id:"16",kind:"unknown",due:""};
  const {tasks,people}=mapQueue([other,task,other,unlinked,{...unlinked,id:"17"},{...task,id:"18",status:"COMPLETED"}]);
  assert.equal(tasks.length,4);
  assert.equal(people.length,3);
  assert.equal(tasks[0].raw,task);
  assert.equal(tasks[0].pid,tasks[1].pid);
  assert.equal(tasks[0].day,"2026-01-01");
  assert.equal(tasks[0].time,"00:02");
  assert.equal(dateKey(new Date(2026,0,1,23,58)),"2026-01-01");
  assert.equal(niceTime("00:02"),"12:02 AM");
  assert.equal(niceTime("12:00"),"12:00 PM");
  assert.equal(niceTime("23:10"),"11:10 PM");
  assert.equal(tasks[0].urgent,true);
  assert.equal(tasks[0].newAccount,true);
  assert.equal(tasks[1].urgent,false);
  assert.equal(tasks[1].started,true);
  assert.equal(tasks[1].followup,true);
  assert.equal(tasks[1].newAccount,false);
  assert.equal(tasks[2].day,"");
  assert.equal(due(tasks[2]),false);
  assert.notEqual(tasks[2].pid,tasks[3].pid);
});

test("Worklist recognises four channels and explicit bilingual labels, never arbitrary body text",()=>{
  for(const kind of ["Call","Email","WhatsApp","LinkedIn"]){
    assert.equal(channelFor({...task,type:"TODO",subject:"Follow-up · "+kind+" · Name"}),kind);
  }
  assert.equal(channelFor({...task,subject:"متابعة · واتساب · سعيد"}),"WhatsApp");
  assert.equal(channelFor({...task,context:"Email or WhatsApp"}),"Call");
  assert.equal(channelFor({...task,type:"LINKED_IN_MESSAGE"}),"LinkedIn");
  const retry={...task,trials:{attempts:1}};
  assert.equal(channelFor(retry),"Email");
  assert.equal(channelFor({...retry,workspaceChannels:{email:{key:"x"}}}),"Call");
  assert.equal(channelFor({...retry,trials:{attempts:1,email:true}}),"WhatsApp");
  assert.equal(channelFor({...retry,trials:{attempts:1,email:true},whatsappDeclined:true}),"Call");
  assert.equal(channelFor({...retry,trials:{attempts:2}}),"LinkedIn");
  const [follow]=mapQueue([retry]).tasks;
  assert.equal(follow.started,true);
  assert.equal(follow.followup,true);
  assert.equal(follow.newAccount,false);
});

test("Worklist follows stable cursors across empty pages and preserves simulation headers",async t=>{
  const pages=[{tasks:[],after:"2"},{tasks:[task],after:task.id},{tasks:[task,{...task,id:"99999999999999991"}],after:null}];
  const cursors=[],progress=[];
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const params=new URL(url,"https://example.invalid").searchParams;
    assert.equal(init.cache,"no-store");
    assert.deepEqual(init.headers,manager.headers);
    assert.equal(params.get("paging"),"stable");
    assert.equal(params.get("scope"),"all");
    assert.equal(params.get("owner"),owner);
    cursors.push(params.get("after"));
    return Response.json({owner,...pages.shift()});
  });
  const result=await fetchQueue(manager,signal(),partial=>progress.push(partial));
  assert.deepEqual(cursors,[null,"2",task.id]);
  assert.deepEqual(progress.map(q=>[q.partial,q.tasks.length]),[[true,0],[true,1]]);
  assert.equal(progress[1].tasks[0],result.tasks[0]);
  assert.equal(result.partial,false);
  assert.equal(result.tasks.length,2);
});

test("Worklist rejects owner mismatches, interrupted loads and stale cursors",async t=>{
  const pages=[
    {owner:"daniel",tasks:[task],after:null},
    {owner,tasks:[{...task,owner:"daniel"}],after:null},
    {owner,tasks:[],after:"100"},{owner,tasks:[],after:"100"},
  ];
  t.mock.method(globalThis,"fetch",async()=>Response.json(pages.shift()));
  await assert.rejects(fetchQueue({...rep,owner:"daniel"},signal()),/valid workspace/);
  await assert.rejects(fetchQueue(rep,AbortSignal.abort()),{name:"AbortError"});
  await assert.rejects(fetchQueue(rep,signal()),/ownership/);
  await assert.rejects(fetchQueue(rep,signal()),/ownership/);
  await assert.rejects(fetchQueue(rep,signal()),/inconsistent/);
  assert.equal(pages.length,0);
});

test("Completed activities are tied to the day, owner and version of the live report",async t=>{
  const meta={ownerId,from:"2026-01-01",to:"2026-01-07",generatedAt:"2026-01-07T12:00:00.000Z",isDemo:false};
  const summary={meta,kpis:{completedTasks:3},dailyActivities:[{date:meta.to,tasksCompleted:1}]};
  const rows=[{type:"Task",isOpen:false,id:task.id}];
  const pages=[summary,{rows,total:1,version:meta.generatedAt},{...summary,meta:{...meta,isDemo:true}},{rows,total:1,version:"expired"}];
  t.mock.method(globalThis,"fetch",async url=>{
    const {pathname,searchParams}=new URL(url,"https://example.invalid");
    assert.equal(searchParams.get("ownerId"),ownerId);
    if(pathname==="/api/dashboard/records"){
      assert.equal(searchParams.get("version"),meta.generatedAt);
      assert.deepEqual(JSON.parse(searchParams.get("selection")),{
        kind:"activities",day:meta.to,scope:"activity-period",
        where:[{field:"type",value:"Task"},{field:"isOpen",value:false}],
      });
    }
    return Response.json(pages.shift());
  });
  const report=await fetchReport(rep,signal(),meta.from,meta.to);
  const result=await fetchCompleted(rep,signal(),report);
  assert.deepEqual(result.rows,rows);
  await assert.rejects(fetchCompleted({...manager,owner:"zein"},signal(),report),/Refresh/);
  await assert.rejects(fetchReport(rep,signal(),meta.from,meta.to),/verify/);
  await assert.rejects(fetchCompleted(rep,signal(),report),/verify/);
});
