import assert from "node:assert/strict";
import test from "node:test";
import {readInventory,compareInventory} from "../src/lib/workspace-comparison.ts";

const sa="Saudi Arabia",ae="United Arab Emirates",day="2026-12-14";
const task=(id,country=sa,companyId=id,due="2026-12-10T10:00:00Z")=>({id:String(id),companyId:String(companyId),kind:"new",due,country});
const owner=(owner,today,items)=>({owner,today,items,day,protectedCount:500});

test("the manager scan counts protected work and all eligible pages before fetching daily workload",async()=>{
  const log=[];
  const inventory=await readInventory("marita",async url=>{
    log.push(url);
    if(url.includes("scope=today"))return {owner:"marita",total:70};
    const more=url.includes("after=200");
    return {owner:"marita",today:day,total:206,items:more?[task(1),task(2)]:[],protectedCount:more?4:200,after:more?null:"200"};
  },()=>{});
  assert.equal(inventory.protectedCount,204);
  assert.equal(inventory.items.length,2);
  assert.equal(inventory.today,70);
  assert.match(log[1],/after=200/);
  assert.match(log[2],/scope=today/);
});

test("a changing snapshot, wrong owner or repeated cursor is never reported as a market shortage",async()=>{
  for(const bad of [{owner:"daniel"},{after:"200"},{total:999},{items:[task(1)]},{today:"2026-12-15"}]){
    let count=0;
    await assert.rejects(readInventory("marita",async()=>({owner:"marita",today:day,total:201,items:[task(++count)],protectedCount:count===1?199:0,
      after:count===1?"200":null,...(count===1?{}:bad)}),()=>{}));
  }
});

test("reserves donor quota in each market, deduplicates companies and skips today's or recipient-owned candidates",()=>{
  const donor=owner("marita",73,[task(1),task(2),task(3),task(4),task(5),task(6,ae),task(7,ae),task(8,ae,7),task(9,sa,2,"2026-12-13T21:00:00Z")]);
  const rep=owner("daniel",70,[task(10,ae,3)]);
  const [m,d]=compareInventory(donor,rep,60);
  assert.equal(m.companies,7);
  assert.deepEqual(m.lines.map(r=>r.need),[1,1]);
  assert.deepEqual(d.lines.map(r=>r.short),[3,1]);
  assert.deepEqual(d.lines[0].seeds,["4","5"]);
  assert.deepEqual(d.lines[1].seeds,["7"]);
});

test("candidate previews are bounded to ten per market and full queues receive no transfer suggestions",()=>{
  const donor=owner("marita",90,Array.from({length:25},(_,i)=>task(i+1)));
  const [m,d]=compareInventory(donor,owner("daniel",0,[]),100);
  assert.equal(m.gap,0);
  assert.equal(d.lines[0].seeds.length,10);
  assert.equal(d.lines[1].need,0);
});
