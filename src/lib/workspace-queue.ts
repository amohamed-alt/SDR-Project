import type {WorkspaceTask} from "./workspace-task-types.ts";

export function queueLane(t:WorkspaceTask) {
  if(t.kind==="followup")return "followup";
  if(t.managedNew&&t.kind==="new")return "stock";
  return "other";
}

// Only swap managed slots. A rep's own task keeps its place and time.
export function orderQueue(tasks:WorkspaceTask[], now:number){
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
  return {ready:ordered,later};
}
