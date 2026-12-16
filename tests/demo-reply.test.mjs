import assert from "node:assert/strict";
import {test} from "node:test";
import {withSender} from "../src/lib/outreach-copy.ts";
import {demoReview,demoReply} from "../src/lib/demo-reply.ts";

const now=Date.parse("2026-12-15T08:00:00Z"),day=86400000;
const make=(owner="daniel",age=200000)=>({
 id:"55",contactId:"33",companyId:"99",owner,taskId:"55",kind:"new",
 firstName:"Saud",country:"KSA",form:{kind:"demo",product:owner==="daniel"?"Evalufy":"Talentera",at:new Date(now-age).toISOString()},
 email:"name@example.invalid",phone:"+966500000000",whatsappOptIn:true,emailOptOut:false,doNotContact:false,
});
const first=make();
const review=(lead=first,more={})=>demoReview(lead,lead.owner,{complete:true,repeat:false,checkedAt:now,...more});
const reply=(task=first,evidence=review(),when=now,channel="email")=>demoReply(task,evidence,when,"en",channel);

test("a recent online form is a reply prompt only after a complete, matching, untouched review",()=>{
 assert.ok(reply()?.email);
 for(const extra of [{repeat:true},{complete:false},{checkedAt:NaN}])assert.equal(demoReply(first,review(first,extra),now,"en","email"),undefined);
 for(const patch of [
  {form:undefined},{form:{...first.form,kind:"other"}},{form:{...first.form,product:"Talentera"}},
  {form:{...first.form,product:undefined}},{contactId:""},{taskId:""},{companyId:""},
  {attention:["incoming"]},{attention:["unverified"]},{priorAttempts:2},{doNotContact:true}
 ])assert.equal(demoReply(first,review({...first,...patch}),now,"en","email"),undefined);
 for(const patch of [{id:"1"},{companyId:"9"},{contactId:"9"},{owner:"marita"},{form:make("daniel",8000).form},
   {trials:{attempts:1}},{trials:{email:true}},{trials:{connected:true}},{trials:{replied:true}},{repScheduled:true},
   {manualDue:true},{kind:"followup"},{ownershipConflict:true},{workspaceStop:{}},{doNotContact:true}]){
  assert.equal(reply({...first,...patch}),undefined,JSON.stringify(patch));
 }
 for(const age of [-1,8*day]){const t=make("marita",age);assert.equal(reply(t,review(t)),undefined)}
 for(const when of [now-100,now+16*60000,NaN])assert.equal(reply(first,review(),when),undefined);
});

test("channel checks survive the handoff even if either view is later edited or stopped",()=>{
 for(const [channel,patches] of [["email",[{email:""},{emailOptOut:true},{workspaceChannels:{email:{}}}]],
  ["whatsapp",[{phone:""},{whatsappOptIn:false},{whatsappDeclined:true},{workspaceChannels:{whatsapp:{}}}]]]){
  for(const patch of patches){
   assert.equal(reply({...first,...patch},review(),now,channel),undefined);
   assert.equal(reply(first,review({...first,...patch}),now,channel),undefined);
  }
 }
});

test("seller and language stay aligned, a late response checks relevance, and no made-up time is offered",()=>{
 const end=new Set();
 for(const owner of ["marita","daniel"])for(const age of [1,6*day])for(const country of ["Egypt","KSA","Qatar","UAE","Other"]){
  const task={...make(owner,age),country};
  const brand=owner==="daniel"?"Evalufy":"Talentera";
  for(const lang of ["ar","en"])for(const channel of ["email","whatsapp"]){
   const draft=demoReply(task,review(task),now,lang,channel);
   const message=draft[channel];
   assert.equal(message.match(/[?؟]/gu)?.length,1);
   assert.doesNotMatch(message,/:[0-9]|booked|scheduled|confirmed|حجزنا|تابعت|موعدنا|@|https?:|example.invalid|99/i);
   if(lang==="ar"){
    assert.doesNotMatch(message,/[a-z]/i);
    assert.match(message,/سعود/);assert.match(message,owner==="daniel"?/دانيال من إيفاليوفاي|دانيال\nإيفاليوفاي/:/ماريتا من تالنتيرا|ماريتا\nتالنتيرا/);
    if(age===1&&owner==="marita"&&channel==="whatsapp")end.add(message.split(". ").at(-1));
   }else{
    assert.match(message,/Saud/);
    assert.ok(message.includes(brand));
    assert.doesNotMatch(message,/[\u0600-\u06ff]/);
    assert.match(message,owner==="daniel"?/refund/:/interview/);
    if(age>day)assert.match(message,/still/);else assert.match(message,/when|what time/i);
   }
   if(channel==="email"){
    assert.ok(draft.subject.length<=64);
    const delegated=withSender({email:draft.email,whatsapp:"",call:"",linkedin:"",subject:draft.subject},owner,lang,"abdullah");
    assert.match(delegated.email,lang==="ar"?/عبدالله/:/Abdullah/);
   }
  }
 }
 assert.ok(end.size>=3);
});
