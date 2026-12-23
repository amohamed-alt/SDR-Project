import {z} from "zod";
import {safeCompanyDomain} from "./company-domain-safety.ts";
import {isPersonalEmail} from "./email-domain-policy.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {personProfile,type ProfileDetails} from "./phone-lookup.ts";

type Identity = {person:ProfileDetails;company:string;domain:string};
type SignalResult =
  | {status:"review"|"rejected"|"empty"}
  | (Identity & {status:"found";phone:string;overPrice:false});

function allowed(profile:string,key:string) {
  return process.env.DEMO_MODE!=="true" && !!key && !/[\s:]/.test(key) &&
    !!profile && personProfile(profile)===profile;
}

// Headlines and company descriptions can contain email addresses and numbers.
function label(value:string|null|undefined,max:number) {
  const clean=(value||"").replace(/[\p{Cc}\p{Cf}<>]/gu," ").replace(/\s+/g," ").trim();
  return /@|https?:\/\/|(?:\p{Nd}[+(). \-]*){7}/iu.test(clean) ? "" : clean.slice(0,max);
}

function employer(raw:string|null|undefined,site:string|null|undefined) {
  const company=label(raw,160);
  if(!company || !site || !/^(?:https?:\/\/)?[a-z0-9.-]+(?:\/[^\s\\]*)?$/i.test(site))return {company,domain:""};
  const host=safeCompanyDomain(site,company);
  const valid=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
  return {company,domain:valid && !isPersonalEmail("x@"+host) ? host : ""};
}

function identity(name:string|null|undefined,title:string|null|undefined):ProfileDetails {
  const [firstName,...rest]=label(name,160).split(" ");
  return {firstName:firstName.slice(0,80),lastName:rest.join(" ").slice(0,80),title:label(title,120)};
}

const optional=z.string().nullish();
const apollo=z.object({
  match_confidence:optional,
  person:z.object({
    linkedin_url:optional,match_confidence:optional,first_name:optional,last_name:optional,name:optional,title:optional,
    organization:z.object({name:optional,primary_domain:optional,website_url:optional}).nullish(),
  }).nullable(),
});

// Identity-only enrichment can consume Apollo credit. Do not add waterfall
// parameters, a callback or a retry. Never expose unsolicited email/phone data.
export async function apolloMatch(profile:string):Promise<Identity|null> {
  const key=process.env.APOLLO_API_KEY?.trim()||"";
  if(!allowed(profile,key))return null;
  const query=new URLSearchParams({linkedin_url:profile,reveal_personal_emails:"false",reveal_phone_number:"false"});
  try {
    const response=await fetch("https://api.apollo.io/api/v1/people/match?"+query,{
      method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json",Accept:"application/json"},
      cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000),
    });
    if(response.status!==200)throw Error();
    const data=apollo.parse(await response.json());
    const p=data.person;
    if(!p || personProfile(p.linkedin_url)!==profile ||
      [data.match_confidence,p.match_confidence].some(c=>c && !/^(high|medium)$/i.test(c)))return null;
    const person=identity(p.name,p.title);
    person.firstName=label(p.first_name,80)||person.firstName;
    person.lastName=label(p.last_name,80)||person.lastName;
    const org=p.organization;
    if(!person.firstName && !person.lastName)return null;
    return {person,...employer(org?.name,org?.primary_domain||org?.website_url)};
  } catch {
    // The ledger reserves ambiguous requests for review instead of caching a
    // false negative or issuing another paid request.
    throw Error("Apollo lookup unavailable");
  }
}

const signalCandidate=z.object({
  fullName:optional,headLine:optional,
  social:z.array(z.object({type:optional,link:optional})),
  experience:z.array(z.object({current:z.boolean().nullish(),position:optional,company:optional,website:optional})).nullish(),
  contacts:z.array(z.object({type:z.string(),value:optional,subType:optional,rating:z.number().nullish()})).nullable(),
});

function signalResult(raw:unknown,profile:string):SignalResult {
  const [row]=z.tuple([z.object({item:z.string(),status:z.string(),candidate:z.unknown().optional()})]).parse(raw);
  if(personProfile(row.item)!==profile)return {status:"review"};
  if(row.status==="failed" && !row.candidate)return {status:"empty"};
  if(row.status==="credits_are_over" && !row.candidate)return {status:"rejected"};
  if(row.status!=="success")return {status:"review"};
  const candidate=signalCandidate.parse(row.candidate);
  // "item" echoes our input. Require independent proof from the matched profile.
  const linkedin=candidate.social.filter(s=>/^(li|linkedin)$/i.test(s.type||"") || personProfile(s.link));
  if(!linkedin.length || linkedin.some(s=>personProfile(s.link)!==profile))return {status:"review"};
  const phones=(candidate.contacts||[]).filter(c=>c.type==="phone");
  if(!phones.length)return {status:"empty"};
  const rank=(kind:string|null|undefined)=>kind==="work_phone"?2:kind==="mobile"?1:0;
  const [phone]=phones.filter(c=>!c.subType||rank(c.subType)>0)
    .sort((a,b)=>rank(b.subType)-rank(a.subType) || (b.rating||0)-(a.rating||0))
    .map(c=>maqsamPhone(c.value||"")).filter(Boolean);
  if(!phone)return {status:"review"};
  const current=candidate.experience?.filter(e=>e.current===true);
  const role=current?.length===1 ? current[0] : undefined;
  return {status:"found",phone,person:identity(candidate.fullName,role?.position||candidate.headLine),
    ...employer(role?.company,role?.website),overPrice:false};
}

// SignalHire's withoutWaterfall mode responds synchronously. A second POST
// would be a new billable search, never a poll for the first response.
export async function signalStart(profile:string):Promise<SignalResult> {
  const key=process.env.SIGNALHIRE_API_KEY?.trim()||"";
  if(!allowed(profile,key))return {status:"rejected"};
  try {
    const response=await fetch("https://www.signalhire.com/api/v1/candidate/search",{
      method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},
      body:JSON.stringify({items:[profile],withoutWaterfall:true}),
      cache:"no-store",redirect:"error",signal:AbortSignal.timeout(30000),
    });
    if([400,401,402,403,406,422,429].includes(response.status))return {status:"rejected"};
    if(response.status===200)return signalResult(await response.json(),profile);
  } catch { /* Preserve uncertain charges for review, never return upstream errors. */ }
  return {status:"review"};
}
