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
