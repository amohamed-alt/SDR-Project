import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readdir,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {canMarkCompanyTransition,copyTrials,getTrials,hasCompanyTransition,markCompanyTransition,openReply,recordTrial,reviewedResume} from "../src/lib/workspace-trials.ts";

const solo={owner:"marita",contactId:"456789",id:"100",phone:"+12025550101",companyId:"",contactOnly:true};
const linked={...solo,companyId:"123456",contactOnly:undefined};

async function setup(t){
  const root=await mkdtemp(join(tmpdir(),"trial-link-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test("only one confirmed company per owner/contact can inherit the old state",async t=>{
  const root=await setup(t);
  await recordTrial(solo,{id:"one",kind:"wrong_number",at:10},root);
  await recordTrial(solo,{id:"two",kind:"reply",at:20},root);
  assert.equal(await markCompanyTransition(solo,root),false);
  assert.equal(await canMarkCompanyTransition(solo,root),false);
  assert.equal(await canMarkCompanyTransition(linked,root),true);
  assert.equal(await hasCompanyTransition(linked,root),false);
  assert.equal((await getTrials(linked,root)).wrong,false);
  assert.equal((await getTrials(linked,root)).replied,false);
  assert.deepEqual(await Promise.all([markCompanyTransition(linked,root),markCompanyTransition(linked,root)]),[true,true]);
  assert.equal(await hasCompanyTransition(linked,root),true);
  assert.equal(await canMarkCompanyTransition(linked,root),true);
  assert.equal(await canMarkCompanyTransition({...linked,companyId:"33"},root),false);
  assert.equal(await markCompanyTransition({...linked,companyId:"33"},root),false);
  assert.equal((await getTrials(linked,root)).wrong,true);
  assert.equal((await getTrials(linked,root)).replied,true);
  for(const patch of [{companyId:"33"},{owner:"daniel"},{contactId:"22"}]){
    const task={...linked,...patch};
    assert.equal(await hasCompanyTransition(task,root),false);
    const state=await getTrials(task,root);
    assert.equal(state.wrong,false);
    assert.equal(state.replied,false);
  }
  const dir=join(root,"company-transitions");
  const [name]=await readdir(dir);
  assert.match(name,/^[a-f0-9]{64}$/);
  const raw=JSON.parse(await readFile(join(dir,name),"utf8"));
  assert.deepEqual(Object.keys(raw),["destination"]);
  assert.match(raw.destination,/^[a-f0-9]{64}$/);
});

test("late receipts, follow-ups and retries preserve exact task-number history once",async t=>{
  const root=await setup(t);
  const attempt={id:"call1",kind:"no_answer",at:100};
  await recordTrial(solo,attempt,root);
  await markCompanyTransition(linked,root);
  await recordTrial(linked,{...attempt,at:110},root);
  await recordTrial(solo,{id:"gmail:1",kind:"email",at:115},root);
  await recordTrial(linked,{id:"call2",kind:"busy",at:120},root);
  const state=await getTrials(linked,root);
  assert.equal(state.attempts,2);
  assert.equal(state.email,true);
  for(const change of [{id:"200"},{phone:"+12025550102"}]){
    const other=await getTrials({...linked,...change},root);
    assert.equal(other.attempts,0);
    assert.equal(other.email,false);
  }
  await copyTrials(linked,"200",root);
  await copyTrials(linked,"200",root);
  assert.deepEqual(await getTrials({...linked,id:"200"},root),state);
});

test("a sibling's reply arriving during a link keeps the pause until each exact review",async t=>{
  const root=await setup(t);
  const other={...linked,id:"101",phone:"+12025550102"};
  await markCompanyTransition(linked,root);
  const first=await openReply(solo,root);
  assert.equal((await getTrials(other,root)).replyAt,first);
  assert.equal(await openReply(other,root),undefined);
  assert.equal(await reviewedResume(other,{reviewedAt:first},"rep",root),true);
  assert.equal((await getTrials(linked,root)).replied,false);
  const starts=await Promise.all([openReply(other,root),openReply(linked,root)]);
  assert.equal(starts.filter(Boolean).length,1);
  const second=starts.find(Boolean);
  assert.ok(second>first);
  assert.equal(await reviewedResume(linked,{reviewedAt:first},"manager",root),false);
  assert.equal((await getTrials(linked,root)).replyAt,second);
  assert.equal(await reviewedResume(linked,{reviewedAt:second},"manager",root),true);
  assert.equal((await getTrials(other,root)).replied,false);
  assert.ok(await openReply(linked,root)>second);
});
