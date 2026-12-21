import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SDR_OWNERS } from "../src/lib/sdr-owners.ts";
import { saveWorklistNote } from "../src/lib/worklist-note.ts";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "sdr-notes-"));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const task = { id:"10", status:"NOT_STARTED", owner:"daniel", contactId:"20", companyId:"30", insights:true };
  const note = { taskId:"10", contactId:"20", companyId:"30", body:"Call after 2\nA & B <b>sample</b>", confirm:true };
  const person = { id:"20", properties:{sdr_owner:SDR_OWNERS.daniel.ownerId, associatedcompanyid:"30"} };
  const company = { id:"30", properties:{sdr_owner:SDR_OWNERS.daniel.ownerId} };
  const writes = [];
  const crm = {
    batchRead:async kind => [kind === "contacts" ? person : company],
    activityIds:async () => ["30"],
    activityLink:async (kind,target) => {
      assert.equal(kind,"notes");
      return target==="contacts"?202:190;
    },
    getPropertyDefinitions:async (kind,fields) => fields.map(name=>({name})),
    createActivityOnce:async (kind,properties,links) => {
      writes.push({kind,properties,links});
      return {id:String(writes.length)};
    },
    readActivity:async (kind,id) => {
      assert.equal(kind,"notes");
      return {id, properties:writes[Number(id)-1].properties, associations:{
        contacts:{results:[{id:"20"}]}, companies:{results:[{id:"30"}]},
      }};
    },
  };
  const save = (input={},lookup=async()=>task) => saveWorklistNote("daniel",{...note,...input},crm,lookup,dir);
  return {task,note,person,company,crm,dir,writes,save};
}

test("verified notes escape markup, link contact and company, and journal no raw text",async t=>{
  const {save,writes,dir}=await fixture(t);
  assert.deepEqual(await save(),{verified:true,noteId:"1",reused:false});
  assert.deepEqual(await save(),{verified:true,noteId:"1",reused:true});
  assert.equal(writes.length,1);
  const [{kind,properties,links}]=writes;
  assert.equal(kind,"notes");
  assert.equal(properties.hs_note_body,"Call after 2<br>A &amp; B &lt;b&gt;sample&lt;/b&gt;");
  assert.equal(properties.hubspot_owner_id,SDR_OWNERS.daniel.ownerId);
  assert.ok(Date.parse(properties.hs_timestamp));
  assert.deepEqual(links,[{id:"20",typeId:202},{id:"30",typeId:190}]);
  for(const file of await readdir(dir)) assert.doesNotMatch(await readFile(join(dir,file),"utf8"), /Call after/);
  assert.deepEqual(await save({body:"Another note"}),{verified:true,noteId:"2",reused:false});
});

test("reject stale, ambiguous, unassigned and conflicting records before any note write",async t=>{
  for(const setup of [
    f=>f.task.owner="marita", f=>f.task.companyId="39", f=>f.task.insights=false,
    f=>f.task.ownershipConflict=true, f=>f.task.status="COMPLETED", f=>f.person.properties.sdr_owner=null,
    f=>f.company.properties.sdr_owner=SDR_OWNERS.marita.ownerId, f=>f.company.archived=true,
    f=>f.person.properties.associatedcompanyid="48", f=>f.crm.activityIds=async()=>[],
    f=>f.crm.getPropertyDefinitions=async()=>[], f=>f.crm.activityLink=async()=>201,
  ]) {
    const f=await fixture(t);
    setup(f);
    await assert.rejects(f.save());
    assert.equal(f.writes.length,0);
  }
  const f=await fixture(t);
  let count=0;
  await assert.rejects(f.save({},async()=>count++?null:f.task));
  await assert.rejects(f.save({body:"  "}),{status:400});
  await assert.rejects(f.save({confirm:false}),{status:400});
  assert.deepEqual(f.writes,[]);
});

test("a missing company link returns an error, then a replay verifies the same HubSpot record",async t=>{
  const {crm,save,writes}=await fixture(t);
  const read=crm.readActivity;
  crm.readActivity=async (...args)=>{
    const result=await read(...args);
    delete result.associations.companies;
    return result;
  };
  await assert.rejects(save(),{status:502});
  crm.readActivity=read;
  assert.equal((await save()).reused,true);
  assert.equal(writes.length,1);
});

test("timed-out creates and concurrent clicks cannot POST twice",async t=>{
  const {crm,save,writes}=await fixture(t);
  crm.createActivityOnce=async()=>{writes.push("timeout");throw Error("network");};
  const results=await Promise.allSettled([save(),save()]);
  assert.ok(results.every(r=>r.status==="rejected"));
  await assert.rejects(save(),{status:502});
  assert.deepEqual(writes,["timeout"]);
});

async function contactOnly(t) {
  const f = await fixture(t);
  Object.assign(f.task,{contactOnly:true,companyId:"",insights:undefined});
  f.note.companyId="";
  f.person.properties.associatedcompanyid=null;
  f.person.properties.sdr_owner=null;
  f.crm.batchRead=async kind=>{assert.equal(kind,"contacts");return [f.person]};
  f.crm.activityIds=async()=>[];
  f.crm.activityLink=async(_,target)=>{assert.equal(target,"contacts");return 202};
  const read=f.crm.readActivity;
  f.crm.readActivity=async(...args)=>{
    const result=await read(...args);
    delete result.associations.companies;
    return result;
  };
  return f;
}

test("contact-only notes require the verified contact association, never a placeholder company",async t=>{
  const {save,writes,crm}=await contactOnly(t);
  const read=crm.readActivity;
  crm.readActivity=async(...args)=>({...await read(...args),associations:{}});
  await assert.rejects(save(),{status:502});
  crm.readActivity=read;
  assert.equal((await save()).reused,true);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].links,[{id:"20",typeId:202}]);
});

test("contact-only notes never accept an unverified, reassigned or newly linked contact",async t=>{
  for (const change of [
    f=>delete f.task.contactOnly, f=>f.task.ownershipReason="Conflict",
    f=>f.person.properties.hubspot_owner_id=SDR_OWNERS.marita.ownerId,
    f=>f.person.properties.associatedcompanyid="30",
    f=>f.person.properties.sdr_owner=SDR_OWNERS.marita.ownerId,
  ]) {
    const f=await contactOnly(t);
    change(f);
    await assert.rejects(f.save(),{status:409});
    assert.deepEqual(f.writes,[]);
  }
});
