import {test} from "node:test";
import assert from "node:assert/strict";
import {beginHandoff,checkHandoff,handoffInput} from "../src/lib/outreach-handoff.ts";

const task={owner:"marita",id:"11",companyId:"22",contactId:"33",phone:"+966500000000",country:"Saudi Arabia",
  linkedin:"https://www.linkedin.com/in/sample-profile/",status:"NOT_STARTED",doNotContact:false};
const input={taskId:"11",companyId:"22",contactId:"33",channel:"whatsapp",consent:true,destination:task.phone};
const epoch=Date.now();
test("an external message needs an unexpired, actor, channel, task and recipient specific handoff",t=>{
  const prior=process.env.SDR_ADMIN_PASSWORD;
  t.after(()=>{if(prior===undefined)delete process.env.SDR_ADMIN_PASSWORD;else process.env.SDR_ADMIN_PASSWORD=prior;});
  process.env.SDR_ADMIN_PASSWORD="not-a-real-secret";
  const issued=beginHandoff("marita",false,task,handoffInput.parse(input),epoch);
  assert.ok(!issued.handoff.includes(task.phone));
  const verify=(record=task,report=input,token=issued.handoff,actor=false,at=epoch+1)=>
    checkHandoff("marita",actor,record,report,token,at);
  verify();
  const solo={...task,companyId:"",contactOnly:true};
  const unlinked=handoffInput.parse({...input,companyId:""});
  const token=beginHandoff("marita",false,solo,unlinked,epoch).handoff;
  verify(solo,unlinked,token);
  assert.throws(()=>verify(task,unlinked,token));
  assert.throws(()=>verify({...solo,contactOnly:undefined},unlinked,token));
  assert.throws(()=>verify({...solo,whatsappDeclined:true},unlinked,token));
  assert.throws(()=>verify({...solo,ownershipReason:"Owner changed"},unlinked,token));
  for(const record of [{phone:"+966500000001"},{status:"COMPLETED"},{doNotContact:true},{owner:"daniel"},
    {ownershipConflict:true},{whatsappDeclined:true},{trials:{replied:true}},{trials:{whatsapp:true}}]){
    assert.throws(()=>verify({...task,...record}));
  }
  for(const change of [{contactId:"99"},{taskId:"77"},{companyId:"88"},{channel:"linkedin"},{consent:false}]){
    assert.throws(()=>verify(task,{...input,...change}));
  }
  for(const fake of [null,false,issued.handoff+"z",""])assert.throws(()=>verify(task,input,fake));
  assert.throws(()=>verify(task,input,issued.handoff,true));
  assert.throws(()=>verify(task,input,issued.handoff,false,issued.expiresAt));
  const linkedin={...input,channel:"linkedin",consent:false,destination:task.linkedin.slice(0,-1)};
  const li=beginHandoff("marita",true,task,linkedin,epoch);
  verify(task,linkedin,li.handoff,true);
  for(const i of [input,linkedin]){
    const restricted={...task,workspaceChannels:{[i.channel]:{key:"x"}}};
    assert.throws(()=>beginHandoff("marita",false,restricted,i,epoch));
    if(i.channel==="linkedin")assert.throws(()=>verify(restricted,i,li.handoff,true));
    else assert.throws(()=>verify(restricted));
  }
  assert.throws(()=>verify({...task,linkedin:"https://www.linkedin.com/in/another/"},linkedin,li.handoff,true));
});

test("the tab recovery envelope is private, short-lived and bound to channel, contact, actor and current permission",async t=>{
 const h=await import("../src/lib/outreach-handoff.ts");
 const previous={SDR_ADMIN_PASSWORD:process.env.SDR_ADMIN_PASSWORD,GOOGLE_TOKEN_ENCRYPTION_KEY:process.env.GOOGLE_TOKEN_ENCRYPTION_KEY,DEMO_MODE:process.env.DEMO_MODE};
 t.after(()=>{for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
 process.env.SDR_ADMIN_PASSWORD="test only";process.env.GOOGLE_TOKEN_ENCRYPTION_KEY="1a".repeat(32);delete process.env.DEMO_MODE;
 const text="Original draft for review only. رسالة قبل الرجوع.";
 const linkedin={...input,channel:"linkedin",destination:task.linkedin.slice(0,-1),consent:false};
 for(const i of [input,linkedin]){
  const data=h.issueForReview("marita",false,task,{...i,draft:text},epoch);
  const {taskId,contactId,companyId,channel}=i;
  const ask={action:"recover",taskId,contactId,companyId,channel,receipt:data.receipt};
  assert.ok(data.receipt&&!data.receipt.includes(text)&&!data.receipt.includes(i.destination)&&!data.receipt.includes(data.handoff));
  assert.ok(!JSON.stringify(data).includes(text));
  const read=(a=ask,record=task,delegated=false,at=epoch+1)=>h.recoverForReview("marita",delegated,record,a,at);
  const opened=read();
  assert.equal(opened.body,text);assert.equal(opened.handoff,data.handoff);assert.equal(opened.consent,i.consent);
  assert.equal(opened.expiresAt,epoch+1800000);
  assert.deepEqual(read(),opened);
  assert.throws(()=>read(ask,task,true));
  assert.throws(()=>read(ask,task,false,data.expiresAt));
  assert.throws(()=>read(ask,task,false,epoch-1));
  for(const patch of [{channel:channel==="whatsapp"?"linkedin":"whatsapp"},{companyId:"600"},{taskId:"98"},{contactId:"96"},
    {receipt:"xx"+data.receipt},{receipt:data.receipt+".x"},{receipt:"bad"}])assert.throws(()=>read({...ask,...patch}));
  for(const patch of [{owner:"daniel"},{workspaceChannels:{[channel]:{key:"stop"}}},{status:"COMPLETED"},{ownershipConflict:true},
    {doNotContact:true},{trials:{[channel]:true}},{trials:{replied:true}},{trials:{wrong:true}},
    channel==="whatsapp"?{whatsappDeclined:true}:{linkedin:"https://www.linkedin.com/in/someone-else"}])assert.throws(()=>read(ask,{...task,...patch}));
 }
 assert.throws(()=>h.startHandoffInput.parse({...input,draft:"Private sales brief · test"}));
 assert.throws(()=>h.startHandoffInput.parse({...input,draft:"a".repeat(5001)}));
 assert.throws(()=>h.recoverInput.parse({...input,action:"recover",receipt:"bad"}));
 delete process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
 const live=h.issueForReview("marita",false,task,{...input,draft:text},epoch);
 assert.ok(live.handoff&&!live.receipt&&!JSON.stringify(live).includes(text));
 assert.deepEqual(beginHandoff("marita",false,task,input,epoch),h.issueForReview("marita",false,task,input,epoch));
});

test("a private sales handoff cannot be pasted into the confirmed message body",async()=>{
 const {logInput}=await import("../src/lib/workspace-activity.ts");
 const sent={taskId:"11",companyId:"22",contactId:"33",channel:"linkedin",confirm:true};
 assert.equal(logInput.safeParse({...sent,body:"Thanks again"}).success,true);
 for(const label of ["Private sales brief", "rep LABEL •", "Interest, fit and attendance are unconfirmed"]){
  assert.equal(logInput.safeParse({...sent,body:"Note for internal use. "+label}).success,false);
 }
});
