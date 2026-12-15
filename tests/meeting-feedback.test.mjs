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

test("a booking made 40 days ago remains reviewable for 30 days after its scheduled end and reports its real operator",async t=>{
 const {crm,root,report,now,row}=await fixture(t);
 const day=86400000,end=now-5*day;
 Date.now.mock.mockImplementation(()=>now-40*day);
 row.properties.hs_meeting_end_time=String(end);
 const {recentInvite}=await import("../src/lib/meeting-feedback.ts");
 const ref={id:row.id,ownerId:row.properties.hubspot_owner_id,scheduledEnd:end,operator:"manager"};
 await trackOutcome("daniel","87654321","meeting",undefined,root,ref);
 Date.now.mock.mockImplementation(()=>now);
 const result=await report();
 assert.equal(result.rows.length,1);
 const [r]=result.rows;
 assert.deepEqual([r.status,r.operator,r.decision],["held","manager","pending"]);
 assert.ok((await saveSalesReview({key:r.key,end,revision:0,decision:"qualified",confirm:true},crm,root)).ok);
 const notice=await recentInvite("daniel","87654321",root);
 assert.equal(notice.end,end);
 assert.equal(notice.key,r.key);
 assert.equal(notice.operator,"manager");
 assert.deepEqual(Object.keys(notice).sort(),["at","end","key","operator"]);
 assert.equal(await recentInvite("marita","87654321",root),undefined);
 assert.equal(await recentInvite("daniel","1111",root),undefined);
 Date.now.mock.mockImplementation(()=>end+31*day);
 assert.deepEqual((await report()).rows,[]);
 assert.equal(await recentInvite("daniel","87654321",root),undefined);
 assert.equal((await saveSalesReview({key:r.key,end,revision:1,decision:"pending",confirm:true},crm,root)).ok,false);
});

test("a later invitation on the same list wins, old duplicate callbacks never mask it and simultaneous sends are held",async t=>{
 const {root,now,row}=await fixture(t);
 const {recentInvite,holdInvitation}=await import("../src/lib/meeting-feedback.ts");
 const a={id:row.id,ownerId:row.properties.hubspot_owner_id,scheduledEnd:now+60000,operator:"rep"};
 const b={...a,id:"88888",operator:"manager"};
 const send=v=>trackOutcome("daniel","87654321","meeting",undefined,root,v);
 const active=()=>recentInvite("daniel","87654321",root);
 const release=holdInvitation("daniel","87654321");
 assert.equal(holdInvitation("daniel","87654321"),null);
 release();
 const next=holdInvitation("daniel","87654321");
 assert.equal(typeof next,"function");next();
 await send(a);
 const first=await active();assert.equal(first.operator,"rep");
 Date.now.mock.mockImplementation(()=>now);
 await send(b);await send(a);
 const current=await active();
 assert.equal(current.operator,"manager");
 assert.notEqual(first.key,current.key);
 assert.equal(current.at,now);
});
