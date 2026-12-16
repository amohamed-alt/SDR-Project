import type {WorkspaceTask} from "./workspace-task-types.ts";
import {priorityReason,queueLane} from "./workspace-queue.ts";
import {callableNumber,phoneKey} from "./workspace-numbers.ts";

// Counts are scoped to the loaded, open tasks for one list. Only task IDs
// leave this function. A shared phone can never merge two CRM contacts.
type Notice="Callback later"|"Review shared number"|"Review reply"|"Already in call list"|"Also on this contact"|"Skipped this session"|"Review earlier attempt"|"Handled this session";
type Handled=Pick<WorkspaceTask,"contactId"|"phone">;
export function queueCapacity(ready:WorkspaceTask[],later:WorkspaceTask[],deferred:ReadonlySet<string>,now:number,history:readonly Handled[]=[]) {
 const handledPeople=new Set(history.map(t=>t.contactId).filter(Boolean));
 const handledNumbers=new Set(history.map(t=>phoneKey(t.phone)).filter(Boolean));
 const numbers=new Set<string>(),future=new Set<string>(),futureNumbers=new Set<string>();
 const avoidPeople=new Set<string>(),avoidNumbers=new Set<string>(),pausedPeople=new Set<string>();
 const skipPeople=new Set<string>(),skipNumbers=new Set<string>(),pauseKeys=new Set<string>();
 const queue=new Set<string>(),replies=new Set<string>(),callbacks=new Set<string>();
 const status=new Map<string,Notice>();
 const tasks=[...ready,...later];
 for(const t of tasks){
   const n=phoneKey(t.phone);
   if(callableNumber(t))numbers.add(n);
   if(t.doNotContact||t.workspaceChannels?.call||t.ownershipConflict||t.trials?.wrong||t.trials?.exhausted||t.trials?.replied){
     if(t.contactId)avoidPeople.add(t.contactId);
     if(n)avoidNumbers.add(n);
   }
   if(t.trials?.replied&&t.contactId)pausedPeople.add(t.contactId);
   if(queueLane(t)==="followup"&&Date.parse(t.due)>now){
     if(t.contactId)future.add(t.contactId);
     if(n)futureNumbers.add(n);
   }
   if(deferred.has(t.id)){
     if(t.contactId)skipPeople.add(t.contactId);
     if(n)skipNumbers.add(n);
   }
 }
 const seenPeople=new Set<string>(),seenNumbers=new Set<string>();
 let handled=0,duplicates=0,repeats=0,reserved=0,skipped=0,missing=0,paused=0,review=0,other=0;
 for(const t of ready){
   const n=callableNumber(t),id=t.id,person=t.contactId;
   if(t.doNotContact||t.ownershipConflict||t.trials?.wrong||t.trials?.exhausted){review++;continue;}
   if(t.trials?.replied){
     const key=person&&t.companyId?person+"-"+t.companyId:id;
     if(!pauseKeys.has(key)&&!deferred.has(id)){replies.add(id);pauseKeys.add(key);}
     paused++;continue;
   }
   if(t.type&&t.type!=="CALL"){other++;continue;}
   if(t.workspaceChannels?.call){review++;continue;}
   if(!n){missing++;continue;}
   if(deferred.has(id)||skipNumbers.has(n)||skipPeople.has(person)){skipped++;status.set(id,"Skipped this session");continue;}
   if(!person||avoidPeople.has(person)||avoidNumbers.has(n)){
     reserved++;status.set(id,pausedPeople.has(person)?"Review reply":avoidPeople.has(person)?"Review earlier attempt":"Review shared number");continue;
   }
   const callback=priorityReason(t)==="Scheduled callback";
   if(!callback&&(handledPeople.has(person)||handledNumbers.has(n))){
     handled++;status.set(id,"Handled this session");continue;
   }
   if(!callback&&(future.has(person)||futureNumbers.has(n))){
     reserved++;status.set(id,future.has(person)?"Callback later":"Review shared number");continue;
   }
   if(seenNumbers.has(n)){duplicates++;status.set(id,"Already in call list");continue;}
   if(seenPeople.has(person)){repeats++;status.set(id,"Also on this contact");continue;}
   seenPeople.add(person);seenNumbers.add(n);queue.add(id);
   if(callback)callbacks.add(id);
 }
 // Partition morning-eligible numbers once. A later time is a scheduled
 // task, never evidence of a promise or permission to call.
 const timedNumbers=new Set<string>();
 let nextTimed:number|undefined;
 for(const t of later){
   const n=callableNumber(t),person=t.contactId,due=Date.parse(t.due);
   if(!n||!person||!Number.isFinite(due)||due<=now||seenNumbers.has(n)||
      avoidPeople.has(person)||avoidNumbers.has(n)||skipPeople.has(person)||skipNumbers.has(n))continue;
   if(priorityReason(t)!=="Scheduled callback"&&
      (handledPeople.has(person)||handledNumbers.has(n)||seenPeople.has(person)))continue;
   timedNumbers.add(n);
   if(nextTimed===undefined||due<nextTimed)nextTimed=due;
 }
 const held=numbers.size-queue.size-timedNumbers.size;
 return {total:tasks.length,numbers:numbers.size,now:queue.size,timed:timedNumbers.size,held,nextTimed,
    handled,duplicates,repeats,reserved,skipped,missing,paused,review,other,
    later:later.length,callbacks:callbacks.size,queue,replies,status};
}
export const numberStatus=(capacity:ReturnType<typeof queueCapacity>,id:string)=>capacity.status.get(id);

// A shared switchboard warrants a check, never a merge or an automatic opt-out.
export function sharedNumber(task:WorkspaceTask,loaded:readonly WorkspaceTask[]|undefined){
 const key=phoneKey(task.phone);
 return !!(key&&loaded?.some(other=>other.id!==task.id&&other.owner===task.owner&&other.status!=="COMPLETED"&&
   other.contactId!==task.contactId&&phoneKey(other.phone)===key));
}
