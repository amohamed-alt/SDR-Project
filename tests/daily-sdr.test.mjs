import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { questionBudget,reserveQuestion,dayStats } from "../src/lib/ask-talentera.ts";
import { getTrials,recordTrial } from "../src/lib/workspace-trials.ts";
import { suggestedStep } from "../src/lib/trial-sequence.ts";

async function setup(t) {
 const dir=await mkdtemp(join(tmpdir(),"sdr-test-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}
test("Ask Talentera limits concurrent questions independently per principal and Riyadh day",async t=>{
 const root=await setup(t), prev=process.env.SDR_WORKSPACE_DIR;
 process.env.SDR_WORKSPACE_DIR=root;
 t.after(()=>{if(prev===undefined)delete process.env.SDR_WORKSPACE_DIR;else process.env.SDR_WORKSPACE_DIR=prev});
 const day="2026-12-14";
 const results=await Promise.all(Array.from({length:18},()=>reserveQuestion("manager",day)));
 assert.equal(results.filter(Boolean).length,5);
 assert.equal((await questionBudget("manager",day)).remaining,0);
 assert.equal((await questionBudget("daniel",day)).remaining,5);
 assert.equal((await questionBudget("manager","2026-12-15")).remaining,5);
 assert.equal(dayStats(undefined,75),null);
 assert.equal(dayStats({calls:45,connected:9},75).connectionPercent,20);
 assert.equal(dayStats({calls:45,connected:9},75).callsLeft,30);
});
test("CRM activity evidence survives reload and does not leak across tasks, numbers or reps",async t=>{
 const dir=await setup(t);
 const task={owner:"marita",id:"10",companyId:"20",contactId:"30",phone:"555"};
 const state=()=>getTrials(task,dir);
 let clock=0;
 const add=(kind,id)=>recordTrial(task,{id,kind,at:++clock},dir);
 assert.equal(suggestedStep(await state()),"call");
 await Promise.all([add("no_answer","1"),add("no_answer","1")]);
 assert.equal((await state()).attempts,1);
 assert.equal(suggestedStep(await state()),"email");
 await add("email","1");
 assert.equal(suggestedStep(await state()),"whatsapp");
 await add("whatsapp","2");
 assert.equal(suggestedStep(await state()),"call");
 await add("busy","3");
 assert.equal(suggestedStep(await state()),"linkedin");
 await add("linkedin","4");
 assert.equal(suggestedStep(await state()),"call");
 assert.equal((await state()).exhausted,false);
 await add("voicemail","5");
 assert.equal((await state()).exhausted,true);
 for(const patch of [{id:"11"},{phone:"556"},{owner:"daniel"},{companyId:"21"},{contactId:"31"}])
  assert.equal((await getTrials({...task,...patch},dir)).attempts,0);
 await add("reply","6");
 assert.equal((await state()).exhausted,false);
 await add("resume","7");
 assert.equal((await state()).exhausted,true);
 await add("connected","8");
 assert.equal((await state()).exhausted,false);
 assert.equal(suggestedStep(await state()),null);
});
test("wrong number immediately stops the sequence",async t=>{
 const dir=await setup(t);
 const task={owner:"daniel",id:"1",companyId:"2",contactId:"3",phone:"111"};
 await recordTrial(task,{id:"2",at:1,kind:"wrong_number"},dir);
 const state=await getTrials(task,dir);
 assert.equal(state.wrong,true);
 assert.equal(state.attempts,0);
 assert.equal(suggestedStep(state),null);
});

test("a reply pauses all the rep's linked tasks for this person and company without transferring attempts or channel receipts",async t=>{
 const dir=await setup(t);
 const task={owner:"marita",id:"10",companyId:"20",contactId:"30",phone:"555",type:"EMAIL"};
 const sibling={...task,id:"11",phone:"556",type:"CALL"};
 await recordTrial(task,{id:"1",kind:"email",at:100},dir);
 await recordTrial(sibling,{id:"2",kind:"no_answer",at:110},dir);
 await recordTrial(task,{id:"3",kind:"reply",at:120},dir);
 const reply=await getTrials(sibling,dir);
 assert.equal(reply.replied,true);
 assert.equal(reply.replyAt,120);
 assert.equal(reply.email,false);
 assert.equal(reply.attempts,1);
 assert.equal((await getTrials(task,dir)).attempts,0);
 for(const patch of [{companyId:"21"},{contactId:"31"},{owner:"daniel"}])
  assert.equal((await getTrials({...sibling,...patch},dir)).replied,false);
 await recordTrial(sibling,{id:"4",kind:"resume",at:135},dir);
 assert.equal((await getTrials(task,dir)).replied,false);
 await recordTrial(task,{id:"5",kind:"reply",at:135},dir);
 assert.equal((await getTrials(sibling,dir)).replied,true,"a simultaneous reply wins");
});
test("a queue reflects only a sibling pause or resume without overwriting its follow-up time, ownership or call history",async ()=>{
 const {summarizeTrials,reflectTrials}=await import("../src/lib/trial-sequence.ts");
 const task={owner:"daniel",id:"10",companyId:"20",contactId:"30",phone:"555",type:"EMAIL"};
 const other={...task,id:"11",due:"fixed",trials:summarizeTrials(Array.from({length:3},(_,at)=>({kind:"busy",at})))};
 const separate={...task,id:"12",owner:"marita"};
 const paused=reflectTrials([task,other,separate],task,summarizeTrials([{kind:"reply",at:120}]));
 assert.equal(paused[1].trials.replyAt,120);
 assert.equal(paused[1].trials.attempts,3);
 assert.equal(paused[1].trials.exhausted,false);
 assert.equal(paused[1].due,"fixed");
 assert.equal(paused[2],separate);
 const open=reflectTrials(paused,paused[0],summarizeTrials([{kind:"resume",at:125}]));
 assert.equal(open[1].trials.replied,false);
 assert.equal(open[1].trials.exhausted,true);
 assert.equal(open[1].due,"fixed");
});
