import test from "node:test";
import assert from "node:assert/strict";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { readWorklistStatus, updateWorklistStatus } from "../src/lib/worklist-status.ts";

function fixture() {
  const task = { id:"10", owner:"daniel", status:"NOT_STARTED", contactId:"20", companyId:"30",
    insights:true, doNotContact:false, companyLeadStatus:"", leadStatus:"" };
  const contact = { id:"20", properties:{ sdr_owner:SDR_OWNERS.daniel.ownerId, hs_lead_status:null } };
  const definition = { name:"hs_lead_status", type:"enumeration", options:[
    { value:"NEW", label:"New / Non contacted" }, { value:"Existing Client", label:"Existing client" },
    { value:"DELETED", label:"Hidden", hidden:true },
  ] };
  const writes = [];
  const crm = {
    contactLeadStatusDefinition:async()=>definition,
    batchRead:async(kind,ids,fields)=>{
      assert.equal(kind,"contacts");
      assert.deepEqual(ids,["20"]);
      assert.deepEqual(fields,["sdr_owner","hs_lead_status","hubspot_owner_id","associatedcompanyid"]);
      return [contact];
    },
    setContactLeadStatusOnce:async(id,status)=>{
      writes.push([id,status]);
      contact.properties.hs_lead_status=status;
    },
  };
  const lookup=async()=>task;
  const read=()=>readWorklistStatus("daniel","10",crm,lookup);
  const save=(patch={})=>updateWorklistStatus("daniel","10",
    {contactId:"20",expectedStatus:"",status:"NEW",confirm:true,...patch},crm,lookup);
  return {crm,task,contact,definition,writes,read,save};
}

test("status editor returns active CRM labels, and writes only a confirmed, verified internal value",async()=>{
  const {read,save,writes}=fixture();
  assert.deepEqual(await read(),{status:"",options:[
    {value:"NEW",label:"New / Non contacted"},{value:"Existing Client",label:"Existing client"},
  ]});
  assert.deepEqual(await save({status:"Existing Client"}),{status:"Existing Client",contactId:"20",verified:true});
  await assert.rejects(save(),/changed/);
  assert.deepEqual(writes,[["20","Existing Client"]]);
});

test("stale, suppressed and conflicting tasks or contacts never authorize updates",async()=>{
  for(const change of [{id:"11"},{contactId:"21"},{companyId:""},{owner:"marita"},{status:"COMPLETED"},
    {insights:undefined},{ownershipConflict:true},{leadStatus:"OPEN_DEAL"},{doNotContact:true},
    {companyLeadStatus:"UNQUALIFIED"},{companyLeadStatus:undefined}]){
    const {task,save,writes}=fixture();
    Object.assign(task,change);
    await assert.rejects(save(),{status:409});
    assert.deepEqual(writes,[]);
  }
  for(const change of [{sdr_owner:null},{sdr_owner:SDR_OWNERS.marita.ownerId},
    {hs_lead_status:"OPEN_DEAL"},{hs_lead_status:undefined}]){
    const {contact,writes,save}=fixture();
    Object.assign(contact.properties,change);
    await assert.rejects(save(),{status:409});
    assert.deepEqual(writes,[]);
  }
});

test("reject hidden, renamed or obsolete enum options and missing confirmation",async()=>{
  const {save,writes}=fixture();
  for(const change of [{status:"New / Non contacted"},{status:"DELETED"},{status:"other"},{confirm:false}])
    await assert.rejects(save(change),{status:400});
  assert.deepEqual(writes,[]);
});

test("reject unavailable or non-writable status definitions",async()=>{
  for(const change of [{archived:true},{calculated:true},{modificationMetadata:{readOnlyValue:true}},
    {type:"string"},{name:"other"},{options:[]}]){
    const {save,writes,definition}=fixture();
    Object.assign(definition,change);
    await assert.rejects(save(),{status:502});
    assert.deepEqual(writes,[]);
  }
});

test("a timed out change is verified from HubSpot and never resent",async()=>{
  for(const commit of [false,true]){
    const {crm,save,writes}=fixture();
    const write=crm.setContactLeadStatusOnce;
    crm.setContactLeadStatusOnce=async(id,status)=>{
      if(commit)await write(id,status);else writes.push([id,status]);
      throw Error("timeout");
    };
    if(commit)assert.equal((await save()).verified,true);
    else await assert.rejects(save(),{status:502});
    assert.equal(writes.length,1);
  }
});

test("parallel updates are rejected and changed ownership cannot confirm a committed status",async()=>{
  const {save,writes,contact,crm}=fixture();
  const write=crm.setContactLeadStatusOnce;
  crm.setContactLeadStatusOnce=async(...args)=>{
    await write(...args);
    contact.properties.sdr_owner=SDR_OWNERS.marita.ownerId;
  };
  const [first,second]=await Promise.allSettled([save(),save()]);
  assert.equal(first.reason.status,502);
  assert.equal(second.reason.status,409);
  assert.equal(writes.length,1);
});

test("same-value confirmation performs no redundant PATCH",async()=>{
  const {save,task,contact,writes}=fixture();
  task.leadStatus=contact.properties.hs_lead_status="NEW";
  assert.equal((await save({expectedStatus:"NEW"})).verified,true);
  assert.equal(writes.length,0);
});

test("a verified contact-only task can change status without a company, including an unassigned contact",async()=>{
  for (const sdr of [SDR_OWNERS.daniel.ownerId,null]) {
    const {task,contact,read,save,writes}=fixture();
    Object.assign(task,{companyId:"",contactOnly:true,insights:undefined,companyLeadStatus:undefined});
    contact.properties.sdr_owner=sdr;
    assert.equal((await read()).status,"");
    assert.equal((await save()).verified,true);
    assert.deepEqual(writes,[["20","NEW"]]);
  }
});

test("contact-only status refuses stale account links, restrictions and reassignment",async()=>{
  for (const [fields,props] of [
    [{contactOnly:undefined},{}],[{doNotContact:true},{}],[{ownershipReason:"Conflict"},{}],
    [{},{associatedcompanyid:"19"}],[{},{sdr_owner:SDR_OWNERS.marita.ownerId}],
    [{},{sdr_owner:null,hubspot_owner_id:SDR_OWNERS.marita.ownerId}],
  ]) {
    const {task,contact,save,writes}=fixture();
    Object.assign(task,{companyId:"",contactOnly:true,insights:undefined,companyLeadStatus:undefined},fields);
    Object.assign(contact.properties,props);
    await assert.rejects(save(),{status:409});
    assert.deepEqual(writes,[]);
  }
});

test('standard owner fallback requires a matching primary company and rejects a different rep', async()=>{
 const {contact,save,writes,read}=fixture()
 Object.assign(contact.properties,{sdr_owner:null,hubspot_owner_id:SDR_OWNERS.zein.ownerId,associatedcompanyid:'30'})
 await assert.rejects(read(),/Zein/)
 await assert.rejects(save(),/Zein/)
 contact.properties.hubspot_owner_id=SDR_OWNERS.daniel.ownerId
 contact.properties.associatedcompanyid='31'
 await assert.rejects(save())
 assert.equal(writes.length,0)
 contact.properties.associatedcompanyid='30'
 assert.equal((await save()).verified,true)
})
