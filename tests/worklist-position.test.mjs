import test from "node:test";
import assert from "node:assert/strict";
import {worklistPosition,byTaskDue} from "../src/lib/worklist-position.ts";

const r=(id,due="2026-12-16T09:00:00.000Z")=>({id:String(id),due});
test("same dates use numeric IDs and an earlier arrival never changes the pinned card",()=>{
 const ordered=[r("103"),r("9007199254740995"),r("42"),r("9007199254740994"),r("102"),r("104",""),r("900","2026-12-16T08:55:00Z")].sort(byTaskDue);
 assert.deepEqual(ordered.map(x=>x.id),["900","42","102","103","9007199254740994","9007199254740995","104"]);
 const x=worklistPosition(ordered,"102",new Set(["42","102"]),"ready");
 assert.deepEqual([x.position,x.above,x.unopened,x.next?.id,x.label],[3,1,5,"103","Next task"]);
});
test("worklist navigation can tell a late match, a deliberate restart and a partial scan apart",()=>{
 const initial=[r(12),r(15)];
 const seen=new Set(["12","15","91"]);
 const cases=[
   [initial,"loading",undefined,"Next task",0,0],
   [initial,"error",undefined,"Next task",0,0],
   [initial,"ready","12","Back to first",0,0],
   [[r(25),...initial],"ready","25","Open earlier task",1,1],
   [[r(25),...initial],"loading","25","Open earlier task",1,1],
   [[r(25),...initial,r(30)],"ready","30","Next task",1,2],
   [[r(15)],"ready",undefined,"Next task",0,0],
 ];
 for(const [rows,scan,next,label,above,unopened] of cases){
   const x=worklistPosition(rows,"15",seen,scan);
   assert.deepEqual([x.next?.id,x.label,x.above,x.unopened],[next,label,above,unopened]);
 }
 assert.deepEqual([...seen],["12","15","91"]);
 for(const id of ["999",""]){
  const none=worklistPosition(initial,id,new Set(),"loading");
  assert.equal(none.position,0);assert.equal(none.next,undefined);
 }
});
test("seven open records at a page boundary remain reachable when one closes and later IDs have earlier due times",()=>{
 const done=new Set(["101"]);
 const first=[r(101),r(102),r(103)].filter(t=>!done.has(t.id));
 const second=[r(104),r(105),r(106,"2026-12-16T08:40:00.000Z"),r(107)];
 const opened=new Set(["101","102","103"]);
 let at="103";
 const rows=[...first,...second].sort(byTaskDue);
 const walk=[];
 for(let n=0;n<4;n++){
  const step=worklistPosition(rows,at,opened,"ready");
  at=step.next.id;walk.push(at);opened.add(at);
 }
 assert.deepEqual(walk,["104","105","107","106"]);
 assert.equal(worklistPosition(rows,at,opened,"ready").unopened,0);
});
