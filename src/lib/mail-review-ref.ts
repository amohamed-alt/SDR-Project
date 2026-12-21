import {createHash} from "node:crypto";
import {openWorkspace,sealWorkspace} from "./workspace-sealed.ts";
import {SDR_OWNERS,type SdrKey} from "./sdr-owners.ts";

const namePattern=/^[\w-]{43}\.json$/;
const cipherPattern=/^[\w-]{16}\.[\w-]{22}\.[\w-]+$/;
const ticketContext="manager-mail-check-v1";
const ttl=15*60000;
type Link={taskId:string;companyId:string;contactId:string};
const validId=(id:string)=>typeof id==="string"&&/^[1-9]\d{0,19}$/.test(id);
export const validMailTarget=(link:Link)=>validId(link.taskId)&&validId(link.contactId)&&
  (link.companyId===""||validId(link.companyId));
type RecordFields={
  owner?:unknown;contact?:unknown;messageId?:unknown;sentAt?:unknown;fingerprint?:unknown;
  pendingLog?:unknown;logged?:unknown;reviewPointer?:unknown;
};
const hash=(s:string)=>createHash("sha256").update(s).digest("base64url");
const context=(name:string,r:RecordFields)=>JSON.stringify(["mail-target-v1",name,r.owner,r.contact,r.fingerprint,r.messageId,r.sentAt]);
const stamp=(name:string,row:RecordFields)=>hash(JSON.stringify([context(name,row),row.reviewPointer,row.pendingLog]));
export const mailFileName=(owner:SdrKey,id:string)=>hash([owner,id].join("/"))+".json";

// Existing log encryption needs the task ID as authenticated context. Only
// unresolved new confirmations get a second, separately sealed target. Neither
// this target nor the sealed email leaves the server.
export function sealReviewTarget(owner:SdrKey,link:Link,row:RecordFields){
  return sealWorkspace(context(mailFileName(owner,link.taskId),row),{
    taskId:link.taskId,contactId:link.contactId,companyId:link.companyId
  });
}

export function makeReviewTicket(name:string,row:RecordFields,now=Date.now()){
  if(!namePattern.test(name)||typeof row.owner!=="string"||!Object.hasOwn(SDR_OWNERS,row.owner)||
     typeof row.messageId!=="string"||!row.messageId.trim()||typeof row.sentAt!=="string"||
     !Number.isFinite(Date.parse(row.sentAt))||Date.parse(row.sentAt)>now||
     (row.logged!==undefined&&row.logged!==false)||typeof row.contact!=="string"||typeof row.fingerprint!=="string"||
     typeof row.pendingLog!=="string"||row.pendingLog.length>=180000||!cipherPattern.test(row.pendingLog)||
     typeof row.reviewPointer!=="string"||row.reviewPointer.length>900||!cipherPattern.test(row.reviewPointer))return;
  try{
    // The temporary reference only locates this version of a file. It grants
    // no access without a separate, current manager session.
    return sealWorkspace(ticketContext,{name,hash:stamp(name,row),iat:now});
  }catch{return}
}

export function readReviewTicket(token:string,now=Date.now()){
  if(!token||token.length>600||!cipherPattern.test(token)||
    token.split(".").some(p=>Buffer.from(p,"base64url").toString("base64url")!==p))throw Error("Invalid receipt");
  const r=openWorkspace(ticketContext,token) as {name:string;hash:string;iat:number};
  if(!namePattern.test(r.name)||!Number.isSafeInteger(r.iat)||r.iat>now||now-r.iat>=ttl)throw Error("Refresh the receipt");
  return {name:r.name,target(row:RecordFields){
    if(!row.reviewPointer||typeof row.reviewPointer!=="string"||row.logged===true||stamp(r.name,row)!==r.hash)
      throw Error("Receipt changed");
    const link=openWorkspace(context(r.name,row),row.reviewPointer) as Link;
    if(!validMailTarget(link)||
       typeof row.owner!=="string"||!Object.hasOwn(SDR_OWNERS,row.owner)||
       mailFileName(row.owner as SdrKey,link.taskId)!==r.name||hash([link.contactId,link.companyId].join("/"))!==row.contact)
      throw Error("Receipt links changed");
    return link;
  }};
}
