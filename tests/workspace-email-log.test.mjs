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
      if(to==="companies")return ["33"];
      if(to==="contacts")return [state.contactId];
      return state.history.map(x=>x.id);
    },
    async batchRead(type){
      if(type==="tasks")return [{id:"11",properties:{hubspot_owner_id:state.taskOwner}}];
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
