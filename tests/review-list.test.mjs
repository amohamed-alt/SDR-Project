import test from "node:test";
import assert from "node:assert/strict";
import {keepReview,clearReview,clearTabReviews,reviewList,reviewEvent} from "../src/lib/channel-review.ts";

const sample={owner:"daniel",id:"22",contactId:"17",companyId:"3",type:"CALL",status:"NOT_STARTED",
 firstName:"Unneeded Contact",company:"Nonexported",phone:"123",linkedin:"example.org",whatsappOptIn:true};
const sealed="r".repeat(16)+"."+"T".repeat(22)+"."+"a".repeat(128);
function inTab(fn){
 const rows=new Map();
 const mock=new EventTarget();
 let changes=0;
 mock.addEventListener(reviewEvent,()=>changes++);
 mock.setTimeout=()=>0;
 const storage={
   get length(){return rows.size},key:n=>[...rows.keys()][n]??null,
   setItem:(k,v)=>rows.set(k,v),getItem:k=>rows.get(k)??null,removeItem:k=>rows.delete(k),
 };
 const now=Date.now(),expires=now+150_000;
 const oldWindow=globalThis.window,oldStorage=globalThis.sessionStorage;
 Object.defineProperty(globalThis,"window",{configurable:true,value:mock});
 Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:storage});
 try{fn({rows,storage,changes:()=>changes,now,expires})}
 finally{
   if(!oldWindow)delete globalThis.window;else Object.defineProperty(globalThis,"window",{configurable:true,value:oldWindow});
   if(!oldStorage)delete globalThis.sessionStorage;else Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:oldStorage});
 }
}

test("tab review exposes only task IDs, channels and deadlines for loaded, open tasks in this view",()=>inTab(({now,expires,changes})=>{
 const rep=list=>reviewList(list,"daniel",undefined,now);
 assert.equal(keepReview(sample,undefined,"whatsapp",expires,sealed),true);
 assert.equal(keepReview(sample,"live","linkedin",expires,sealed),true);
 keepReview({...sample,owner:"marita"},undefined,"linkedin",expires,sealed);
 keepReview({...sample,id:"89"},undefined,"linkedin",expires,sealed);
 assert.equal(changes(),4);
 const result=rep([sample,sample,{...sample,owner:"marita"}]);
 assert.deepEqual(result,{available:true,items:[{id:"22",channel:"whatsapp",expiresAt:expires}]});
 assert.deepEqual(rep([{...sample,companyId:"",contactOnly:true}]),result);
 assert.equal(rep([{...sample,companyId:"",contactOnly:true,ownershipReason:"Reassigned"}]).items.length,0);
 assert.deepEqual(reviewList([sample],"daniel","live",now).items,[{id:"22",channel:"linkedin",expiresAt:expires}]);
 assert.equal(reviewList([sample],"daniel","simulate",now).items.length,0);
 assert.equal(reviewList([sample],"marita",undefined,now).items.length,0);
 for(const added of [{owner:"marita"},{status:"COMPLETED"},{contactId:""},{companyId:""},{ownershipConflict:true},
   {workspaceStop:{key:"a"}},{doNotContact:true},{whatsappDeclined:true},{workspaceChannels:{whatsapp:{key:"k"}}},
   {trials:{wrong:true}},{trials:{exhausted:true}},{trials:{whatsapp:true}},{type:"TODO",subject:"Follow-up · Wrong number · 2"}]){
    assert.deepEqual(rep([{...sample,...added}]).items,[]);
 }
 assert.equal(rep([{...sample,trials:{replied:true}}]).items.length,1);
 assert.equal(changes(),4);
 clearReview(sample,undefined,"whatsapp");
 assert.equal(changes(),5);
 assert.deepEqual(rep([sample]).items,[]);
 assert.equal(reviewList([sample],"daniel","live",now).items.length,1);
 clearTabReviews();
 assert.equal(changes(),6);
 assert.deepEqual(reviewList([sample],"daniel","live",now).items,[]);
}));

test("prioritise expiring receipts, keep expired and damaged ones unknown, and report unavailable storage",()=>inTab(({rows,now,expires,storage})=>{
 const a={...sample,id:"44"},b={...sample,id:"55"};
 for(const [task,channel,at] of [[sample,"whatsapp",expires],[b,"linkedin",expires-20_000],[a,"linkedin",now-3]]){
  keepReview(task,undefined,channel,at,sealed);
 }
 const read=(when=now)=>reviewList([sample,a,b],"daniel",undefined,when);
 assert.deepEqual(read().items.map(x=>x.id),["55","22","44"]);
 assert.deepEqual(read(expires).items.map(x=>x.expiresAt),[0,0,0]);
 const key=[...rows.keys()].find(k=>k.endsWith(".55.linkedin"));
 rows.set(key,"{bad");
 assert.equal(read().items.find(x=>x.id==="55").expiresAt,0);
 assert.equal(rows.get(key),"{bad");
 storage.getItem=()=>{throw new Error("private mode")};
 assert.equal(read().available,false);
}));
