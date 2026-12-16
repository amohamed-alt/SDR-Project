import type {WorkspaceCandidate,WorkspaceTasksResponse} from "./workspace-task-types.ts";

export type NumberOwner="marita"|"daniel";
export const isNumberOwner=(key:string):key is NumberOwner=>key==="marita"||key==="daniel";
export const phoneKey=(phone:string)=>(phone||"").replace(/\D/g,"").replace(/^00/,"");
// One definition for the morning count and the read-only daily breakdown.
// Task assembly has already normalized the phone with maqsamPhone().
export function callableNumber(row:Pick<WorkspaceTasksResponse["tasks"][number],"phone"|"type"|"doNotContact"|"ownershipConflict"|"trials"|"workspaceChannels">){
  return !row.doNotContact&&!row.workspaceChannels?.call&&!row.ownershipConflict&&!row.trials?.wrong&&!row.trials?.exhausted&&!row.trials?.replied&&
    (!row.type||row.type==="CALL")?phoneKey(row.phone):"";
}
export type Coverage={numbers:Set<string>;companies:Set<string>;byOwner:Record<NumberOwner,{open:number;callable:number}>};

export async function phoneCoverage(page:(owner:NumberOwner,after?:string)=>Promise<WorkspaceTasksResponse>):Promise<Coverage>{
  const numbers=new Set<string>(),companies=new Set<string>();
  const byOwner={} as Coverage["byOwner"];
  for(const owner of ["marita","daniel"] as const){
    const ids=new Set<string>(),callable=new Set<string>(),cursors=new Set<string>();
    let after:string|undefined,total:number|undefined;
    do{
      const result=await page(owner,after);
      if(result.owner!==owner||!Number.isInteger(result.total)||result.total<0||result.total>500||
        total!==undefined&&total!==result.total)throw Error("Recheck today's tasks");
      total=result.total;
      for(const row of result.tasks){
        if(row.owner!==owner||!row.id||ids.has(row.id))throw Error("Task changed");
        ids.add(row.id);
        if(row.companyId)companies.add(row.companyId);
        const number=phoneKey(row.phone);
        if(!number)continue;
        numbers.add(number);
        if(callableNumber(row))callable.add(number);
      }
      after=result.after||undefined;
      if(after){
        if(cursors.has(after)||!/^\d+$/.test(after)||!result.tasks.length)throw Error("Cursor changed");
        cursors.add(after);
      }
    }while(after);
    if(total!==ids.size)throw Error("Incomplete queue");
    byOwner[owner]={open:total,callable:callable.size};
  }
  return {numbers,companies,byOwner};
}

export function newPhones(coverage:Coverage,options:WorkspaceCandidate[]){
  const companies=new Set(coverage.companies),numbers=new Set(coverage.numbers);
  return options.filter(c=>{
    const phone=phoneKey(c.phone);
    if(!c.companyId||!c.contactId||c.doNotContact||c.workspaceChannels?.call||!/^\d{8,15}$/.test(phone)||companies.has(c.companyId)||numbers.has(phone))return false;
    companies.add(c.companyId);numbers.add(phone);
    return true;
  });
}
