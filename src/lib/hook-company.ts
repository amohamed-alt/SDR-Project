// Aggregate only confirmed workspace sends. The key came from the company on
// the task when sent. A past contact's present employer is never consulted.
const day=86_400_000;
export type Coverage="single"|"overlap"|"incomplete"|"unknown";
export type SendStamp={at:number;firm?:string};
export type CompanySummary=Record<Coverage,number>&{known:number};
export function emptyCompany():CompanySummary{
 return {known:0,single:0,overlap:0,incomplete:0,unknown:0};
}

function lowerBound(times:number[],at:number){
 let lo=0,hi=times.length;
 while(lo<hi){
   const mid=Math.floor((lo+hi)/2);
   if(times[mid]<at)lo=mid+1;else hi=mid;
 }
 return lo;
}
const firmKnown=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);

// Build before applying a report filter. A different rep, a different channel
// or a newer send outside the mature cohort can be the overlapping activity.
// Only the two relevant time bounds and the next same-company record matter.
export function companyWindows(rows:readonly SendStamp[],now:number){
 const companies=new Map<string,number[]>(),unknown:number[]=[];
 let start=Infinity;
 for(const r of rows){
   if(!Number.isFinite(r.at)||r.at>now)continue;
   if(firmKnown(r.firm))start=Math.min(start,r.at);
   if(r.at<now-60*day)continue;
   if(!firmKnown(r.firm)){unknown.push(r.at);continue}
   const dates=companies.get(r.firm)??[];
   dates.push(r.at);companies.set(r.firm,dates);
 }
 const byTime=(a:number,b:number)=>a-b;
 unknown.sort(byTime);
 for(const dates of companies.values())dates.sort(byTime);
 return (row:SendStamp):Coverage=>{
   if(!firmKnown(row.firm)||!Number.isFinite(row.at)||row.at>now||row.at<now-30*day)return "unknown";
   const times=companies.get(row.firm);
   if(!times)return "unknown";
   const from=row.at-30*day,through=row.at+14*day;
   const first=lowerBound(times,from);
   // The included row itself is one of the matches. Two timestamps, even
   // equal ones, mean two distinct, idempotently recorded sends.
   if(times[first+1]<=through)return "overlap";
   if(times[first]!==row.at||unknown[lowerBound(unknown,from)]<=through)return "unknown";
   if(through>now||start>from)return "incomplete";
   return "single";
 };
}
