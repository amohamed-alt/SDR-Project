import test from "node:test";
import assert from "node:assert/strict";
import {isNumberOwner,newPhones,phoneCoverage,phoneKey} from "../src/lib/workspace-numbers.ts";

const row=(owner,id,phone,extra={})=>({
  id,owner,contactId:"1"+id,companyId:"2"+id,phone,doNotContact:false,ownershipConflict:false,...extra,
});
const page=(owner,tasks=[],total=tasks.length,after=null)=>({owner,tasks,total,after});

test("phone keys normalize international formatting and only the two sales reps share coverage",()=>{
  assert.equal(phoneKey("00 966 (50) 000-0001"),phoneKey("+966500000001"));
  assert.equal(phoneKey(undefined),"");
  assert.equal(phoneKey("0012025550100"),"12025550100");
  for(const key of ["marita","daniel"])assert.equal(isNumberOwner(key),true);
  for(const key of ["","manager","ursula","zein"])assert.equal(isNumberOwner(key),false);
});

test("coverage reads all pages per rep, counts distinct callable numbers and reserves even suppressed records",async()=>{
  const calls=[];
  const data=await phoneCoverage(async(owner,after)=>{
    calls.push([owner,after]);
    if(owner==="marita")return after
      ? page(owner,[row(owner,"3","00 966 500 000 001"),row(owner,"4","",{kind:"followup"})],4)
      : page(owner,[row(owner,"1","+966500000001"),row(owner,"2","+966500000002",{doNotContact:true})],4,"2");
    return after
      ? page(owner,[row(owner,"6","+971500000006",{ownershipConflict:true})],2)
      : page(owner,[row(owner,"5","+971500000005")],2,"1");
  });
  assert.deepEqual(calls,[["marita",undefined],["marita","2"],["daniel",undefined],["daniel","1"]]);
  assert.deepEqual(data.byOwner,{marita:{open:4,callable:1},daniel:{open:2,callable:1}});
  assert.deepEqual(data.companies,new Set(["21","22","23","24","25","26"]));
  assert.deepEqual(data.numbers,new Set(["966500000001","966500000002","971500000005","971500000006"]));
  const fresh=row("daniel","12","+971500000012");
  assert.deepEqual(newPhones(data,[
    row("daniel","7","00966500000001"),row("daniel","8","+966500000002"),
    row("daniel","9","+971500000006"),row("daniel","10","+971500000010",{companyId:"24"}),
    row("marita","11","00 971 50 000 0005"),fresh,
  ]),[fresh]);
});

test("guarded selections exclude missing IDs, malformed numbers, DNC and repeats without mutating coverage",async()=>{
  const data=await phoneCoverage(async owner=>page(owner));
  const initial=row("marita","1","+966500000001");
  const next=row("marita","2","+966500000002");
  const options=[
    {...initial,companyId:""},{...initial,contactId:""},{...initial,doNotContact:true},
    {...initial,phone:undefined},{...initial,phone:"1234567"},{...initial,phone:"1234567890123456"},
    initial,{...next,companyId:initial.companyId},{...next,phone:"00966500000001"},next,
  ];
  assert.deepEqual(newPhones(data,options),[initial,next]);
  assert.deepEqual(newPhones(data,options),[initial,next]);
  assert.equal(data.numbers.size+data.companies.size,0);
});

test("a partial, repeated or inconsistent page never establishes coverage",async()=>{
  const first=row("marita","1","+966500000001"),second=row("marita","2","+966500000002");
  const start=page("marita",[first],2,"1");
  for(const pages of [
    [page("daniel")],[page("marita",[],-1)],[page("marita",[],1.5)],[page("marita",[],501)],
    [page("marita",[],1,"1")],[page("marita",[first],1,"bad")],[page("marita",[first],2)],
    [page("marita",[{...first,id:""}])],[page("marita",[{...first,owner:"daniel"}])],
    [start,page("marita",[first],2)],[start,page("marita",[second],3)],
    [start,page("marita",[second],2,"1")],[page("marita"),page("daniel",[],1)],
  ]){
    let index=0;
    await assert.rejects(phoneCoverage(async()=>pages[index++]),/queue|changed|Recheck/);
    assert.equal(index,pages.length);
  }
});
