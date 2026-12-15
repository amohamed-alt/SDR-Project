import type {WorkspaceTask} from "./workspace-task-types.ts";

// The weekly overview counts open tasks, not distinct dialable numbers.
export function projectedLoad(day:{date:string;open:number;calls:number}|undefined,task:Pick<WorkspaceTask,"due"|"type">) {
  if(!day)return null;
  const due=Date.parse(task.due);
  const start=Date.parse(day.date+"T00:00:00+03:00");
  const adds=!(due>=start&&due<start+86400000);
  const open=day.open+Number(adds);
  return {open,calls:day.calls+Number(adds&&task.type==="CALL"),heavy:open>=75,adds};
}

export function queueLane(t:WorkspaceTask) {
  if(t.kind==="followup"||t.manualDue)return "followup";
  if(t.managedNew&&t.kind==="new")return "stock";
  return "other";
}

// Smart ordering changes only the ready view. A due time is not proof of a buyer promise.
export function priorityReason(t:WorkspaceTask){
 if(t.doNotContact||t.ownershipConflict||t.trials?.exhausted||t.trials?.wrong)return "Review required";
 if(t.trials?.replied)return "Reply · review first";
 const callback=/^(?:(?:customer |client )?(?:requested|asked for|asked to) (?:a )?call ?back|call ?back|اتصل بي|طلب (?:الاتصال|معاودة الاتصال))(?=$|[\s.,·])/imu;
 if((t.kind==="followup"||t.manualDue||t.repScheduled)&&[t.subject,t.context].some(s=>callback.test(s||"")))return "Scheduled callback";
 if(t.manualDue||t.repScheduled)return "Rescheduled by rep";
 if(t.kind==="followup"&&(!t.trials?.attempts||t.trials?.connected))return "Follow-up due";
 if(t.recentInbound&&!t.trials?.connected)return "Recent online lead";
 if(t.trials?.attempts&&!t.trials.connected)return "Retry · no connection";
 if(t.verifiedSignal||t.priority==="HIGH")return "Hiring signal or high priority";
 if(t.kind==="new"&&t.phone&&!t.trials?.attempts)return "First call";
 return "Other open work";
}
const ranks=["Scheduled callback","Rescheduled by rep","Follow-up due","Recent online lead","Reply · review first","Retry · no connection","Hiring signal or high priority","First call","Other open work","Review required"];
export function orderQueue(tasks:WorkspaceTask[], now:number,smart=false){
  const sorted=Array.from(new Map(tasks.map(t=>[t.id,t])).values())
    .sort((a,b)=>Date.parse(a.due)-Date.parse(b.due));
  const ready=sorted.filter(t=>queueLane(t)==="stock"||Date.parse(t.due)<=now);
  const later=sorted.filter(t=>queueLane(t)!=="stock"&&!(Date.parse(t.due)<=now));
  const stock=ready.filter(t=>queueLane(t)==="stock");
  let last:WorkspaceTask|undefined;
  const ordered=ready.map(t=>{
    if(queueLane(t)!=="stock")return t;
    const separate=(x:WorkspaceTask)=>!!x.companyId&&x.companyId!==last?.companyId;
    const next=last?stock.findIndex(x=>separate(x)&&x.country&&x.country!==last?.country):-1;
    const different=next<0&&last?stock.findIndex(separate):next;
    last=stock.splice(Math.max(0,different),1)[0];
    return last;
  });
  if(smart)ordered.sort((a,b)=>ranks.indexOf(priorityReason(a))-ranks.indexOf(priorityReason(b)));
  return {ready:ordered,later};
}

// Only tasks from the loaded list are known. Different numbers can belong
// to the same buyer. Never infer identity from a phone or an account alone.
export function relatedTasks(t:WorkspaceTask,tasks:readonly WorkspaceTask[]|undefined,now:number){
 if(!tasks||!t.contactId||!t.companyId||!t.owner)return null;
 const seen=new Set<string>();
 let scheduled="",first=Infinity,emailed=false;
 for(const item of tasks){
   if(!item.id||item.id===t.id||item.owner!==t.owner||item.companyId!==t.companyId||
      item.contactId!==t.contactId||item.status==="COMPLETED"||item.status==="ARCHIVED"||seen.has(item.id))continue;
   seen.add(item.id);
   if(item.trials?.email)emailed=true;
   if(queueLane(item)!=="followup")continue;
   const due=Date.parse(item.due);
   if(due>now&&due<first){scheduled=item.due;first=due}
 }
 return seen.size?{count:seen.size,emailed,scheduled}:null;
}
