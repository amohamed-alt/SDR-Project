import type {Channel} from "./outreach-copy.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";

export const contactChannels=["call","email","whatsapp","linkedin"] as const satisfies readonly Channel[];
export type ChannelStops=Partial<Record<Channel,{key:string;crmBlocked:boolean}>>;
export type StopKeys=Partial<Record<Channel,string>>;
export const channelName:Record<Channel,string>={call:"Calls",email:"Email",whatsapp:"WhatsApp",linkedin:"LinkedIn"};
type Person=Pick<WorkspaceTask,"doNotContact"|"workspaceChannels"|"ownershipConflict"|"whatsappDeclined"|"emailOptOut">;

// A restriction is not a grant. The normal consent, trial and ownership checks
// for a channel must still run every time someone actually uses it.
export function channelBlocked(task:Partial<Person>,channel:Channel){
 return !!(task.doNotContact||task.ownershipConflict||task.workspaceChannels?.[channel]||
   channel==="email"&&task.emailOptOut||channel==="whatsapp"&&task.whatsappDeclined);
}
export function availableSteps(task:Partial<Person>,steps:readonly Channel[]){
 return steps.filter(k=>!channelBlocked(task,k));
}
export function withChannelStops<T extends Partial<Person> & {whatsappOptIn:boolean}>(task:T,keys:StopKeys):T & {workspaceChannels?:ChannelStops}{
 const current:ChannelStops={...task.workspaceChannels};
 let changed=false;
 for (const channel of contactChannels){
   const key=keys[channel];
   if(!key)continue;
   const crmBlocked=current[channel]?.crmBlocked??
      (channel==="email"?!!task.emailOptOut:channel==="whatsapp"?!!task.whatsappDeclined:false);
   current[channel]={key,crmBlocked};
   changed=true;
 }
 return changed?{...task,workspaceChannels:current,...(current.email?{emailOptOut:true}:{}),
       ...(current.whatsapp?{whatsappDeclined:true,whatsappOptIn:false}:{})}:task;
}

export function reflectChannelStop(rows:WorkspaceTask[],contactId:string,channel:Channel,key:string){
 return rows.map(row=>row.contactId&&row.contactId===contactId?withChannelStops(row,{[channel]:key}):row);
}
