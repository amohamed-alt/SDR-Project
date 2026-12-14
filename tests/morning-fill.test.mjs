import test from "node:test";
import assert from "node:assert/strict";
import {runMorning} from "../src/lib/morning-fill.ts";

const day="2026-12-15", start=Date.parse(day+"T03:10:00Z");
const sa="Saudi Arabia", ae="United Arab Emirates";
const digits=phone=>phone.replace(/\D/g,"").replace(/^00/,"");
const owners=["marita","daniel"];

function fixture(marita=75,daniel=75) {
  let serial=0, clock=start;
  const lead=(country="Egypt",props={})=>{
    const id=String(++serial);
    const prefix=country===sa?"+9665":country===ae?"+9715":"+2010";
    return {contactId:id,companyId:"2"+id,country,phone:prefix+id.padStart(8,"0"),doNotContact:false,...props};
  };
  const batch=(n,country)=>Array.from({length:n},()=>lead(country));
  const followup=owner=>({...lead(),owner,id:String(++serial),kind:"followup",managedNew:false,
    status:"NOT_STARTED",due:day+"T11:00:00Z"});
  const rows={
    marita:Array.from({length:marita},()=>followup("marita")),
    daniel:Array.from({length:daniel},()=>followup("daniel")),
  };
  const stock={marita:[],daniel:[]}, blocked=new Set();
  const pages=[],calls=[],added=[],delays=[];
  const store={
    async list(owner,scope,after){
      assert.equal(scope,"today");
      const offset=Number(after||0), total=rows[owner].length;
      return {owner,total,tasks:rows[owner].slice(offset,offset+50),after:offset+50<total?String(offset+50):null};
    },
    async candidates(owner,after,countries,target){
      pages.push({owner,after});
      assert.equal(owner,target);
      assert.deepEqual(countries,[]);
      const offset=Number(after||0), total=stock[owner].length;
      const items=stock[owner].slice(offset,offset+50);
      return {items,total:total-offset,scanned:items.length,after:offset+50<total?String(offset+50):null};
    },
    async assign(owner,ids,due,confirm,countries,numbers,cap){
      const previous=calls.at(-1);
      calls.push({owner,ids,confirm});
      assert.equal(due,day);
      assert.equal(cap,75);
      assert.equal(countries,undefined);
      assert.ok(ids.length>0 && ids.length<=8);
      if(confirm)assert.deepEqual(previous,{owner,ids,confirm:false});
      const leads=ids.map(id=>stock[owner].find(c=>c.contactId===id));
      assert.deepEqual(numbers,Object.fromEntries(leads.map(c=>[c.contactId,digits(c.phone)])));
      const items=leads.map(c=>{
        const {contactId}=c;
        if(!confirm)return {contactId,status:"eligible"};
        if(blocked.has(contactId))return {contactId,status:"blocked"};
        const row={...c,owner,id:String(++serial),kind:"new",managedNew:true,status:"NOT_STARTED",due:day+"T20:59:59Z"};
        rows[owner].push(row);
        added.push(row);
        return {contactId,status:"created",taskId:row.id,reused:false};
      });
      return {items};
    },
  };
  const run=()=>runMorning(store,day,{now:()=>clock,sleep:async ms=>{delays.push(ms);clock+=ms;}});
  const counts=owner=>{
    const tasks=added.filter(t=>t.owner===owner);
    return [tasks.length,tasks.filter(t=>t.country===sa).length,tasks.filter(t=>t.country===ae).length];
  };
  return {rows,stock,store,lead,batch,followup,run,blocked,pages,calls,added,delays,counts};
}

test("count distinct callable phones across all pages and fill only each gap, preserving follow-up dates and owners",async()=>{
  const f=fixture(65,62);
  for(const owner of owners){
    const rows=f.rows[owner];
    rows.push({...f.followup(owner),phone:rows[0].phone.replace("+","00 ")},
      {...f.followup(owner),phone:""},{...f.followup(owner),doNotContact:true},{...f.followup(owner),ownershipConflict:true});
    f.stock[owner].push(...f.batch(25,sa),...f.batch(25,ae));
  }
  const before=structuredClone(f.rows);
  assert.deepEqual(await f.run(),{
    marita:{callable:75,added:10,reason:"ready"},
    daniel:{callable:75,added:13,reason:"ready"},
  });
  assert.deepEqual(f.counts("marita"),[10,6,4]);
  assert.deepEqual(f.counts("daniel"),[13,8,5]);
  for(const owner of owners)assert.deepEqual(f.rows[owner].slice(0,before[owner].length),before[owner]);
  const writes=f.calls.length;
  await f.run();
  assert.equal(f.calls.length,writes);
});

test("empty queues each get 45 Saudi and 30 UAE numbers before general stock",async()=>{
  const f=fixture(0,0);
  for(const owner of owners)f.stock[owner].push(...f.batch(50,"Egypt"),...f.batch(50,sa),...f.batch(50,ae));
  const result=await f.run();
  for(const owner of owners){
    assert.deepEqual(result[owner],{callable:75,added:75,reason:"ready"});
    assert.deepEqual(f.counts(owner),[75,45,30]);
    assert.deepEqual(f.pages.filter(p=>p.owner===owner).map(p=>p.after),[undefined,"50","100"]);
  }
});

test("use other countries and unknown markets when preferred inventory runs out, report a real shortage",async()=>{
  const f=fixture(71,68);
  f.stock.marita.push(f.lead("Egypt"),f.lead(""),f.lead(sa),f.lead(ae));
  f.stock.daniel.push(...f.batch(4,"Bahrain"));
  assert.deepEqual(await f.run(),{
    marita:{callable:75,added:4,reason:"ready"},
    daniel:{callable:72,added:4,reason:"inventory"},
  });
  assert.deepEqual(f.counts("marita"),[4,1,1]);
  assert.deepEqual(f.counts("daniel"),[4,0,0]);
});

test("reserve both queues, reject duplicate phones and companies across owners and replace blocked records",async()=>{
  const f=fixture(73,73);
  const held={...f.followup("daniel"),doNotContact:true};
  f.rows.daniel.push(held);
  const blocked=f.lead(sa),shared=f.lead(sa),other=f.lead(ae);
  f.blocked.add(blocked.contactId);
  f.stock.marita.push(f.lead(sa,{phone:held.phone}),f.lead(sa,{companyId:f.rows.daniel[0].companyId}),
    f.lead(ae,{doNotContact:true}),blocked,other,shared);
  f.stock.daniel.push(f.lead(sa,{phone:other.phone.replace("+","00 ")}),f.lead(ae,{companyId:other.companyId}),
    f.lead("Oman"),f.lead("Kuwait"));
  const report=await f.run();
  for(const owner of owners)assert.equal(report[owner].callable,75);
  assert.deepEqual(f.added.filter(c=>c.owner==="marita").map(c=>c.contactId).sort(),[shared.contactId,other.contactId].sort());
  assert.deepEqual(f.added.filter(c=>c.owner==="daniel").map(c=>c.country).sort(),["Kuwait","Oman"]);
  assert.equal(f.calls.filter(c=>c.confirm && c.ids.includes(blocked.contactId)).length,1);
});

test("do not add above the target even if another assignment arrives between preview and confirmation",async()=>{
  const f=fixture(74,83);
  f.stock.marita.push(...f.batch(3,sa));
  const assign=f.store.assign;
  f.store.assign=async(...args)=>{
    if(!args[3])return assign(...args);
    assert.equal(args[6],75);
    f.rows.marita.push(f.followup("marita"));
    throw Object.assign(Error("target reached"),{status:409});
  };
  assert.deepEqual(await f.run(),{
    marita:{callable:75,added:0,reason:"ready"},
    daniel:{callable:83,added:0,reason:"ready"},
  });
  assert.equal(f.added.length,0);
  assert.equal(f.pages.some(p=>p.owner==="daniel"),false);
});

test("a lost confirmation stops writes for both owners without replaying the batch",async()=>{
  const f=fixture(74,74);
  for(const owner of owners)f.stock[owner].push(...f.batch(3,sa));
  const assign=f.store.assign;
  f.store.assign=async(...args)=>{
    const response=await assign(...args);
    if(args[3])throw Error("connection lost after create");
    return response;
  };
  const report=await f.run();
  assert.equal(report.marita.reason,"uncertain");
  assert.equal(report.daniel.reason,"verification");
  assert.equal(report.marita.callable,75);
  assert.equal(f.calls.filter(c=>c.confirm).length,1);
  assert.equal(f.added.length,1);
});

test("a stale row in a preview does not discard eligible neighbors",async()=>{
  const f=fixture(71,75);
  f.stock.marita.push(...f.batch(3,sa),...f.batch(2,ae));
  const stale=f.stock.marita[1].contactId,assign=f.store.assign;
  f.store.assign=async(...args)=>{
    if(args[1].includes(stale))throw Object.assign(Error("stale"),{status:409});
    return assign(...args);
  };
  assert.equal((await f.run()).marita.callable,75);
  assert.ok(!f.added.some(c=>c.contactId===stale));
});

test("a partial queue for either owner blocks all assignments",async()=>{
  const f=fixture(1,74);
  const list=f.store.list;
  f.store.list=async(...args)=>{
    const page=await list(...args);
    if(page.owner==="daniel")page.after=null;
    return page;
  };
  await assert.rejects(f.run(),/Unverified morning coverage/);
  assert.deepEqual(f.calls,[]);
  assert.deepEqual(f.pages,[]);
});

test("wait for the confirmed task ID to appear without sending another write",async()=>{
  const f=fixture(74,75);
  f.stock.marita.push(f.lead(sa));
  const list=f.store.list;
  f.store.list=async(...args)=>{
    const page=await list(...args);
    if(page.owner==="marita" && f.added.length && f.delays.length<2){
      page.tasks=page.tasks.filter(t=>t.kind!=="new");
      page.total--;
    }
    return page;
  };
  assert.deepEqual((await f.run()).marita,{callable:75,added:1,reason:"ready"});
  assert.deepEqual(f.delays,[2000,4000]);
  assert.equal(f.calls.filter(c=>c.confirm).length,1);
});

test("a confirmed ID with a mismatched company fails closed and is never retried",async()=>{
  const f=fixture(74,74);
  for(const owner of owners)f.stock[owner].push(...f.batch(3,sa));
  const list=f.store.list;
  f.store.list=async(...args)=>{
    const page=await list(...args);
    page.tasks=page.tasks.map(t=>t.kind==="new"?{...t,companyId:"999999"}:t);
    return page;
  };
  await assert.rejects(f.run(),/Unverified morning coverage/);
  assert.equal(f.calls.filter(c=>c.confirm).length,1);
});

test("skip malformed inventory pagination and distinguish verification issues from stock shortages",async()=>{
  const f=fixture(74,75);
  f.store.candidates=async()=>({items:[],scanned:50,total:100,after:"50"});
  assert.deepEqual((await f.run()).marita,{callable:74,added:0,reason:"verification"});
  assert.deepEqual(f.calls,[]);
});

test("do not confirm when a slow preview runs past the morning deadline",async()=>{
  const f=fixture(74,75);
  f.stock.marita.push(f.lead(sa));
  const assign=f.store.assign;
  let clock=start;
  f.store.assign=async(...args)=>{
    const result=await assign(...args);
    clock=start+60*60_000;
    return result;
  };
  const result=await runMorning(f.store,day,{now:()=>clock,sleep:async()=>{}});
  assert.deepEqual(result.marita,{callable:74,added:0,reason:"limit"});
  assert.deepEqual(f.calls.map(c=>c.confirm),[false]);
});

test("a failed confirm item can represent an unverified write and must never be replaced",async()=>{
  const f=fixture(74,75);
  f.stock.marita.push(...f.batch(3,sa));
  const assign=f.store.assign;
  let confirmations=0;
  f.store.assign=async(...args)=>{
    if(!args[3])return assign(...args);
    confirmations++;
    return {items:args[1].map(contactId=>({contactId,status:"failed"}))};
  };
  assert.deepEqual((await f.run()).marita,{callable:74,added:0,reason:"uncertain"});
  assert.equal(confirmations,1);
});
