import type {WorkspaceTask} from "./workspace-task-types.ts";
import type {ManagerMode} from "./rep-view.ts";
import {channelBlocked} from "./channel-preferences.ts";
import {hasTaskContact} from "./work-contact.ts";

type External="whatsapp"|"linkedin";
export type ReturnTicket={channel:External;receipt:string;expiresAt:number};
export const reviewEvent="sdr:channel-review";
function changed(){
 if(typeof window!=="undefined"&&typeof window.dispatchEvent==="function")window.dispatchEvent(new Event(reviewEvent));
}
const prefix="sdr.channel-review.v1.";
const key=(task:Pick<WorkspaceTask,"id"|"owner">,mode:ManagerMode|undefined,channel:External)=>
 prefix+[mode??"rep",task.owner,task.id,channel].join(".");
const valid=(value:unknown):value is string=>typeof value==="string"&&value.length<=44000&&/^[\w-]{16}\.[\w-]{22}\.[\w-]+$/u.test(value);

// Never write drafts, phone numbers, profile URLs or usable handoff tokens
// to browser storage. A marker alone is enough to warn about an unknown send.
export function keepReview(task:Pick<WorkspaceTask,"id"|"owner">,mode:ManagerMode|undefined,channel:External,expiresAt:number,receipt:unknown){
 if(mode==="simulate")return false;
 try{
  const sealed=valid(receipt)?receipt:"";
  const k=key(task,mode,channel);
  const entry=JSON.stringify({expiresAt,receipt:sealed});
  sessionStorage.setItem(k,entry);
  changed();
  if(sealed)window.setTimeout(()=>{
    try{
      const current=sessionStorage.getItem(k);
      if(current===entry){sessionStorage.setItem(k,JSON.stringify({expiresAt:0,receipt:""}));changed()}
    }catch{/* Storage is optional. */}
  },Math.max(0,Math.min(1800000,expiresAt-Date.now())));
  return !!sealed;
 }catch{return false}
}
export function clearReview(task:Pick<WorkspaceTask,"id"|"owner">,mode:ManagerMode|undefined,channel:External){
 if(mode==="simulate")return;
 try{sessionStorage.removeItem(key(task,mode,channel));changed()}catch{/* Unavailable storage. */}
}
export function clearTabReviews(){
 try{
   for(let i=sessionStorage.length-1;i>=0;i--){
     const k=sessionStorage.key(i);
     if(k?.startsWith(prefix))sessionStorage.removeItem(k);
   }
   changed();
 }catch{/* Storage is optional. */}
}
export function tabReviews(task:WorkspaceTask,mode:ManagerMode|undefined,now=Date.now()){
 try{return readReviews(task,mode,now)}catch{return []}
}
function readReviews(task:WorkspaceTask,mode:ManagerMode|undefined,now:number){
 const result:ReturnTicket[]=[];
 if(mode==="simulate"||typeof window==="undefined"||task.doNotContact||task.ownershipConflict||task.trials?.wrong||task.trials?.exhausted)return result;
 for(const channel of ["whatsapp","linkedin"] as const){
  if(task.trials?.[channel]||channelBlocked(task,channel))continue;
  const saved=sessionStorage.getItem(key(task,mode,channel));
  if(!saved)continue;
  try{
   const {expiresAt,receipt}=JSON.parse(saved);
   if(valid(receipt)&&Number.isFinite(expiresAt)&&expiresAt>now&&expiresAt<=now+30*60_000){
    result.push({channel,expiresAt,receipt});continue;
   }
  }catch{/* A damaged marker must not silently reopen a send. */}
  // Check again once the component mounts, without mutating storage during render.
  result.push({channel,expiresAt:0,receipt:""});
 }
 return result;
}

// This projection never includes a receipt. The original review still
// rechecks the CRM before accepting a log.
export type ReviewHint={id:string;channel:External;expiresAt:number};
export function reviewList(tasks:readonly WorkspaceTask[],owner:WorkspaceTask["owner"],mode?:ManagerMode,now=Date.now()){
 const items:ReviewHint[]=[];
 if(mode==="simulate"||typeof window==="undefined")return {items,available:false};
 const scope=prefix+[mode??"rep",owner,""].join(".");
 const ids=new Set<string>();
 try{
  const store=sessionStorage;
  for(let i=0;i<store.length;i++){
   const name=store.key(i);
   if(!name?.startsWith(scope))continue;
   const found=/^([1-9]\d{0,19})\.(?:whatsapp|linkedin)$/.exec(name.slice(scope.length));
   if(found)ids.add(found[1]);
  }
  for(const task of tasks){
   if(!ids.size)break;
   if(task.owner!==owner||!ids.delete(task.id)||!hasTaskContact(task)||
    task.workspaceStop||!["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(task.status)||
    task.type==="TODO"&&/^Follow-up · (Wrong number|All trials) ·/i.test(task.subject))continue;
   for(const {channel,expiresAt} of readReviews(task,mode,now))items.push({id:task.id,channel,expiresAt});
  }
 }catch{return {items,available:false}}
 items.sort((a,b)=>(a.expiresAt||Number.MAX_SAFE_INTEGER)-(b.expiresAt||Number.MAX_SAFE_INTEGER));
 return {items,available:true};
}
