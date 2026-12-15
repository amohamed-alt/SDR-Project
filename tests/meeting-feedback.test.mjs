import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,readdir} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {trackTouch,trackOutcome,hookReport} from "../src/lib/workspace-hooks.ts";
import {bookingReviews,saveSalesReview} from "../src/lib/meeting-feedback.ts";

async function fixture(t){
 const root=await mkdtemp(path.join(os.tmpdir(),"feedback-"));
 const env=process.env,now=Date.parse("2026-12-16T13:00:00Z");
 process.env={...env,GOOGLE_TOKEN_ENCRYPTION_KEY:"7".repeat(64),DEMO_MODE:"false"};
 t.after(async()=>{process.env=env;await rm(root,{recursive:true,force:true})});
 t.mock.method(Date,"now",()=>now-86400000);
 const cid="87654321";
 const meeting={id:"4123456789",ownerId:"74561237"};
 const row={id:meeting.id,properties:{hs_meeting_end_time:String(now-60000),hs_meeting_outcome:"COMPLETED",hubspot_owner_id:meeting.ownerId}};
 const crm={
  batchRead:async(kind,ids,fields)=>{
   assert.ok(!fields.some(f=>/body|note|email|agenda|phone/.test(f)));
   if(kind==="contacts")return [{id:cid,properties:{company:"Test customer",firstname:"Demo"}}];
   assert.deepEqual(ids,[row.id]);return [row];
  },
  listOwners:async()=>[{name:"Sales host",id:meeting.ownerId}],
  readAssociations:async()=>new Map([[meeting.id,[cid]]])
 };
 const report=()=>bookingReviews(crm,root);
 const book=async(sent=true)=>{
  if(sent)await trackTouch("daniel",{contactId:cid,taskId:"16",channel:"email",body:"One example"},root);
  await trackOutcome("daniel",cid,"meeting",undefined,root,meeting);
  await trackOutcome("daniel",cid,"meeting",undefined,root,meeting);
  Date.now.mock.mockImplementation(()=>now);
 };
 return {crm,book,root,report,row,now};
}

test("a direct booking is reviewable once even without a written touch and never earns a hook",async t=>{
 const {book,report,root,crm}=await fixture(t);await book(false);
 const result=await report();
 assert.equal(result.rows.length,1);
 const [r]=result.rows;
 assert.equal(r.status,"held");
 assert.equal(r.decision,"pending");
 assert.equal(r.host,"Sales host");
 assert.equal(r.company,"Test customer");
 assert.deepEqual(await hookReport(root,crm),[]);
 for(const f of await readdir(root,{recursive:true,withFileTypes:true})){
   if(f.isFile())assert.doesNotMatch(f.name+await readFile(path.join(f.parentPath,f.name),"utf8"),/87654321|4123456789|74561237|Test customer|Sales host/);
 }
});

test("only a verified held invitation can be classified, with explicit sales confirmation and optimistic revision checks",async t=>{
 const {book,report,root,crm,row}=await fixture(t);await book();
 const [r]=(await report()).rows;
 const input={key:r.key,end:r.end,revision:0,decision:"qualified",confirm:true};
 assert.equal((await saveSalesReview({...input,confirm:false},crm,root)).ok,false);
 assert.equal((await saveSalesReview({...input,key:"../escape"},crm,root)).ok,false);
 assert.equal((await saveSalesReview({...input,end:r.end-60000},crm,root)).ok,false);
 const race=await Promise.all([saveSalesReview(input,crm,root),saveSalesReview({...input,decision:"no_need"},crm,root)]);
 assert.equal(race.filter(v=>v.ok).length,1);
 const after=(await report()).rows[0];
 assert.equal(after.revision,1);
 assert.equal((await saveSalesReview({...input,revision:1},crm,root)).ok,true);
 const [stats]=await hookReport(root,crm);
 assert.deepEqual([stats.held,stats.qualified,stats.notQualified],[1,1,0]);
 row.properties.hs_meeting_end_time=String(r.end-60000);
 assert.equal((await report()).rows[0].decision,"pending");
 assert.equal((await hookReport(root,crm))[0].qualified,0);
 row.properties.hs_meeting_outcome="NO_SHOW";
 const review=await report();
 assert.equal(review.rows[0].status,"noShows");
 assert.equal((await saveSalesReview({...input,end:r.end-60000},crm,root)).ok,false);
 assert.equal((await hookReport(root,crm))[0].held,0);
});

test("changed contact, reassigned host, stale meeting and CRM outage are unresolved, not no-shows or sales rejections",async t=>{
 const {book,report,root,crm,row,now}=await fixture(t);await book();
 const [r]=(await report()).rows;
 const original=row.properties.hubspot_owner_id;
 row.properties.hubspot_owner_id="999";
 assert.equal((await report()).unverified,1);
 row.properties.hubspot_owner_id=original;
 row.properties.hs_meeting_outcome="SCHEDULED";
 assert.equal((await report()).unverified,1);
 row.properties.hs_meeting_outcome="COMPLETED";
 const unlinked={...crm,readAssociations:async()=>new Map([[row.id,["333"]]])};
 const down={...crm,batchRead:async()=>{throw Error("unavailable")}};
 for(const client of [unlinked,down]){
  const result=await bookingReviews(client,root);
  assert.equal(result.unverified,1);
  assert.deepEqual(result.rows,[]);
  assert.equal((await saveSalesReview({key:r.key,end:r.end,revision:0,decision:"qualified",confirm:true},client,root)).ok,false);
 }
 Date.now.mock.mockImplementation(()=>now+32*86400000);
 assert.deepEqual((await report()).rows,[]);
 assert.equal((await saveSalesReview({key:r.key,end:r.end,revision:0,decision:"no_need",confirm:true},crm,root)).ok,false);
});
