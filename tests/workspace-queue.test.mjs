import test from "node:test";
import assert from "node:assert/strict";
import {orderQueue,queueLane} from "../src/lib/workspace-queue.ts";
import {sectorHook} from "../src/lib/sector-hooks.ts";
const task=(id,country,kind="new",managedNew=true)=>({id:String(id),country,kind,companyId:String(id),managedNew,due:new Date(id*1000).toISOString()});
test("mix only stock and protect future commitments without losing or duplicating any task",()=>{
 const arr=[task(1,"KSA"),task(2,"KSA","followup"),task(3,"KSA"),task(4,"UAE"),task(5,"KSA","followup",false),task(6,"KSA","new",false),task(7,"UAE","unknown",false)];
 const result=orderQueue([...arr,arr[1]],3500);
 assert.deepEqual(result.ready.map(t=>t.id),["1","2","4","3"]);
 assert.deepEqual(result.later.map(t=>t.id),["5","6","7"]);
 assert.equal(queueLane(arr[1]),"followup");
 assert.equal(queueLane(arr[5]),"other");
 assert.equal(orderQueue(arr,9000).later.length,0);
});
test("separate source evidence, local hooks and products",()=>{
 const marita={owner:"marita",firstName:"Saud",country:"Saudi Arabia",sector:"sports"};
 const daniel={...marita,owner:"daniel"};
 assert.equal(sectorHook({...marita,sector:undefined,company:"Eastern Football Club"},"en").proof.kind,"Careers site");
 assert.match(sectorHook(marita,"ar").draft.whatsapp,/هلا سعود، معك ماريتا.*نادي الاتحاد/);
 assert.equal(sectorHook({...marita,domain:"ittihadclub.sa"},"en").proof,undefined);
 assert.equal(sectorHook(daniel,"en").proof,undefined);
 assert.doesNotMatch(sectorHook(daniel,"en").draft.email,/Ittihad|Talentera/);
 assert.match(sectorHook(daniel,"ar","healthcare").draft.email,/بوبا العربية/);
 assert.match(sectorHook(marita,"en","healthcare").draft.linkedin,/Care Medical/);
 assert.match(sectorHook(daniel,"en","education").draft.email,/Taaleem/);
 assert.equal(sectorHook(daniel,"en","unknown"),null);
});
