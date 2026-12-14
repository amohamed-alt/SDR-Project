import type { PlanItem, PlanList } from "./workspace-plan-types.ts";
import { oldestDue, KSA, UAE } from "./country-mix.ts";

export type Rep="marita"|"daniel";
export type Inventory={day:string;owner:Rep;today:number;protectedCount:number;items:PlanItem[]};
const markets=[KSA,UAE] as const;
const dayStamp=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Riyadh"});

export async function readInventory(owner:Rep,get:<T>(url:string)=>Promise<T>,progress:(n:number,total:number)=>void):Promise<Inventory>{
  const seen=new Set<string>(),items:PlanItem[]=[];
  let after:string|null=null,day="",protectedCount=0,total=-1;
  do{
    const url="/api/workspace/plan?owner="+owner+"&scope=all"+(after?"&after="+encodeURIComponent(after):"");
    const page:PlanList=await get<PlanList>(url);
    if(page.owner!==owner||day&&day!==page.today||total>=0&&page.total!==total||
      !Number.isInteger(page.protectedCount)||page.protectedCount<0)throw Error("Changed inventory");
    day=page.today;total=page.total;protectedCount+=page.protectedCount;
    for(const row of page.items){
      if(!row.companyId||row.kind!=="new"||seen.has(row.id))throw Error("Unverified stock");
      seen.add(row.id);items.push(row);
    }
    progress(items.length+protectedCount,total);
    if(page.after&&(!/^\d+$/.test(page.after)||Number(page.after)<=Number(after)||Number(page.after)>=10000))throw Error("Invalid cursor");
    after=page.after;
  }while(after);
  if(items.length+protectedCount!==total)throw Error("Incomplete inventory");
  const workload=await get<{total:number;owner:string}>("/api/workspace/tasks?owner="+owner+"&scope=today");
  if(workload.owner!==owner||!Number.isInteger(workload.total)||workload.total<0||workload.total>total)throw Error("Invalid workload");
  return {owner,day,today:workload.total,protectedCount,items};
}

export function compareInventory(a:Inventory,b:Inventory,share:number){
  if(a.day!==b.day||a.owner===b.owner||!Number.isInteger(share)||share<0||share>100)throw Error("Invalid comparison");
  function summarize(data:Inventory){
    const gap=Math.max(0,75-data.today);
    const saudi=Math.round(gap*share/100);
    const companies=new Set(data.items.map(row=>row.companyId));
    const todayCompanies=new Set<string>();
    const pool=new Map<string,PlanItem>();
    for(const row of [...data.items].sort(oldestDue)){
      if(!row.companyId)continue;
      if(row.due&&dayStamp.format(new Date(row.due))===data.day){todayCompanies.add(row.companyId);continue;}
      if(!pool.has(row.companyId)&&(row.country===KSA||row.country===UAE))pool.set(row.companyId,row);
    }
    const byMarket=markets.map((country,i)=>{
      const need=i?gap-saudi:saudi;
      const available=[...pool.values()].filter(row=>row.country===country);
      return {country,need,available:available.length,short:Math.max(0,need-available.length),
        extra:available.slice(need).filter(row=>!todayCompanies.has(row.companyId!))};
    });
    return {...data,gap,companies,byMarket};
  }
  const first=summarize(a),second=summarize(b);
  return [first,second].map((own,i)=>{
    const donor=i?first:second;
    const lines=own.byMarket.map(({country,need,available,short},index)=>{
      const extras=donor.byMarket[index].extra.filter(row=>!own.companies.has(row.companyId));
      return {country,need,available,short,seeds:extras.slice(0,Math.min(10,short)).map(row=>row.id)};
    });
    return {owner:own.owner,today:own.today,gap:own.gap,protectedCount:own.protectedCount,
      managed:own.items.length,companies:own.companies.size,lines,from:donor.owner};
  });
}
