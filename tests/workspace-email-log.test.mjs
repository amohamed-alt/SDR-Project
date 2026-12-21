import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readdir,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {logSentEmail} from "../src/lib/workspace-email-log.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";

const sent={owner:"daniel",taskId:"11",contactId:"22",companyId:"33",messageId:"opaque-gmail-id",
  from:"rep@example.test",to:"lead@example.test",subject:"Hiring engineers",body:"Hello\nTest",sentAt:new Date().toISOString()};
const owner=SDR_OWNERS.daniel.ownerId;
const props={hubspot_owner_id:owner,hs_email_direction:"EMAIL",hs_email_status:"SENT",
  hs_timestamp:sent.sentAt,hs_email_subject:sent.subject,hs_email_text:sent.body,
  hs_email_from_email:sent.from,hs_email_to_email:sent.to};
const associations={contacts:{results:[{id:"22"}]},companies:{results:[{id:"33"}]}};

async function setup(t){
  const directory=await mkdtemp(join(tmpdir(),"email-log-"));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const created=[];
  const state={history:[],activity:null,taskOwner:owner,contactId:"22",timeout:false};
  const crm={
    async activityIds(from,id,to){
      if(to==="companies")return from==="contacts"?state.affiliations||["33"]:["33"];
      if(to==="contacts")return [state.contactId];
      return state.history.map(x=>x.id);
    },
    async batchRead(type){
      if(type==="tasks")return [{id:"11",archived:state.archived,properties:{hubspot_owner_id:state.taskOwner,hs_task_status:"COMPLETED"}}];
      if(type==="contacts")return [{id:"22",properties:{email:state.to??sent.to}}];
      if(type==="companies")return [{id:"33",properties:{}}];
      return state.history;
    },
    async getPropertyDefinitions(type,fields){return fields.map(name=>({name,type:"string"}));},
    async activityLink(type,to){return to==="companies"?9:7;},
    async createActivityOnce(type,properties,links){
      created.push({type,properties,links});
      state.activity={id:"123",properties,associations};
      if(state.timeout)throw Error("uncertain");
      return state.activity;
    },
    async readActivity(){return state.activity;},
  };
  return {created,state,crm,directory,log:(changes={})=>logSentEmail({...sent,...changes},crm,directory)};
}
async function soloSetup(t){
  const x=await setup(t);
  const {activityIds,batchRead,activityLink,createActivityOnce}=x.crm;
  const state=x.state;
  state.companies=[];state.affiliations=[];
  x.crm.activityIds=(from,id,to)=>to==="companies"&&from==="tasks"?state.companies:activityIds(from,id,to);
  x.crm.batchRead=async(type,ids,fields)=>{
    if(type==="contacts")return [{id:"22",properties:{email:sent.to,sdr_owner:state.contactOwner,
      associatedcompanyid:state.primary}}];
    if(type==="companies")assert.deepEqual(ids,["33"]);
    return batchRead(type,ids,fields);
  };
  x.crm.activityLink=(type,to)=>{
    assert.equal(to,"contacts");
    return activityLink(type,to);
  };
  x.crm.createActivityOnce=async(...args)=>{
    const row=await createActivityOnce(...args);
    row.associations={contacts:associations.contacts};
    return row;
  };
  return {...x,log:()=>x.log({companyId:""})};
}

test("a Gmail activity on a verified person alone is written once and read back without an invented company",async t=>{
  const x=await soloSetup(t);
  assert.equal(await x.log(),true);
  assert.equal(await x.log(),true);
  assert.deepEqual(x.created[0].links,[{id:sent.contactId,typeId:7}]);
  x.state.history=[x.state.activity];
  const {inspectSentEmail}=await import("../src/lib/workspace-email-log.ts");
  const inspect=()=>inspectSentEmail({...sent,companyId:""},x.crm,x.directory);
  assert.equal(await inspect(),"verified");
  x.state.activity.associations.companies={results:[],paging:{next:{after:"2"}}};
  assert.equal(await x.log(),false);
  x.state.activity.associations.companies=associations.companies;
  assert.equal(await inspect(),"review");
  x.state.primary="33";x.state.companies=["33"];x.state.affiliations=["33"];
  assert.equal(await inspect(),"verified");
  assert.equal(x.created.length,1);
});

test("a delayed contact-only log checks a new link, owner and ambiguous history before writing",async t=>{
  const x=await soloSetup(t);
  for(const change of [{contactOwner:"999"},{taskOwner:"999"},{affiliations:["33","44"]},
    {primary:"44",affiliations:["33"]},{companies:["33"]},{companies:["33"],affiliations:["44"]},
    {history:[{id:"456",properties:props},{id:"457",properties:props}]}]){
    const previous={...x.state};
    Object.assign(x.state,change);
    assert.equal(await x.log(),false,JSON.stringify(change));
    for(const k of Object.keys(change))x.state[k]=previous[k];
  }
  assert.equal(x.created.length,0);
  x.state.primary="33";x.state.companies=["33"];x.state.affiliations=["33"];
  assert.equal(await x.log(),true);
  assert.deepEqual(x.created[0].links,[{id:sent.contactId,typeId:7}]);
});

test("Only the verified sent email and the two CRM associations are logged once",async t=>{
  const x=await setup(t);
  assert.equal(await x.log(),true);
  assert.equal(await x.log(),true);
  assert.equal(await x.log({body:"Changed after sending"}),false);
  assert.equal(x.created.length,1);
  const [{type,properties:p,links}]=x.created;
  assert.equal(type,"emails");
  assert.deepEqual(links,[{id:"22",typeId:7},{id:"33",typeId:9}]);
  assert.deepEqual(JSON.parse(p.hs_email_headers),{from:{email:sent.from},to:[{email:sent.to}],cc:[],bcc:[]});
  assert.equal(p.hubspot_owner_id,owner);
  assert.equal(p.hs_email_status,"SENT");
  assert.equal(p.hs_email_direction,"EMAIL");
  assert.equal(p.hs_email_text,sent.body);
  assert.equal(p.hs_email_message_id,undefined);
  assert.ok(!JSON.stringify(x.created).includes(sent.messageId));
  const files=await readdir(x.directory);
  assert.equal(files.length,1);
  assert.doesNotMatch(await readFile(join(x.directory,files[0]),"utf8"),/opaque-gmail|Hello|example\.test|Hiring/);
});
test("Reconcile native inbox sync only after confirming identity, status, timestamp and both links",async t=>{
  const x=await setup(t);
  const row={id:"456",properties:{...props,hs_email_text:"Hello\r\nTest"},associations};
  x.state.history=[row];x.state.activity=row;
  assert.equal(await x.log(),true);
  for(const patch of [{archived:true},{associations:{}},{id:"987"},
    ...[{hs_email_status:"FAILED"},{hs_email_direction:"INCOMING_EMAIL"},{hubspot_owner_id:"111"},
        {hs_email_to_email:"wrong@example.test"},{hs_timestamp:"bad"}].map(p=>({properties:{...props,...p}}))]){
    x.state.activity={...row,...patch};
    assert.equal(await x.log(),false);
  }
  assert.equal(x.created.length,0);
});
test("Missing associations, reassigned tasks, unsupported fields and ambiguous history block a POST",async t=>{
  const x=await setup(t);
  for(const patch of [{messageId:""},{companyId:"99"},{contactId:"99"},{sentAt:"bad"},{to:""}])assert.equal(await x.log(patch),false);
  x.state.taskOwner="42";
  assert.equal(await x.log(),false);
  x.state.taskOwner=owner;
  for(const patch of [{archived:true},{properties:{...props,hs_email_text:"different text"}}]){
    x.state.history=[{id:"456",properties:props,...patch}];
    assert.equal(await x.log(),false);
  }
  x.state.history=[];
  const defs=x.crm.getPropertyDefinitions;
  x.crm.getPropertyDefinitions=async(...args)=>(await defs(...args)).map(d=>d.name==="hs_email_status"?
    {...d,type:"enumeration",options:[{value:"SENT",hidden:true}]}:d);
  assert.equal(await x.log(),false);
  assert.equal(x.created.length,0);
});
test("A timeout after the CRM write can never cause a blind retry",async t=>{
  const x=await setup(t);
  x.state.timeout=true;
  assert.equal(await x.log(),false);
  assert.equal(await x.log(),false);
  assert.equal(x.created.length,1);
  // After indexing catches up, the original message matches. Read it back,
  // confirm both associations and recover without posting another activity.
  x.state.history=[x.state.activity];
  assert.equal(await x.log(),true);
  assert.equal(await x.log(),true);
  assert.equal(x.created.length,1);
});

test("two receipts may never adopt the same HubSpot activity, including after a process restart",async t=>{
  const x=await setup(t);
  const native={id:"456",properties:props,associations};
  x.state.history=[native];x.state.activity=native;
  assert.equal(await x.log(),true);
  assert.equal(await x.log({messageId:"new-gmail-id"}),false);
  assert.equal(await x.log({taskId:"77",messageId:"third-gmail-id"}),false);
  assert.equal(await x.log(),true);
  assert.equal(x.created.length,0);
});
test("similar content around the send time or additional associations never establish identity",async t=>{
  for(const patch of [
    {properties:{...props,hs_timestamp:new Date(Date.parse(sent.sentAt)+90_000).toISOString()}},
    {associations:{...associations,companies:{results:[{id:"33"},{id:"34"}]}}},
    {associations:{...associations,contacts:{results:[{id:"22"},{id:"99"}]}}},
    {associations:{...associations,companies:{...associations.companies,paging:{next:{after:"2"}}}}},
    {properties:{...props,hs_email_headers:JSON.stringify({from:{email:sent.from},to:[{email:sent.to},{email:"another@example.test"}]})}}
  ]){
    const x=await setup(t);
    const native={id:"456",properties:props,associations,...patch};
    x.state.history=[native];x.state.activity=native;
    assert.equal(await x.log(),false);
    assert.equal(x.created.length,0);
  }
});

test("the sync monitor verifies an inherited primary even when the task has no direct company",async t=>{
  const x=await setup(t);
  const {inspectSentEmail}=await import("../src/lib/workspace-email-log.ts");
  const native={id:"456",properties:props,associations};
  x.state.history=[native];x.state.activity=native;
  const {activityIds,batchRead}=x.crm;
  x.crm.activityIds=(from,id,to)=>from==="tasks"&&to==="companies"?[]:activityIds(from,id,to);
  x.crm.batchRead=async(type,...args)=>type==="contacts"?[{id:"22",properties:{email:sent.to,
    associatedcompanyid:x.state.primary, sdr_owner:owner}}]:batchRead(type,...args);
  x.state.primary="33";
  assert.equal(await inspectSentEmail(sent,x.crm,x.directory),"verified");
  x.state.primary="45";
  assert.equal(await inspectSentEmail(sent,x.crm,x.directory),"changed");
  assert.equal(x.created.length,0);
});

test("a manager can confirm one exact original after closure using only CRM reads",async t=>{
  const x=await setup(t);
  const {inspectSentEmail}=await import("../src/lib/workspace-email-log.ts");
  const native={id:"456",properties:props,associations};
  const inspect=()=>inspectSentEmail(sent,x.crm,x.directory);
  x.state.history=[native];x.state.activity=native;
  assert.equal(await inspect(),"verified");
  assert.equal(await inspect(),"verified");
  assert.equal(await inspectSentEmail({...sent,messageId:"new-id"},x.crm,x.directory),"review");
  assert.equal(x.created.length,0);
  for(const field of ["sender","email","owner","contact","company","extra","history","stale","archived"]){
    x.state.contactId=field==="contact"?"123":"22";
    x.state.taskOwner=field==="owner"?"1":owner;
    x.state.to=field==="email"?"new@employer.test":sent.to;
    x.state.affiliations=field==="company"?["34"]:field==="extra"?["33","34"]:["33"];
    x.state.history=field==="history"?[native,{...native,id:"444"}]:[native];
    x.state.archived=field==="archived";
    x.state.activity=field==="stale"?{...native,associations:{}}:native;
    const patch=field==="sender"?{from:"another@example.test"}:{};
    assert.equal(await inspectSentEmail({...sent,...patch},x.crm,x.directory),
      ["sender","history","stale"].includes(field)?"review":"changed",field);
    assert.equal(x.created.length,0);
  }
});

test("the manager check never triggers a write or reserves a new send, even before the first attempt",async t=>{
  const {inspectSentEmail}=await import("../src/lib/workspace-email-log.ts");
  const x=await setup(t);
  let writes=0;
  const readOnly={activityIds:x.crm.activityIds,batchRead:x.crm.batchRead,readActivity:x.crm.readActivity,
    async createActivityOnce(){writes++;throw Error("forbidden");},
    async getPropertyDefinitions(){writes++;throw Error("no creation preflight either");}};
  assert.equal(await inspectSentEmail(sent,readOnly,x.directory),"missing");
  assert.equal(writes,0);
  assert.equal((await readdir(x.directory)).filter(n=>n.endsWith(".json")).length,0);
  x.state.timeout=true;
  assert.equal(await x.log(),false);
  assert.equal(await inspectSentEmail(sent,readOnly,x.directory),"pending");
  assert.equal(x.created.length,1);
  x.state.history=[x.state.activity];
  assert.equal(await inspectSentEmail(sent,readOnly,x.directory),"verified");
  assert.equal(x.created.length,1);
  assert.equal(writes,0);
  x.state.history=[];
  assert.notEqual(await inspectSentEmail(sent,readOnly,x.directory),"verified");
});
