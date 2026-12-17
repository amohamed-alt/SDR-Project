import type { NumberOwner } from "./workspace-numbers.ts";

export type LeadBucket="candidate"|"followup"|"held";
export type LeadRow={id:string; companyId:string; name:string; country:string; bucket:LeadBucket; reason:string};
export type LeadPage={owner:NumberOwner; total:number; after:string|null; rows:LeadRow[]};
export type LeadGroup={id:string; name:string; country:string; seeds:string[]; followups:number; reason:string};
export const inventoryOwners=["marita","daniel"] as const;

// Merge across pages before a company can be selected. One protected task or
// another owner's task locks all other tasks at that company on both sides.
export function summarizeInventory(pages:Record<NumberOwner,LeadRow[]>) {
  const owners=new Map<string,NumberOwner>();
  const shared=new Set<string>();
  for(const owner of inventoryOwners)for(const row of pages[owner]) {
    if(!row.companyId)continue;
    if(owners.has(row.companyId)&&owners.get(row.companyId)!==owner)shared.add(row.companyId);
    owners.set(row.companyId,owner);
  }
  function summarize(owner:NumberOwner) {
    const rows=pages[owner];
    const groups=new Map<string,LeadGroup>();
    let followups=0;
    for(const row of rows) {
      const id=row.companyId||"task-"+row.id;
      const group:LeadGroup=groups.get(id)??{id,name:row.name,country:row.country,seeds:[],followups:0,reason:""};
      group.seeds.push(row.id);
      if(row.bucket==="followup"){group.followups++;followups++;}
      if(row.bucket!=="candidate")group.reason=row.reason||"Protected task";
      if(!row.companyId)group.reason="Unverified company";
      if(shared.has(row.companyId))group.reason="Open tasks with both SDRs";
      groups.set(id,group);
    }
    const all=[...groups.values()];
    const candidates=all.filter(group=>!group.reason);
    const netNew=candidates.reduce((total,group)=>total+group.seeds.length,0);
    return {total:rows.length,followups,candidates,all,netNew,held:rows.length-netNew-followups};
  }
  return {marita:summarize("marita"),daniel:summarize("daniel")};
}

// Reduce the task gap without overshooting parity. A group is indivisible.
// Leave all changes for the signed transfer preview and explicit confirmation.
export function balanceSelection(groups:LeadGroup[],from:number,to:number) {
  const target=Math.floor((from-to)/2);
  if(target<=0)return [];
  // One company stays together. Keep the shortest selection for each attainable
  // sum, so a large account cannot crowd out a closer combination of smaller ones.
  const choices=new Map<number,string[]>([[0,[]]]);
  const seen=new Set<string>();
  let best=0;
  for(const group of [...groups].sort((a,b)=>b.seeds.length-a.seeds.length)){
    const n=group.seeds.length;
    if(!n||group.reason||seen.has(group.id)||n>target)continue;
    seen.add(group.id);
    for(const [count,ids] of [...choices]){
      const next=count+n;
      if(next>target||ids.length>=25||(choices.get(next)?.length??26)<=ids.length+1)continue;
      choices.set(next,[...ids,group.id]);
      best=Math.max(best,next);
    }
    if(best===target)break;
  }
  return choices.get(best)!;
}
