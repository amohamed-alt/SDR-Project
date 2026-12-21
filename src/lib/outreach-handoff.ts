import {createHmac,timingSafeEqual} from "node:crypto";
import {sealWorkspace,openWorkspace} from "./workspace-sealed.ts";
import {privateBriefText} from "./private-brief.ts";
import {z} from "zod";
import {safeLinkedInProfileUrl} from "./linkedin-profile.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {FollowupTaskError} from "./rm-task-journal.ts";
import {sdrAdminSecret} from "./sdr-admin-auth.ts";
import type {SdrKey} from "./sdr-owners.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {hasTaskContact} from "./work-contact.ts";

const id=z.string().regex(/^[1-9]\d{0,19}$/);
export const handoffInput=z.strictObject({
  taskId:id,contactId:id,companyId:id.or(z.literal("")),channel:z.enum(["whatsapp","linkedin"]),
  destination:z.string().min(1).max(1500),consent:z.boolean(),
});
type Input=z.infer<typeof handoffInput>;
const denied=()=>new FollowupTaskError("Open the current conversation first. Check the recipient and permissions in HubSpot.",409);
const lifetime=30*60_000;
function destination(t:WorkspaceTask,c:Input["channel"]){
  return c==="whatsapp"?maqsamPhone(t.phone,t.country):safeLinkedInProfileUrl(t.linkedin);
}

// This binds an external handoff to one eligible recipient. Only a separate
// explicit user report can establish that a message was actually sent.
export function beginHandoff(owner:SdrKey,delegated:boolean,t:WorkspaceTask|null,i:Input,now=Date.now()){
  const secret=sdrAdminSecret();
  if(!secret||!t||t.owner!==owner||t.id!==i.taskId||t.companyId!==i.companyId||t.contactId!==i.contactId||
    !hasTaskContact(t)||t.doNotContact!==false||t.workspaceChannels?.[i.channel]||!["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(t.status)||
    t.trials?.replied||t.trials?.wrong||t.trials?.exhausted||t.trials?.[i.channel]||
    (i.channel==="whatsapp"&&(t.whatsappDeclined||(!t.whatsappOptIn&&!i.consent))))throw denied();
  const target=destination(t,i.channel);
  if(!target||target!==i.destination||(i.channel==="linkedin"&&!target.startsWith("https://www.linkedin.com/in/")))throw denied();
  const mac=createHmac("sha256",secret).update(JSON.stringify(["outreach-open-v1",now,owner,delegated,
    i.taskId,i.contactId,i.companyId,i.channel,target,i.consent])).digest("base64url");
  return {handoff:now+"."+mac,expiresAt:now+lifetime};
}

export function checkHandoff(owner:SdrKey,delegated:boolean,t:WorkspaceTask|null,
  input:Omit<Input,"consent"|"destination">&{consent?:boolean},handoff:unknown,now=Date.now()){
  if(!t||typeof handoff!=="string"||!/^\d{13}\.[\w-]{43}$/.test(handoff))throw denied();
  const started=Number(handoff.slice(0,13));
  if(started>now||started+lifetime<=now)throw denied();
  const expected=beginHandoff(owner,delegated,t,{...input,destination:destination(t,input.channel),consent:input.consent===true},started);
  if(!timingSafeEqual(Buffer.from(handoff),Buffer.from(expected.handoff)))throw denied();
}

// Only the originating tab keeps a sealed copy. Its contents cannot start a
// new handoff or extend the existing 30 minute confirmation period.
const draft=z.string().min(1).max(5000).refine(t=>t.trim().length>0&&!privateBriefText(t));
const binding=handoffInput.pick({taskId:true,contactId:true,companyId:true,channel:true});
export const startHandoffInput=handoffInput.extend({draft:draft.optional()});
export const recoverInput=binding.extend({
 action:z.literal("recover"),
 receipt:z.string().max(44000).regex(/^[\w-]{16}\.[\w-]{22}\.[\w-]+$/)
});
const inside=z.strictObject({
 body:draft,consent:z.boolean(),handoff:z.string().regex(/^\d{13}\.[\w-]{43}$/)
});
const context=(owner:SdrKey,delegated:boolean,i:z.infer<typeof binding>)=>
 JSON.stringify(["external-message-review-v1",owner,delegated,i.taskId,i.contactId,i.companyId,i.channel]);

export function issueForReview(owner:SdrKey,delegated:boolean,t:WorkspaceTask|null,
  i:z.infer<typeof startHandoffInput>,now=Date.now()){
 const issued=beginHandoff(owner,delegated,t,i,now);
 if(!i.draft)return issued;
 try{
   const receipt=sealWorkspace(context(owner,delegated,i),inside.parse({
     body:i.draft,consent:i.consent,handoff:issued.handoff
   }));
   return {...issued,receipt};
 }catch{
   // The original open/confirm flow is still usable. Never return a
   // plaintext substitute for a missing encryption key.
   return issued;
 }
}
export function recoverForReview(owner:SdrKey,delegated:boolean,t:WorkspaceTask|null,
  i:z.infer<typeof recoverInput>,now=Date.now()){
 try{
   const {body,handoff,consent}=inside.parse(openWorkspace(context(owner,delegated,i),i.receipt));
   checkHandoff(owner,delegated,t,{...i,consent},handoff,now);
   return {body,consent,handoff,expiresAt:Number(handoff.slice(0,13))+lifetime};
 }catch{throw denied()}
}
