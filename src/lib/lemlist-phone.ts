import {maqsamPhone} from "./maqsam-phone.ts";
import {personProfile,phonePrice,type ProfileDetails} from "./phone-lookup.ts";
import {FollowupTaskError} from "./rm-task-journal.ts";

const base="https://api.lemlist.com/api/";
const jobId=/^enr_[a-zA-Z0-9_-]{3,128}$/;
function headers(key:string) {
  if(!key||/[\s:]/.test(key)||process.env.DEMO_MODE==="true")throw Error("Phone lookup unavailable");
  return {Authorization:"Basic "+Buffer.from(":"+key).toString("base64"),Accept:"application/json"};
}
export type PhoneProgress=
  |{status:"pending"|"empty"|"review"}
  |{status:"found";phone:string;person:ProfileDetails;overPrice:boolean};

const detail=(value:unknown,max:number)=>typeof value==="string"?
  value.replace(/[\p{Cc}\p{Cf}<>]/gu," ").replace(/\s+/g," ").trim().slice(0,max):"";

// No redirects, passthrough paths, campaigns, arbitrary request parameters,
// profile enrichment, email finder or send access on this adapter.
export const lemlistPhone={
  async balance(key:string):Promise<number>{
    try{
      const r=await fetch(base+"team/credits",{headers:headers(key),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8500)});
      if(r.ok){
        const {credits}=await r.json();
        if(Number.isSafeInteger(credits)&&credits>=0)return credits;
      }
    }catch{ /* Never propagate credentials or provider bodies to the client. */ }
    throw new FollowupTaskError("Could not verify the lemlist balance. Check the API key or try again later.",503);
  },
  async start(key:string,profile:string):Promise<{status:"pending";job:string}|{status:"rejected"|"review"}>{
    if(!profile||personProfile(profile)!==profile)return {status:"rejected"};
    const query=new URLSearchParams({linkedinUrl:profile,findPhone:"true"});
    try{
      // Only one POST. A timeout can mean a billed request was accepted.
      const r=await fetch(base+"enrich?"+query,{method:"POST",headers:headers(key),signal:AbortSignal.timeout(15000),
        cache:"no-store",redirect:"error"});
      if([400,401,403,402,422,429].includes(r.status))return {status:"rejected"};
      if(r.ok){
        const payload=await r.json();
        if(typeof payload?.id==="string"&&jobId.test(payload.id))return {status:"pending",job:payload.id};
      }
    }catch{ /* Leave the reservation intact for review. */ }
    return {status:"review"};
  },
  async result(key:string,job:string,profile:string):Promise<PhoneProgress>{
    if(!jobId.test(job))return {status:"review"};
    try{
      const r=await fetch(base+"enrich/"+job,{headers:headers(key),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(9500)});
      if(r.status===429||r.status>=500)return {status:"pending"};
      const result=await r.json();
      if(result?.enrichmentId!==job||(result.input?.linkedinUrl&&personProfile(result.input.linkedinUrl)!==profile))return {status:"review"};
      if(r.status===202&&result.enrichmentStatus==="in-progress")return {status:"pending"};
      if(r.status!==200||result.enrichmentStatus!=="done")return {status:"review"};
      const data=result.data?.phone??result.data?.find_phone;
      const extra=data?.additionalPhones;
      if(data?.notFound===true&&!data.phone&&(!extra||!extra.length))return {status:"empty"};
      const phone=maqsamPhone(data?.phone);
      if(!phone||data?.notFound!==false)return {status:"review"};
      const source=result.input;
      const cost=result.creditsUsed??result.costInCredits??data.creditsUsed;
      return {status:"found",phone,person:{firstName:detail(source?.firstName,80),lastName:detail(source?.lastName,80),
        title:detail(source?.jobTitle,120)},overPrice:typeof cost==="number"&&cost>phonePrice};
    }catch{return {status:"pending"};}
  },
};
export type PhoneProvider=typeof lemlistPhone;
