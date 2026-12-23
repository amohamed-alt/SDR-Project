import {withChannelStops,type StopKeys} from "./channel-preferences.ts";
import type { TrialEvent } from "./workspace-trials.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { ReplyEvidence } from "./reply-options.ts";
import {sameTaskContact} from "./work-contact.ts";
export type Trials = ReturnType<typeof summarizeTrials> & {evidence?: ReplyEvidence;evidenceUnavailable?:boolean};
export function summarizeTrials(events:TrialEvent[]){
 const ordered=[...events].sort((a,b)=>a.at-b.at);
 const failed=ordered.filter(e=>["no_answer","busy","voicemail"].includes(e.kind));
 const has=(kind:string)=>ordered.some(e=>e.kind===kind);
 const connections=ordered.filter(e=>e.kind==="connected");
 const connected=connections.length>0;
 const replyAt=ordered.filter(e=>e.kind==="reply").at(-1)?.at;
 const resumed=ordered.filter(e=>e.kind==="resume").at(-1)?.at;
 const replied=replyAt!==undefined&&(resumed===undefined||replyAt>=resumed);
 const wrong=has("wrong_number");
 const attempts=failed.length;
 // Failed attempts drive the cold sequence. A scheduled callback also needs
 // to account for each conversation, including history copied to a new task.
 const lastAttempt=failed.at(-1)?.at??0;
 const history=connected?{callCount:attempts+connections.length,lastCallAt:Math.max(lastAttempt,connections.at(-1)!.at)}:{};
 return {...(replied?{replyAt}:{}),...history,attempts,lastAttempt,connected,replied,wrong,exhausted:attempts>=3&&!connected&&!wrong&&!replied,
  email:has("email"),whatsapp:has("whatsapp"),linkedin:has("linkedin")};
}
export function recordedCalls(trials?:Trials){
 return trials?.callCount??((trials?.attempts??0)+Number(!!trials?.connected));
}
// A pause is shared. The original number, receipts and attempt counters are not.
export function reflectTrials(rows:WorkspaceTask[],active:WorkspaceTask,next:Trials){
 const changed=!!active.trials?.replied!==next.replied||active.trials?.replyAt!==next.replyAt||
   active.trials?.evidence?.revision!==next.evidence?.revision||active.trials?.evidenceUnavailable!==next.evidenceUnavailable;
 return rows.map(row=>{
   if(row.owner!==active.owner)return row;
   if(row.id===active.id)return {...row,trials:next};
   if(!changed||!sameTaskContact(active,row))return row;
   const t=row.trials??summarizeTrials([]);
   return {...row,trials:{...t,replied:next.replied,replyAt:next.replyAt,evidence:next.evidence,evidenceUnavailable:next.evidenceUnavailable,
       exhausted:t.attempts>=3&&!t.connected&&!t.wrong&&!next.replied}};
 });
}
export function suggestedStep(t:Trials) {
 if(t.connected||t.replied||t.wrong||t.exhausted)return null;
 if(t.attempts===1&&!t.email)return "email";
 if(t.attempts===1&&!t.whatsapp)return "whatsapp";
 if(t.attempts===2&&!t.linkedin)return "linkedin";
 return "call";
}

// A confirmed opt-out covers this person, even if they have other phone numbers.
// Caller-supplied identifiers alone cannot lift a hold. Refresh after a lead review.
export function reflectStop(rows:WorkspaceTask[],contactId:string,key:string,channels?:StopKeys){
 if(channels)return rows.map(row=>row.contactId&&row.contactId===contactId?withChannelStops(row,channels):row);
 return rows.map(row=>row.contactId&&row.contactId===contactId?
  {...row,workspaceStop:{key,crmBlocked:row.workspaceStop?.crmBlocked??row.doNotContact},doNotContact:true}:row);
}
