import type { TrialEvent } from "./workspace-trials.ts";
export type Trials = ReturnType<typeof summarizeTrials>;
export function summarizeTrials(events:TrialEvent[]){
 const ordered=[...events].sort((a,b)=>a.at-b.at);
 const failed=ordered.filter(e=>["no_answer","busy","voicemail"].includes(e.kind));
 const has=(kind:string)=>ordered.some(e=>e.kind===kind);
 const connected=has("connected");
 const replied=ordered.filter(e=>e.kind==="reply"||e.kind==="resume").at(-1)?.kind==="reply";
 const wrong=has("wrong_number");
 const attempts=failed.length;
 return {attempts,lastAttempt:failed.at(-1)?.at??0,connected,replied,wrong,exhausted:attempts>=3&&!connected&&!wrong&&!replied,
  email:has("email"),whatsapp:has("whatsapp"),linkedin:has("linkedin")};
}
export function suggestedStep(t:Trials) {
 if(t.connected||t.replied||t.wrong||t.exhausted)return null;
 if(t.attempts===1&&!t.email)return "email";
 if(t.attempts===1&&!t.whatsapp)return "whatsapp";
 if(t.attempts===2&&!t.linkedin)return "linkedin";
 return "call";
}
