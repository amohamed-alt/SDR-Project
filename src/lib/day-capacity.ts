import {FollowupTaskError} from './rm-task-journal.ts'
import {SDR_OWNERS,type SdrKey} from './sdr-owners.ts'

const pending=new Set<string>()
export const dayKey=(ms:number)=>new Date(ms+10800000).toISOString().slice(0,10)

export async function reserveDay<T>(crm:Pick<typeof import('./hubspot.ts'),'searchWorkspacePage'>,
 owner:SdrKey,due:string,previous:string,run:()=>Promise<T>,slots=1):Promise<T>{
 const limit=100
 if(!Number.isFinite(Date.parse(due)))throw new FollowupTaskError("Invalid date.",400)
 const day=dayKey(Date.parse(due))
 if(day<=dayKey(Date.now()) || (previous && Number.isFinite(Date.parse(previous)) && day===dayKey(Date.parse(previous))))return run()
 const key=owner+'/'+day
 if(pending.has(key))throw new FollowupTaskError('Another task is being scheduled for this day. Retry shortly.')
 pending.add(key)
 try{
  const start=Date.parse(day+'T00:00:00+03:00')
  const result=await crm.searchWorkspacePage('tasks',['hs_object_id'],[
   {propertyName:'hubspot_owner_id',operator:'EQ',value:SDR_OWNERS[owner].ownerId},
   {propertyName:'hs_task_status',operator:'IN',values:['NOT_STARTED','IN_PROGRESS','WAITING','DEFERRED']},
   {propertyName:'hs_timestamp',operator:'BETWEEN',value:String(start),highValue:String(start+86400000-1)}
  ],'hs_object_id',200)
  if(!Number.isSafeInteger(result.total)||result.total<0)throw new FollowupTaskError('Could not verify daily capacity.')
  if(result.total+slots>limit)throw new FollowupTaskError(day+' has insufficient room (limit '+limit+' tasks). Choose another day.')
  const value=await run()
  return value
 }finally{pending.delete(key)}
}
