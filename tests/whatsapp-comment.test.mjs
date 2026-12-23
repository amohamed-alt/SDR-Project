import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {randomBytes} from "node:crypto";
import {mkdtemp,readdir,readFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {NextRequest} from "next/server.js";
import {SESSION,issueSession,rotateCode} from "../src/lib/workspace-auth.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";
import {beginHandoff} from "../src/lib/outreach-handoff.ts";
import {getTrials} from "../src/lib/workspace-trials.ts";

// Real auth, signed handoff, journals and CRM verification. All storage and
// contacts stay inside this isolated fixture.
const real=name=>new URL("../src/lib/"+name+".ts",import.meta.url).href;
const mock={
  "hubspot":"export const state={}; export const getWorkspaceTask=(...a)=>state.lookup(...a); export const trackTouch=(...a)=>state.touch(...a);",
  "workspace-activity":'import {logActivity as log} from "'+real("workspace-activity")+'"; export {logInput} from "'+real("workspace-activity")+'"; export const logActivity=(o,i,c)=>log(o,i,{...c,directory:process.env.SDR_WORKSPACE_DIR})',
  "worklist-note":'import {saveWorklistNote as note} from "'+real("worklist-note")+'"; export const saveWorklistNote=(...args)=>note(...args,process.env.SDR_WORKSPACE_DIR)',
};
for(const method of ["activityIds","activityLink","getPropertyDefinitions","batchRead","readActivity","createActivityOnce"])
  mock.hubspot+="export const "+method+"=(...a)=>state."+method+"(...a);";
mock.hubspot+="export class HubSpotApiError extends Error {constructor(status){super('HubSpot rejected the request');this.status=status;}}";
mock["workspace-hooks"]=mock["workspace-tasks"]=mock.hubspot;
const aliases=registerHooks({resolve(id,ctx,next){
  if(id.startsWith("@/lib/")){
    const source=mock[id.slice(6)];
    return source?{shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(source)}:
      next("../src/"+id.slice(2)+".ts",{...ctx,parentURL:import.meta.url});
  }
  return next(id,ctx);
}});
const {state,HubSpotApiError}=await import("@/lib/hubspot");
const {POST}=await import("../src/app/api/workspace/activity/route.ts");
aliases.deregister();

async function setup(t,solo=false){
  const directory=await mkdtemp(join(tmpdir(),"whatsapp-comment-"));
  const old=process.env;
  process.env={...old,SDR_WORKSPACE_DIR:directory,DEMO_MODE:"false",SDR_ADMIN_PASSWORD:randomBytes(20).toString("hex")};
  t.after(async()=>{process.env=old;await rm(directory,{recursive:true,force:true})});
  const rep=issueSession("marita",rotateCode("marita"));
  const owner=SDR_OWNERS.marita.ownerId;
  const task={owner:"marita",id:"101",contactId:"202",companyId:solo?"":"303",insights:!solo,contactOnly:solo,
    phone:"+12025550101",country:"United States",doNotContact:false,whatsappOptIn:true,status:"IN_PROGRESS",type:"CALL"};
  const ids={taskId:task.id,contactId:task.contactId,companyId:task.companyId,channel:"whatsapp",consent:true};
  const {handoff}=beginHandoff("marita",false,task,{...ids,destination:task.phone});
  const sent="The profile is attached.",comment="Profile sent <via WhatsApp> & follow up";
  const send=(patch={})=>POST(new NextRequest("https://example.invalid/api/workspace/activity",{
    method:"POST",headers:{"content-type":"application/json",cookie:SESSION+"="+rep},
    body:JSON.stringify({...ids,body:sent,confirm:true,handoff,internalComment:comment,...patch}),
  }));
  const records=[],touches=[];
  const find=type=>records.filter(r=>r.type===type);
  Object.assign(state,{
    touch:async(_,message)=>touches.push(message),
    lookup:async()=>({...task,trials:await getTrials(task,directory)}),
    activityIds:async(_,id,to)=>to==="companies"?(solo?[]:["303"]):to==="contacts"?["202"]:find(to).map(r=>r.id),
    activityLink:async(_,to)=>to==="contacts"?11:22,
    getPropertyDefinitions:async(_,fields)=>fields.map(name=>({name})),
    batchRead:async type=>type==="contacts"?[{id:"202",properties:{sdr_owner:owner,associatedcompanyid:task.companyId}}]:
      type==="companies"?[{id:"303",properties:{sdr_owner:owner}}]:find(type),
    createActivityOnce:async(type,properties,links)=>{
      assert.deepEqual(links,solo?[{id:"202",typeId:11}]:[{id:"202",typeId:11},{id:"303",typeId:22}]);
      const record={id:String(501+records.length),type,properties,associations:{
        contacts:{results:[{id:"202"}]},companies:{results:solo?[]:[{id:"303"}]},
      }};
      records.push(record);
      return record;
    },
    readActivity:async(type,id)=>find(type).find(r=>r.id===id),
  });
  return {send,records,touches,sent,comment,task,directory};
}

for(const solo of [false,true])test("confirmed WhatsApp comment is an independent verified note, contact only "+solo,async t=>{
  const {send,records,touches,sent,comment,directory}=await setup(t,solo);
  const r=await send();
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{logged:true,activityId:"501",reused:false,commentSaved:true,noteId:"502"});
  assert.equal((await (await send()).json()).reused,true);
  assert.deepEqual(records.map(r=>r.type),["communications","notes"]);
  assert.equal(records[0].properties.hs_communication_body,sent);
  assert.equal(records[1].properties.hs_note_body,"WhatsApp · Internal comment · #501<br>Profile sent &lt;via WhatsApp&gt; &amp; follow up");
  assert.equal(touches.length,1);
  assert.equal(touches[0].body,sent);
  assert.equal("internalComment" in touches[0],false);
  for(const name of (await readdir(directory)).filter(n=>n.endsWith(".json"))){
    const journal=await readFile(join(directory,name),"utf8");
    assert.ok(!journal.includes(sent)&&!journal.includes(comment));
  }
  assert.notEqual((await send({internalComment:"Different"})).status,200);
  assert.notEqual((await send({handoff:"wrong"})).status,200);
  assert.equal(records.length,2);
});
test("comment rejected before any write on other channels, invalid input, changed owner or unconfirmed handoff",async t=>{
  const {send,records,task}=await setup(t);
  for(const patch of [{internalComment:" "},{internalComment:"x".repeat(1001)},{internalComment:"x\0x"},
    {internalComment:42},{channel:"linkedin"},{channel:"call",outcome:"busy",body:undefined,consent:undefined},{confirm:false},
    {handoff:undefined},{handoff:"invalid"},{contactId:"991"},{companyId:"123"}])
    assert.ok((await send(patch)).status>=400);
  task.owner="daniel";
  assert.ok((await send()).status>=400);
  assert.equal(records.length,0);
});
test("no comment preserves the standard confirmation and creates no note",async t=>{
  const {send,records}=await setup(t);
  const output=await (await send({internalComment:undefined})).json();
  assert.equal(output.logged,true);
  assert.equal("commentSaved" in output,false);
  assert.equal((await send()).status,409);
  assert.deepEqual(records.map(r=>r.type),["communications"]);
});
for(const kind of ["communications","notes"])test("lost "+kind+" CRM response is reconciled without a duplicate write",async t=>{
  const {send,records}=await setup(t);
  const create=state.createActivityOnce;
  state.createActivityOnce=async(...args)=>{
    const row=await create(...args);
    if(args[0]===kind)throw Error("lost response");
    return row;
  };
  const res=await send();
  assert.equal(res.status,502);
  if(kind==="notes"){
    const partial=await res.json();
    assert.equal(partial.logged,true);
    assert.equal(partial.commentSaved,false);
  }
  const retry=await (await send()).json();
  assert.equal(retry.commentSaved,true);
  assert.deepEqual(records.map(r=>r.type),["communications","notes"]);
});
for(const kind of ["communications","notes"])test("a rate-limited "+kind+" POST can be retried without repeating a successful write",async t=>{
  const {send,records}=await setup(t);
  const create=state.createActivityOnce;
  state.createActivityOnce=async(...args)=>{
    if(args[0]===kind)throw new HubSpotApiError(429);
    return create(...args);
  };
  assert.equal((await send()).ok,false);
  assert.equal(records.length,kind==="notes"?1:0);
  state.createActivityOnce=create;
  assert.equal((await (await send()).json()).commentSaved,true);
  assert.deepEqual(records.map(r=>r.type),["communications","notes"]);
});
test("an uncertain note POST with no readable match stays protected from a second POST",async t=>{
  const {send,records}=await setup(t);
  const create=state.createActivityOnce;
  let writes=0;
  state.createActivityOnce=async(...args)=>{
    if(args[0]==="notes"){writes++;throw new HubSpotApiError(504)}
    return create(...args);
  };
  assert.equal((await (await send()).json()).commentSaved,false);
  assert.equal((await (await send()).json()).commentSaved,false);
  assert.equal(writes,1);
  assert.equal(records.length,1);
});
test("a rejected note can be retried after the verified message without logging it again",async t=>{
  const {send,records}=await setup(t);
  const defs=state.getPropertyDefinitions;
  state.getPropertyDefinitions=(type,fields)=>type==="notes"?[]:defs(type,fields);
  const saved=await (await send()).json();
  assert.equal(saved.logged,true);
  assert.equal(saved.commentSaved,false);
  assert.equal(records.length,1);
  state.getPropertyDefinitions=defs;
  assert.equal((await (await send()).json()).commentSaved,true);
  assert.deepEqual(records.map(r=>r.type),["communications","notes"]);
});
