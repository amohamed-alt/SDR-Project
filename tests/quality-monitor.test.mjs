import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {NextRequest} from "next/server.js";
import {mkdtemp,mkdir,rm,readFile,readdir,writeFile} from "node:fs/promises";
import {randomBytes} from "node:crypto";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {SESSION,issueVerifiedSession,rotateCode,setPinsPaused} from "../src/lib/workspace-auth.ts";
import {qualityReport,qualityConversation} from "../src/lib/quality-monitor.ts";
import {readQualityReceipts,trackConfirmation} from "../src/lib/quality-receipts.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {logActivity} from "../src/lib/workspace-activity.ts";

const now=Date.parse("2026-12-15T10:00:00Z"),at=now-3600_000;
const iso=ts=>new Date(ts).toISOString();
const base={callKey:"1",callId:1,agentName:"Daniel Beaini",direction:"outbound",state:"serviced",
  phone:"966500000000",timestamp:at/1000,durationSeconds:120,hubspotContactId:"11",matchStatus:"matched"};
const entry={id:"200",properties:{hs_call_direction:"OUTBOUND",hubspot_owner_id:SDR_OWNERS.daniel.ownerId,
  hs_call_to_number:"+966 500 000 000",hs_timestamp:iso(at+2000)}};
const meeting={id:"300",properties:{hs_createdate:iso(at+360000),hs_created_by_user_id:"6",hs_meeting_outcome:"SCHEDULED"}};
function mock(calls=[base],logs=[entry],meetings=[meeting]){
  return {
    calls:async()=>calls,
    status:async()=>({caughtUp:true,from:"2026-12-01",updatedAt:iso(now)}),
    receipts:async()=>[],
    crm:{
      listOwners:async()=>[{id:SDR_OWNERS.daniel.ownerId,userId:"6"},{id:SDR_OWNERS.marita.ownerId,userId:"8"}],
      searchAll:async kind=>kind==="calls"?logs:meetings,
      readAssociations:async(kind,to,ids)=>new Map(ids.map(id=>[id,["11"]])),
    }
  };
}
test("unique outbound provider calls, real CRM activity and later bookings are separate counts",async()=>{
  const report=await qualityReport(1,mock([base,{...base,callKey:"alias"},
    {...base,callId:2,timestamp:(at+300000)/1000,agentName:"Marita Chedid",state:"no_answer",durationSeconds:0,hubspotNoteStatus:"synced"},
    {...base,callId:3,timestamp:(at+240000)/1000},{...base,callId:4,direction:"INBOUND"},
    {...base,callId:5,agentName:"Unknown"},{...base,callId:6,timestamp:Date.parse("2026-12-14T20:59:59Z")/1000}],
    [entry,entry,{...entry,id:"203",properties:{...entry.properties,hs_timestamp:iso(at+240000)}}]),now);
  assert.deepEqual(report.warnings,[]);
  const [daniel,marita]=report.team;
  assert.deepEqual([daniel.provider,daniel.crm,daniel.matched,daniel.missing,daniel.answered],[2,2,2,0,2]);
  assert.deepEqual([daniel.attributable,daniel.converted],[1,1]);
  assert.equal(daniel.rows[0].meeting,"booked");
  assert.deepEqual([marita.provider,marita.crm,marita.matched,marita.missing,marita.answered],[1,0,0,1,0]);
  assert.equal(marita.rows[0].meeting,"none");
  assert.equal(marita.rows[0].quality.noteStatus,"synced");
  assert.equal((await qualityReport(7,mock([{...base,timestamp:Date.parse("2026-12-14T20:59:59Z")/1000}]),now)).team[0].provider,1);
});
test("ambiguous or recent events cannot masquerade as confirmed or missing call logs",async()=>{
  const [r]=(await qualityReport(1,mock([base,{...base,callId:2,timestamp:at/1000+10},
    {...base,callId:3,timestamp:now/1000-60,state:"busy",durationSeconds:0}]),now)).team;
  assert.deepEqual([r.matched,r.unresolved,r.pending,r.missing],[0,2,1,0]);
  const mismatch=mock();
  mismatch.crm.readAssociations=async()=>new Map([["200",["35"]]]);
  const row=(await qualityReport(1,mismatch,now)).team[0].rows[0];
  assert.equal(row.sync,"ambiguous");
  assert.equal(row.contactUrl,undefined);
  const other=mock([base],[{...entry,properties:{...entry.properties,hs_call_to_number:"+966500000001"}}]);
  assert.equal((await qualityReport(1,other,now)).team[0].matched,0);
  const noNumber=mock([base],[{...entry,properties:{...entry.properties,hs_call_to_number:""}}]);
  const manual=(await qualityReport(1,noNumber,now)).team[0];
  assert.deepEqual([manual.matched,manual.probable,manual.missing],[0,1,0]);
  noNumber.crm.readAssociations=async()=>{throw Error("unavailable")};
  const incomplete=(await qualityReport(1,noNumber,now)).team[0];
  assert.equal(incomplete.rows[0].sync,"unknown");
  assert.equal(incomplete.missing,0);
});
test("manual calls with missing direction or number stay in totals and late logs require review",async()=>{
  const manual=(id,patch)=>({id,properties:{...entry.properties,hs_call_direction:null,hs_call_to_number:null,...patch}});
  const log=manual("500",{hs_call_body:"Unconfirmed note"});
  const deps=mock([base],[log,log,manual("501",{hs_call_direction:"INBOUND"})]);
  const search=deps.crm.searchAll;
  deps.crm.searchAll=async(kind,fields,filters)=>{
    if(kind==="calls")assert.equal(filters.some(f=>f.propertyName==="hs_call_direction"),false);
    return search(kind);
  };
  const first=(await qualityReport(1,deps,now)).team[0];
  assert.deepEqual([first.crm,first.crmOutbound,first.crmInbound,first.crmUnknown],[2,0,1,1]);
  assert.deepEqual([first.probable,first.missing,first.matched],[1,0,0]);
  assert.equal(first.rows[0].quality.notes,"");
  const review=async(logs,calls=[base])=>(await qualityReport(1,mock(calls,logs),now)).team[0];
  const later=await review([manual("502",{hs_timestamp:iso(at+45*60000)})]);
  assert.deepEqual([later.rows[0].sync,later.unresolved,later.missing],["review",1,0]);
  const yesterday=await review([manual("503",{hs_timestamp:iso(at-86400000)})]);
  assert.deepEqual([yesterday.crm,yesterday.missing],[0,1]);
  const incoming=await review([manual("504",{hs_call_direction:"INBOUND"})]);
  assert.deepEqual([incoming.crm,incoming.crmInbound,incoming.missing],[1,1,1]);
  const multiple=await review([log,entry]);
  assert.deepEqual([multiple.unresolved,multiple.matched,multiple.probable],[1,0,0]);
  const repeated=await review([log],[base,{...base,callId:2,timestamp:at/1000+20}]);
  assert.deepEqual([repeated.unresolved,repeated.probable,repeated.missing],[2,0,0]);
});
test("meeting attribution requires subsequent booking on a linked contact, correct creator and valid status",async()=>{
  for(const patch of [{hs_createdate:iso(at-1000)},{hs_created_by_user_id:"8"},
    {hs_meeting_outcome:"CANCELED"},{hs_internal_meeting_notes:"Booked by Marita"}]){
    const report=await qualityReport(1,mock([base],[entry],[{...meeting,properties:{...meeting.properties,...patch}}]),now);
    assert.equal(report.team[0].converted,0);
  }
  const options=mock([base],[entry],[{...meeting,properties:{...meeting.properties,hs_created_by_user_id:"8",hs_internal_meeting_notes:"Booked by Daniel"}}]);
  assert.equal((await qualityReport(1,options,now)).team[0].converted,1);
  options.crm.readAssociations=async(kind)=>new Map(kind==="calls"?[["200",["11"]]]:[["300",["22"]]]);
  assert.equal((await qualityReport(1,options,now)).team[0].converted,0);
});
test("missing imports, API errors and unlinked contacts keep unknowns distinct from zero",async()=>{
  const deps=mock([{...base,hubspotContactId:"",matchStatus:"unmatched"}]);
  deps.crm.searchAll=async()=>{throw Error("private provider error")};
  deps.status=async()=>null;
  const result=await qualityReport(1,deps,now),r=result.team[0];
  assert.equal(r.missing,null);assert.equal(r.crm,null);assert.equal(r.converted,null);
  assert.equal(r.rows[0].sync,"unknown");assert.equal(r.rows[0].meeting,"unknown");
  assert.ok(result.warnings.length>=3);assert.ok(!JSON.stringify(result).includes("private provider error"));
  assert.equal((await qualityReport(1,mock([]),now)).team[0].provider,null);
});
test("qualitative prompts cite supplied evidence, personal details and untrusted recording links stay out of results",async()=>{
  const row={...base,sentiment:"Negative",segments:[{speaker:"Prospect",content:"Do not call me again. user@example.invalid +966500000000"}]};
  const crm={...entry,properties:{...entry.properties,hs_call_body:"<b>Left a note</b>",hs_call_recording_url:"https://example.invalid/private"}};
  const report=await qualityReport(1,mock([row],[crm]),now);
  const q=report.team[0].rows[0];
  assert.equal(q.quality.negative,true);assert.equal(q.quality.cue.source,"Maqsam transcript");
  assert.match(q.quality.cue.quote,/Do not call/);
  assert.equal(q.quality.notes,"Left a note");assert.equal(q.quality.recording,true);
  assert.doesNotMatch(JSON.stringify(report),/example\.invalid|966500000000/);
  const review=qualityConversation([row],1,q.id,now);
  assert.match(review.text,/Prospect · Do not call/);assert.doesNotMatch(review.text,/example\.invalid|966500000000/);
  assert.equal(qualityConversation([{...row,agentName:"Random"}],1,q.id,now),null);
  assert.equal(qualityConversation([row],1,q.id,now+86400000),null);
  const empty=(await qualityReport(1,mock(),now)).team[0].rows[0];
  assert.equal(empty.quality.cue,undefined);assert.equal(empty.quality.negative,false);
});
async function temp(t){
  const folder=await mkdtemp(join(tmpdir(),"workspace-quality-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  return folder;
}
test("receipts distinguish Gmail sent from ambiguous delivery and confirmed handoffs from verified CRM writes",async t=>{
  const folder=await temp(t),gmail=join(folder,"gmail");
  await mkdir(gmail);
  for(const row of [{sentAt:iso(at),messageId:"old",logged:true},{sentAt:iso(at),messageId:"new",logged:false,owner:"marita"},
    {startedAt:iso(at),owner:"daniel"},{sentAt:iso(at-86400000),messageId:"older"}]){
    await writeFile(join(gmail,randomBytes(32).toString("base64url")+".json"),JSON.stringify({...row,fingerprint:"private-value",pendingLog:"private-log"}));
  }
  await writeFile(join(gmail,"daniel.enc"),"never read");
  await trackConfirmation("marita/101/whatsapp","marita","whatsapp",at,folder);
  await trackConfirmation("marita/101/whatsapp","marita","whatsapp",at+1,folder);
  const [file]=await readdir(join(folder,"confirmations"));
  assert.doesNotMatch(await readFile(join(folder,"confirmations",file),"utf8"),/whatsapp.*101|marita\/101/);
  await writeFile(join(folder,file),JSON.stringify({version:1,startedAt:iso(at),taskId:"222"}));
  const input={channel:"linkedin",taskId:"301",companyId:"22",contactId:"11",confirm:true,body:"never saved"};
  const task={owner:"daniel",id:"301",status:"NOT_STARTED",contactId:"11",companyId:"22",linkedin:"https://www.linkedin.com/in/test/"};
  const context={lookup:async()=>task,directory:folder,crm:{getPropertyDefinitions:()=>{throw Error("failed")}},now:()=>at};
  await assert.rejects(logActivity("daniel",input,{...context,lookup:async()=>null}));
  assert.equal((await readdir(join(folder,"confirmations"))).length,1);
  await assert.rejects(logActivity("daniel",input,context));
  const result=await readQualityReceipts(at-1,now,folder,gmail);
  const [email,wa,li]=result;
  assert.deepEqual([email.confirmed,email.logged,email.unconfirmed,email.uncertain],[2,1,1,1]);
  assert.deepEqual([wa.confirmed,wa.logged,li.confirmed,li.unconfirmed],[1,1,1,1]);
  assert.doesNotMatch(JSON.stringify(result),/private-|never saved|linkedin\.com/);
});
test("only the authenticated manager may read summaries or conversation text, never on delegated headers",async t=>{
  const folder=await temp(t);
  const env={SDR_ADMIN_PASSWORD:randomBytes(32).toString("hex"),SDR_WORKSPACE_DIR:folder,DEMO_MODE:"false",BASSAM_GOOGLE_EMAIL:"office@bayt.net"};
  const previous={...process.env};
  Object.assign(process.env,env);
  t.after(()=>{for(const k of Object.keys(env)){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]}});
  rotateCode("daniel");rotateCode("marita");setPinsPaused(true);
  const hooks=registerHooks({resolve(id,context,next){
    if(id==="@/lib/hubspot")return {url:"data:text/javascript,export const listOwners=async()=>[],searchAll=async()=>[]",shortCircuit:true};
    if(id==="@/lib/maqsam-calls")return {url:"data:text/javascript,export const listMaqsamCalls=async()=>[],maqsamHistoryStatus=async()=>null",shortCircuit:true};
    if(id.startsWith("@/lib/"))return next("../src/"+id.slice(2)+".ts",{...context,parentURL:import.meta.url});
    return next(id,context);
  }});
  t.after(()=>hooks.deregister());
  const {GET}=await import("../src/app/api/workspace/quality/route.ts");
  const request=(actor,params="days=1",headers={})=>new NextRequest("https://example.invalid/api/workspace/quality?"+params,
    {headers:{cookie:SESSION+"="+issueVerifiedSession(actor),...headers}});
  for(const who of ["daniel","marita","bassam"]){
    assert.ok((await GET(request(who))).status>=400);
    assert.ok((await GET(request(who,"conversation="+"a".repeat(43)))).status>=400);
  }
  assert.equal((await GET(request("manager","days=7",{"x-workspace-owner":"daniel"}))).status,403);
  assert.equal((await GET(request("manager","days=99"))).status,400);
  const response=await GET(request("manager"));
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/private, no-store/);
});

test("each CRM match explains its evidence without showing a probable call's notes or inferring a phone",async()=>{
 const manual={id:"501",properties:{...entry.properties,hs_object_source_label:"CRM_UI",hs_call_direction:null,hs_call_to_number:"",
  hs_timestamp:iso(at+17_000),hs_call_body:"Unconfirmed call notes"}};
 const session=async(rows,calls=[base])=>(await qualityReport(1,mock(calls,rows),now)).team[0];
 const rep=await session([manual]);
 const r=rep.rows[0];
 assert.equal(rep.noDestination,1);assert.equal(rep.manual,1);
 assert.equal(r.sync,"probable");
 assert.equal(r.match?.elapsed,17);
 assert.equal(r.match?.via,"contact");
 assert.equal(r.match?.source,"HubSpot UI");
 assert.equal(r.match?.outbound,false);assert.equal(r.match?.destination,false);
 assert.match(r.match.url,/\/calls\/\d+\/review\/501\?/);
 assert.doesNotMatch(JSON.stringify(r),/Unconfirmed call notes/);
 const exact=(await session([entry])).rows[0];
 assert.equal(exact.match?.via,"number");assert.ok(exact.match?.outbound);assert.ok(exact.match?.destination);
 const a=await session([manual,entry]);assert.equal(a.rows[0].match,undefined);assert.equal(a.rows[0].conflict,"several-records");
 const b=await session([manual],[base,{...base,callId:89,timestamp:at/1000+40}]);
 for(const row of b.rows){assert.equal(row.match,undefined);assert.equal(row.conflict,"record-reused")}
 const late=await session([{...manual,properties:{...manual.properties,hs_timestamp:iso(at+160000)}}]);
 assert.equal(late.rows[0].sync,"review");
 assert.equal(late.rows[0].match,undefined);
 const outside=await session([entry],[{...base,timestamp:Math.floor((Date.parse("2026-12-14T21:13:00Z"))/1000)}]);
 assert.equal(outside.rows[0].localDay,"2026-12-15");
});
test("an unacknowledged meeting or bad activity timestamp cannot be turned into a call outcome",async()=>{
 const old={...entry,properties:{...entry.properties,hs_call_to_number:null,hs_timestamp:"unknown"}};
 const p=(await qualityReport(1,mock([base],[old]),now)).team[0];
 assert.equal(p.rows[0].sync,"unknown");assert.equal(p.missing,0);assert.equal(p.rows[0].match,undefined);
});
test("Arabic contact information is masked before excerpts and transcript evidence lines are generated",async()=>{
 const other={...base,segments:[{speaker:"Agent",content:"أهلًا\nرقمي ٠١٢٣٤٥٦٧٨٩٠"}, {speaker:"Guest",content:"\n\n"}, {content:"اتصلي بعدين +٩٦٦-٥٠-١٢٣-٤٥٦٧"}]};
 const r=(await qualityReport(1,mock([other]),now)).team[0].rows[0];
 const output=qualityConversation([other],1,r.id,now);
 assert.equal(output.text.split("\n").length,3);assert.doesNotMatch(output.text,/[٠-٩]{3}/);
});

test("midnight cannot hide the second Maqsam candidate on either side of a timed CRM entry",async()=>{
  const midnight=Date.parse("2026-12-15T00:00:00+03:00");
  const provider=(callId,seconds)=>({...base,callId,timestamp:midnight/1000+seconds});
  const activity=(seconds,number=entry.properties.hs_call_to_number)=>({...entry,properties:{...entry.properties,
    hs_timestamp:iso(midnight+seconds*1000),hs_call_to_number:number,hs_call_body:"A competing note"}});
  for(const [left,right,logged] of [[-30,30,5],[-159,20,-70],[-60,60,30]]){
    const deps=mock([provider(1,left),provider(2,right)],[activity(logged)]);
    const today=(await qualityReport(1,deps,now)).team[0];
    assert.deepEqual([today.provider,today.crm,today.matched,today.unresolved],[1,logged<0?0:1,0,1]);
    assert.equal(today.rows[0].conflict,"record-reused");
    assert.equal(today.rows[0].match,undefined);
    assert.doesNotMatch(JSON.stringify(today.rows),/competing note/);
    const week=(await qualityReport(7,deps,now)).team[0];
    assert.deepEqual([week.provider,week.crm,week.matched,week.unresolved],[2,1,0,2]);
    assert.deepEqual(week.rows.map(r=>r.sync),["ambiguous","ambiguous"]);
  }
  const probable=(await qualityReport(1,mock([provider(1,-30),provider(2,30)],[activity(5,null)]),now)).team[0];
  assert.equal(probable.rows[0].conflict,"record-reused");
  const single=(await qualityReport(1,mock([provider(1,-161),provider(2,20)],[activity(-70)]),now)).team[0];
  assert.deepEqual([single.provider,single.crm,single.matched],[1,0,1]);
});

test("an otherwise unclaimed outbound log for the other rep needs review, never a repair or a transferred note",async()=>{
  const other=(patch={})=>({id:"701",properties:{...entry.properties,hubspot_owner_id:SDR_OWNERS.marita.ownerId,
    hs_call_body:"Do not copy this",...patch}});
  const read=async(logs,calls=[base])=>(await qualityReport(1,mock(calls,logs),now)).team;
  const [daniel,marita]=await read([other()]);
  assert.deepEqual([daniel.crm,marita.crm,daniel.matched,daniel.missing,daniel.unresolved],[0,1,0,0,1]);
  const r=daniel.rows[0];
  assert.deepEqual([r.sync,r.conflict,r.match,r.disposition],["ambiguous","other-owner",undefined,undefined]);
  assert.doesNotMatch(JSON.stringify(r),/Do not copy this|review\/701/);
  for(const patch of [{hs_call_direction:"INBOUND"},{hs_call_direction:""},{hs_call_to_number:null},
    {hs_call_to_number:"+966544440000"},{hs_timestamp:iso(at+91_000)}]){
    const [d]=await read([other(patch)]);
    assert.equal(d.missing,1,JSON.stringify(patch));
  }
  // A distinct outbound call by the other owner already accounts for the log.
  const [d,m]=await read([other()],[base,{...base,agentName:"Marita Chedid",callId:55,timestamp:at/1000+5}]);
  assert.deepEqual([d.missing,d.unresolved,m.matched],[1,0,1]);
});

test("a same-contact CRM entry to another number in the window is a conflict, not a match",async()=>{
  const different={...entry,properties:{...entry.properties,hs_call_to_number:"+966500000003",hs_call_body:"Different line"}};
  const report=await qualityReport(1,mock([base],[different]),now);
  const row=report.team[0].rows[0];
  assert.equal(row.conflict,"different-number");
  assert.equal(row.sync,"ambiguous");
  assert.equal(row.match,undefined);
  assert.doesNotMatch(JSON.stringify(row),/Different line/);
  const independent=mock([base],[different]);
  independent.crm.readAssociations=async()=>new Map([["200",["19"]]]);
  assert.equal((await qualityReport(1,independent,now)).team[0].missing,1);
});

test("a missing Maqsam number can still explain the other rep's activity by contact and time",async()=>{
  const other={id:"900",properties:{...entry.properties,hubspot_owner_id:SDR_OWNERS.marita.ownerId}};
  const provider={...base,callId:52,agentName:"Marita Chedid",timestamp:at/1000+14,phone:""};
  const [d,m]=(await qualityReport(1,mock([base,provider],[other]),now)).team;
  assert.equal(m.probable,1);
  assert.equal(d.missing,1);
  assert.equal(d.rows[0].conflict,undefined);
});
