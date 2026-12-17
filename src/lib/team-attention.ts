import type {WorkspaceTask, WorkspaceTasksResponse} from "./workspace-task-types.ts";
import {callableNumber,phoneKey,phoneCoverage,type NumberOwner} from "./workspace-numbers.ts";
import {priorityReason} from "./workspace-queue.ts";

const owners=["marita","daniel"] as const;
export async function checkTeamQueues(read:(owner:NumberOwner,after?:string)=>Promise<WorkspaceTasksResponse>,now=Date.now()){
  const tasks:Record<NumberOwner,WorkspaceTask[]>={marita:[],daniel:[]};
  // Reject drifting totals and duplicate pages before drawing any conclusions.
  await phoneCoverage(async(owner,after)=>{
    const page=await read(owner,after);
    tasks[owner].push(...page.tasks);
    return page;
  });
  const companies=(owner:NumberOwner)=>new Set(tasks[owner].map(t=>t.companyId).filter(Boolean));
  const numbers=(owner:NumberOwner)=>new Set(tasks[owner].map(t=>phoneKey(t.phone)).filter(Boolean));
  const cards=owners.map(owner=>{
    const other=owner==="marita"?"daniel":"marita";
    const held=companies(other),phones=numbers(other);
    const callable=new Set<string>();
    const counters={conflicts:0,callbacks:0,replies:0,receipts:0,recovery:0,missing:0};
    const issues:{id:string;name:string;reason:string;priority:number;due:number}[]=[];
    for(const t of tasks[owner]){
      const trials=t.trials;
      const add=(key:keyof typeof counters,reason:string,priority:number)=>{
        counters[key]++;
        issues.push({id:t.id,name:t.company||t.firstName||"Unnamed task",reason,priority,due:Date.parse(t.due)||0});
      };
      const shared=held.has(t.companyId)||phones.has(phoneKey(t.phone));
      if(shared||t.ownershipConflict){
        add("conflicts",shared?"Shared company or number · check owner":"Ownership conflict",0);
        continue;
      }
      const phone=callableNumber(t);
      if(phone&&/^\d{8,15}$/.test(phone))callable.add(phone);
      if(t.mailReceipt&&t.mailReceipt!=="logged")add("receipts","Check Gmail receipt before retrying",1);
      if(t.doNotContact||t.workspaceStop)continue;
      if(trials?.replied)add("replies","Review a reply before continuing",1);
      else if(trials?.wrong||trials?.exhausted)add("recovery",trials.wrong?"Wrong number · review alternatives":"Attempts finished · review another contact",3);
      else if(!t.workspaceChannels?.call&&t.type==="CALL"){
        if(!/^\d{8,15}$/.test(phone))add("missing","No usable phone number",4);
        if(priorityReason(t)==="Scheduled callback"&&Date.parse(t.due)<now)add("callbacks","Promised callback is due",2);
      }
    }
    issues.sort((a,b)=>a.priority-b.priority||a.due-b.due);
    return {owner,open:tasks[owner].length,callable:callable.size,counters,issues};
  });
  return {cards,checkedAt:now};
}
export type TeamQueues=Awaited<ReturnType<typeof checkTeamQueues>>;
