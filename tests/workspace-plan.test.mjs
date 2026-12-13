import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {createTaskPlanner} from "../src/lib/workspace-plan.ts";

const owner="marita";
const dates=["2026-12-15","2026-12-16"];
const start=Date.parse("2026-12-13T21:10:00Z"); // Monday in Riyadh
const other=SDR_OWNERS.daniel.ownerId;
const secret=()=>randomBytes(32).toString("hex");
const snapshot=({id,updated,due})=>({id,updated,due});

function task(id,overrides={}){
  return {
    id:String(id),updatedAt:"2026-12-10T11:00:00.000Z",
    properties:{
      hubspot_owner_id:SDR_OWNERS[owner].ownerId,hs_task_status:"NOT_STARTED",
      hs_task_subject:"Follow up",hs_task_priority:"MEDIUM",hs_task_type:"CALL",
      hs_timestamp:"2026-12-09T09:00:00.000Z",...overrides
    }
  };
}

function fixture(count=1){
  let time=start;
  const rows=new Map();
  for(let id=1;id<=count;id++)rows.set(String(id),task(id));
  const session=secret();
  const writes=[],searches=[],reads=[];
  function commit(changes){
    for(const {id,target} of changes){
      const record=rows.get(id);
      record.properties.hs_timestamp=target;
      record.updatedAt=new Date(time).toISOString();
    }
  }
  const crm={
    async readAssociations(){return new Map()},
    // Return unfiltered snapshots to exercise ownership/status and date
    // checks independently of the freshness of the HubSpot search index.
    async searchWorkspacePage(kind,fields,filters,sort,limit,after){
      assert.equal(kind,"tasks");
      assert.equal(limit,200);
      searches.push({filters,sort,after});
      const offset=Number(after||0);
      const results=[...rows.values()].slice(offset,offset+limit);
      const paging=offset+limit<rows.size?{next:{after:String(offset+limit)}}:undefined;
      return {results:structuredClone(results),total:rows.size,paging};
    },
    async batchRead(kind,ids){
      assert.equal(kind,"tasks");
      reads.push([...ids]);
      return structuredClone(ids.map(id=>rows.get(id)).filter(Boolean));
    },
    async getPropertyDefinitions(){return [{name:"hs_timestamp",type:"datetime"}]},
    async updateTaskDueDatesOnce(changes){
      writes.push(structuredClone(changes));
      commit(changes);
    }
  };
  const planner=createTaskPlanner(crm,secret(),()=>time);
  async function select(){
    return (await planner.list(owner,"overdue")).items.map(snapshot);
  }
  async function preview(items){
    return planner.preview(owner,"overdue",items??await select(),dates,session);
  }
  const apply=(token,offset=0)=>planner.apply(owner,token,offset,session);
  return {rows,crm,planner,session,writes,reads,searches,commit,select,preview,apply,
    advance:ms=>{time+=ms}};
}

function countryFixture(){
  const f=fixture(10),read=f.crm.batchRead;
  const countries=new Map([...f.rows.keys()].map(id=>[id,Number(id)<=6?"KSA":"UAE"]));
  f.crm.readAssociations=async(_from,to,ids)=>new Map(to==="contacts"?ids.map(id=>[id,[id]]):[]);
  f.crm.batchRead=async(kind,ids,...rest)=>kind==="contacts"
    ?ids.map(id=>({id,properties:{country:countries.get(id)}})):read(kind,ids,...rest);
  return {...f,countries};
}

test("the same country mix is maintained across equal days and excludes previously scheduled work",async()=>{
  const {planner,preview,writes}=countryFixture();
  const list=await planner.list(owner,"overdue");
  const plan=await preview(list.items);
  for(const date of dates){
    const moves=plan.moves.filter(m=>m.day===date);
    assert.equal(moves.filter(m=>m.country==="Saudi Arabia").length,3);
    assert.equal(moves.filter(m=>m.country==="United Arab Emirates").length,2);
  }
  assert.equal(writes.length,0);
});

test("a country edit after selection blocks preview and an edit after preview skips the affected row",async()=>{
  const {planner,preview,apply,writes,countries}=countryFixture();
  const list=await planner.list(owner,"overdue");
  countries.set("1","UAE");
  await assert.rejects(preview(list.items),{status:409});
  countries.set("1","KSA");
  const plan=await preview(list.items);
  countries.set("1","");
  const result=await apply(plan.token);
  assert.equal(result.results.find(row=>row.id==="1").status,"skipped");
  assert.equal(writes.flat().length,9);
  assert.ok(!writes.flat().some(row=>row.id==="1"));
});

test("list isolates owners, checks open status and uses Riyadh calendar days",async()=>{
  const {rows,planner,searches,writes}=fixture();
  rows.set("2",task(2,{hubspot_owner_id:other}));
  rows.set("3",task(3,{hs_task_status:"COMPLETED"}));
  rows.set("4",task(4,{hs_timestamp:"2026-12-15T07:00:00Z",hs_task_subject:"First call"}));
  rows.set("5",task(5,{hs_task_subject:"Call",hs_task_body:"<p>Next step: Call back</p>"}));
  const page=await planner.list(owner,"overdue");
  assert.equal(page.owner,owner);
  assert.equal(page.today,"2026-12-14");
  assert.deepEqual(page.items.map(i=>i.id).sort(),["1","5"]);
  assert.ok(page.items.every(i=>i.overdue&&i.kind==="followup"));
  assert.ok(searches[0].filters.some(f=>f.propertyName==="hubspot_owner_id"&&f.value===SDR_OWNERS[owner].ownerId));
  const all=await planner.list(owner,"all");
  assert.deepEqual(all.items.map(i=>i.id).sort(),["1","4","5"]);
  const future=all.items.find(i=>i.id==="4");
  assert.equal(future.overdue,false);
  assert.equal(future.kind,"new");
  assert.equal(future.due,"2026-12-15T07:00:00.000Z");
  assert.equal(writes.length,0);
});

test("preview accounts for existing workload without counting closed or other owners' tasks",async()=>{
  const {rows,preview,writes}=fixture();
  const day={hs_timestamp:"2026-12-15T06:00:00Z"};
  rows.set("2",task(2,day));
  rows.set("3",task(3,{...day,hubspot_owner_id:other}));
  rows.set("4",task(4,{...day,hs_task_status:"COMPLETED"}));
  const plan=await preview();
  assert.deepEqual(plan.days.map(d=>[d.day,d.existing]),[[dates[0],1],[dates[1],0]]);
  assert.deepEqual(plan.moves.map(m=>[m.id,m.day]),[["1",dates[1]]]);
  assert.equal(plan.days[1].followup,1);
  assert.equal(writes.length,0);
});

test("duplicate or stale selections cannot produce an actionable preview",async()=>{
  const {rows,select,preview,writes}=fixture();
  const [item]=await select();
  await assert.rejects(preview([item,item]));
  await assert.rejects(preview([{...item,due:"2026-11-01T12:00:00.000Z"}]));
  rows.get("1").updatedAt="2026-12-12T10:00:00.000Z";
  await assert.rejects(preview([item]));
  rows.set("1",task(1,{hubspot_owner_id:other}));
  await assert.rejects(preview([item]));
  assert.equal(writes.length,0);
});

test("only the original owner and session can use a fresh, intact preview",async()=>{
  const {session,planner,apply,preview,advance,writes}=fixture();
  const {token}=await preview();
  const altered=(token[0]==="A"?"B":"A")+token.slice(1);
  await assert.rejects(apply(altered));
  await assert.rejects(planner.apply("daniel",token,0,session));
  await assert.rejects(planner.apply(owner,token,0,secret()));
  advance(20*60*1000);
  await assert.rejects(apply(token));
  assert.equal(writes.length,0);
});

test("apply skips changed, missing, closed and reassigned records while updating safe rows",async()=>{
  const {rows,preview,apply,writes}=fixture(6);
  const {token,moves}=await preview();
  rows.get("1").properties.hs_task_status="COMPLETED";
  rows.get("2").properties.hubspot_owner_id=other;
  rows.get("3").properties.hs_timestamp="2026-12-12T13:00:00Z";
  rows.delete("4");
  rows.get("5").updatedAt="2026-12-13T20:00:00Z";
  const {results}=await apply(token);
  assert.deepEqual(results.filter(r=>r.status==="skipped").map(r=>r.id).sort(),["1","2","3","4","5"]);
  assert.equal(results.find(r=>r.id==="6").status,"updated");
  assert.deepEqual(writes,[[{id:"6",target:moves.find(m=>m.id==="6").target}]]);
});

test("a timeout after a partial commit is reconciled once without retrying the update",async()=>{
  const {crm,commit,preview,apply,reads,writes}=fixture(3);
  const {token,moves}=await preview();
  crm.updateTaskDueDatesOnce=async changes=>{
    writes.push(changes);
    commit(changes.slice(0,1));
    throw Error("Timeout after first update");
  };
  const {results}=await apply(token);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0],moves.map(({id,target})=>({id,target})));
  assert.deepEqual(reads.at(-1),moves.map(m=>m.id));
  assert.deepEqual(results.map(r=>r.status),["updated","failed","failed"]);
});

test("an unverified write stays failed and a replay checks current dates before writing",async()=>{
  const {crm,preview,apply,writes}=fixture();
  const {token}=await preview();
  const read=crm.batchRead;
  crm.batchRead=async(...args)=>{
    if(writes.length)throw Error("Readback unavailable");
    return read(...args);
  };
  assert.equal((await apply(token)).results[0].status,"failed");
  crm.batchRead=read;
  assert.equal((await apply(token)).results[0].status,"unchanged");
  assert.equal(writes.length,1);
});

test("only aligned offsets apply at most 25 rows and concurrent or repeated requests cannot duplicate writes",async()=>{
  const {preview,apply,writes}=fixture(27);
  const {token,moves}=await preview();
  for(const offset of [-25,1,24,26,50])await assert.rejects(apply(token,offset),{status:400});
  assert.equal(writes.length,0);
  const pending=apply(token,0);
  await assert.rejects(apply(token,0),{status:409});
  const first=await pending;
  assert.equal(first.results.length,25);
  assert.ok(first.results.every(row=>row.status==="updated"));
  const last=await apply(token,25);
  assert.equal(last.results.length,2);
  assert.ok(last.results.every(row=>row.status==="updated"));
  assert.ok((await apply(token,0)).results.every(row=>row.status==="unchanged"));
  assert.deepEqual(writes.map(batch=>batch.length),[25,2]);
  assert.deepEqual(writes.flat().map(c=>c.id),moves.map(m=>m.id));
});

test("existing workload includes later pages and excludes selected rows already scheduled for a chosen day",async()=>{
  const {rows,planner,session,writes}=fixture(201);
  rows.get("1").properties.hs_timestamp="2026-12-15T08:00:00Z";
  rows.get("201").properties.hs_timestamp="2026-12-16T07:00:00Z";
  const page=await planner.list(owner,"all");
  assert.equal(page.after,"200");
  const tail=await planner.list(owner,"all",page.after);
  assert.deepEqual(tail.items.map(i=>i.id),["201"]);
  const item=snapshot(page.items.find(i=>i.id==="1"));
  const {days,moves,token}=await planner.preview(owner,"all",[item],dates,session);
  assert.deepEqual(days.map(d=>d.existing),[0,1]);
  assert.equal(moves[0].target,item.due);
  assert.equal((await planner.apply(owner,token,0,session)).results[0].status,"unchanged");
  assert.equal(writes.length,0);
});

test("preview rejects duplicate, past and invalid dates and an unverified deadline field",async()=>{
  const {planner,select,session,crm,writes}=fixture();
  const items=await select();
  for(const choices of [[dates[0],dates[0]],["2026-12-13"],["2027-02-30"],[]]){
    await assert.rejects(planner.preview(owner,"overdue",items,choices,session),{status:400});
  }
  crm.getPropertyDefinitions=async()=>[{name:"hs_timestamp",type:"string"}];
  await assert.rejects(planner.preview(owner,"overdue",items,dates,session),{status:502});
  assert.equal(writes.length,0);
});
