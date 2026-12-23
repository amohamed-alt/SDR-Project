import {join} from "node:path";
import {z} from "zod";
import {hubspotRecordUrl} from "./config.ts";
import {CONTACT_LINKEDIN_PROPERTIES} from "./linkedin-profile.ts";
import {workspaceDisallows} from "./workspace-contact-stop.ts";
import {maqsamPhone} from "./maqsam-phone.ts";
import {createJournaledTask,FollowupTaskError} from "./rm-task-journal.ts";
import {SDR_OWNERS} from "./sdr-owners.ts";
import type {HubSpotRecord} from "./types.ts";
import {workspaceContactFlags} from "./workspace-task-store.ts";
import type {WorkspaceTask} from "./workspace-task-types.ts";
import {isNumberOwner} from "./workspace-numbers.ts";
import {personProfile,phonePrice,type PhoneAnswer,type ProfileDetails} from "./phone-lookup.ts";
import {createPhoneLedger,phoneDirectory,type PhoneLedger,type PhoneScope} from "./phone-ledger.ts";

type Crm=Pick<typeof import("./hubspot.ts"),"batchRead"|"activityIds"|"readAssociations"|"availablePropertyNames"|
  "getPropertyDefinitions"|"listOwners"|"searchPhoneContacts"|"primaryContactCompanyType"|"createPhoneContactOnce"|"fillPhoneOnce">;
type Context={crm:Crm;lookup:(owner:PhoneScope["owner"],taskId:string)=>Promise<WorkspaceTask|null>;
  ledger?:PhoneLedger;directory?:string};
const id=z.string().regex(/^[1-9]\d{0,19}$/);
const input={taskId:id,contactId:id,companyId:id,profile:z.string().max(640).transform(personProfile).pipe(z.string().min(1))};
const name=z.string().trim().min(1).max(80).regex(/\p{L}/u).regex(/^[^<>@\p{Cc}]+$/u);
const receipt={lookupId:z.string().uuid(),confirm:z.literal(true)};
export const phoneInput=z.discriminatedUnion("action",[
  z.strictObject({...input,action:z.literal("check")}),
  z.strictObject({...input,action:z.literal("poll")}),
  z.strictObject({...input,action:z.literal("find"),confirmCost:z.literal(phonePrice)}),
  z.strictObject({...input,action:z.literal("signal"),confirmCost:z.literal(1)}),
  z.strictObject({...input,action:z.literal("apollo"),confirmProfileCredit:z.literal(true)}),
  z.strictObject({...input,...receipt,action:z.literal("create"),firstName:name,lastName:name,
    title:z.string().trim().max(120).regex(/^[^<>@\p{Cc}]*$/u)}),
  z.strictObject({...input,...receipt,action:z.literal("fill"),existingId:id}),
]);
type Request=z.infer<typeof phoneInput>;
const field=(row:HubSpotRecord,key:string)=>row.properties[key]?.trim()||"";
const detail=(row:HubSpotRecord):ProfileDetails=>({firstName:field(row,"firstname"),lastName:field(row,"lastname"),title:field(row,"jobtitle")});
const denied=()=>new FollowupTaskError("Verify the current task, SDR and company associations in HubSpot.",403);
const duplicate=()=>new FollowupTaskError("A possible duplicate or another account owner was found. Check HubSpot with Abdullah first.");
const incomplete=()=>new FollowupTaskError("HubSpot could not confirm the matches. Check again before continuing.",503);
const unique=(ids:string[])=>Array.from(new Set(ids));
const links=[...CONTACT_LINKEDIN_PROPERTIES,"linkedin"];
const details=["firstname","lastname","phone","mobilephone","country","jobtitle","sdr_owner","company","associatedcompanyid","company_id",
  "phone_number_status","do_not_contact","do_not_call","sdr_outreach_outcome","sdr_followup_signal","hs_lead_status",
  "rm_meeting_outcome","rm_validation_reason","unqualified_sub_reason"];
const written=["firstname","lastname","phone","gtm_linkedin_url","sdr_owner","company","jobtitle"];
export async function checkPhoneSchema(crm:Pick<Crm,"getPropertyDefinitions"|"listOwners"|"primaryContactCompanyType">){
  const [defs,primary]=await Promise.all([crm.getPropertyDefinitions("contacts",written),crm.primaryContactCompanyType()]);
  const valid=written.every(key=>{
    const d=defs.find(item=>item.name===key);
    return d&&!d.archived&&!d.calculated&&!d.modificationMetadata?.readOnlyValue&&
      d.type===(key==="sdr_owner"?"enumeration":"string");
  });
  const field=defs.find(d=>d.name==="sdr_owner");
  // HubSpot owner dropdowns normally return no inline options. Only a
  // confirmed OWNER reference can use the active owner directory.
  const allowed=field?.externalOptions
    ? field.referencedObjectType==="OWNER"?(await crm.listOwners()).map(owner=>owner.id):[]
    : field?.options?.filter(option=>!option.hidden).map(option=>option.value)??[];
  const both=[SDR_OWNERS.daniel,SDR_OWNERS.marita].every(rep=>allowed.includes(rep.ownerId));
  if(!valid||!both||primary!==1)throw new FollowupTaskError("Review HubSpot contact fields and the primary company association before using credits.",503);
  return primary;
}
export function eligible(t:WorkspaceTask|null,scope:PhoneScope,r:Request):asserts t is WorkspaceTask{
  if(!t||t.owner!==scope.owner||t.id!==r.taskId||t.contactId!==r.contactId||t.companyId!==r.companyId||
    t.doNotContact!==false||t.workspaceChannels?.call||t.ownershipConflict||!t.ats?.linked||!t.company.trim()||t.trials?.replied||
    !["NOT_STARTED","IN_PROGRESS","WAITING","DEFERRED"].includes(t.status))throw denied();
}
const profiles=(record:HubSpotRecord)=>unique(links.map(k=>personProfile(field(record,k))).filter(Boolean));
const samePhone=(row:HubSpotRecord,phone:string,country:string)=>["phone","mobilephone"].some(key=>
  maqsamPhone(field(row,key),field(row,"country")||country)===phone);

// Search the portal as well as the current company. Never return a contact
// from another portfolio or silently attach a matching number to a new name.
export async function inspect(crm:Crm,task:WorkspaceTask,scope:PhoneScope,phone?:string){
  const {companyId,owner,profile}=scope;
  const [known,companyLinks,account]=await Promise.all([
    crm.availablePropertyNames("contacts"),
    crm.readAssociations("companies","contacts",[companyId],{complete:true,requireEverySource:true}),
    crm.batchRead("companies",[companyId],["name","sdr_owner"]),
  ]);
  const ids=unique(companyLinks.get(companyId)??[]);
  if(!ids.includes(task.contactId)||ids.length>1000||account.length!==1||account[0].id!==companyId||account[0].archived||
      field(account[0],"name")!==task.company||
      (field(account[0],"sdr_owner")&&field(account[0],"sdr_owner")!==SDR_OWNERS[owner].ownerId))throw denied();
  const cols=links.filter(k=>known.has(k));
  if(!cols.includes("gtm_linkedin_url")||!["sdr_owner","phone","mobilephone"].every(k=>known.has(k)))throw incomplete();
  const fields=unique([...cols,...details.filter(k=>known.has(k))]);
  const slug=profile.slice(profile.lastIndexOf("/")+1);
  const filters=cols.map(propertyName=>({propertyName,operator:"CONTAINS_TOKEN",value:"*"+slug+"*"}));
  const common=[profile,profile+"/",profile.slice(8),profile.slice(8)+"/",profile.replace("www.",""),profile.replace("www.","")+"/"];
  const [matches,exact,numbers]=await Promise.all([
    crm.searchPhoneContacts(filters),
    common.join("").length*cols.length<2300?
      crm.searchPhoneContacts(cols.map(propertyName=>({propertyName,operator:"IN",values:common.map(x=>x.toLowerCase())}))):[],
    phone?crm.searchPhoneContacts(["phone","mobilephone"].flatMap(propertyName=>[
      {propertyName,operator:"EQ",value:phone},{propertyName,operator:"EQ",value:phone.slice(1)},
    ])):[] as string[],
  ]);
  const all=unique([...ids,...matches,...exact,...numbers]);
  const rows=await crm.batchRead("contacts",all,fields);
  if(rows.length!==all.length||rows.some(row=>row.archived)||new Set(rows.map(row=>row.id)).size!==all.length||
    all.some(id=>!rows.some(row=>row.id===id)))throw incomplete();
  const linked=rows.filter(row=>ids.includes(row.id));
  if(linked.some(row=>field(row,"sdr_owner")&&field(row,"sdr_owner")!==SDR_OWNERS[owner].ownerId))throw duplicate();
  const found=rows.filter(row=>profiles(row).includes(profile));
  if(found.length>1)throw duplicate();
  const existing:HubSpotRecord|undefined=found[0];
  if(phone&&rows.some(row=>row.id!==existing?.id&&(numbers.includes(row.id)||samePhone(row,phone,task.country))))throw duplicate();
  if(!existing)return {linked,cols};
  const accounts=await crm.activityIds("contacts",existing.id,"companies");
  if(!ids.includes(existing.id)||profiles(existing).length!==1||accounts.length!==1||accounts[0]!==companyId||
    ["company_id","associatedcompanyid"].some(k=>field(existing,k)&&field(existing,k)!==companyId))throw duplicate();
  const flags=workspaceContactFlags(field(existing,"country")||task.country,existing);
  if(flags.doNotContact||await workspaceDisallows(existing.id,"call"))throw denied();
  const incorrect=task.contactId===existing.id&&task.trials?.wrong;
  const canFill=!field(existing,"phone")&&!field(existing,"mobilephone")&&!incorrect&&
    !/wrong|invalid|exhausted/i.test(field(existing,"phone_number_status"));
  return {existing,linked,cols,canFill,phone:incorrect?"":flags.phone};
}

const normalized=(s:string)=>s.normalize("NFKC").replace(/\s+/g," ").trim().toLowerCase();
export async function phoneRequest(rep:string,r:Request,ctx:Context):Promise<PhoneAnswer>{
  if(!isNumberOwner(rep))throw denied();
  const {crm,lookup,ledger=createPhoneLedger()}=ctx;
  const scope={owner:rep,companyId:r.companyId,profile:r.profile};
  const task=await lookup(rep,r.taskId);
  eligible(task,scope,r);
  const answer=(data:Omit<PhoneAnswer,"budget"|"profile">):PhoneAnswer=>({...data,budget:ledger.budget(rep),profile:r.profile,
    options:ledger.options?.(scope),source:saved?.source==="SignalHire"?"SignalHire":"lemlist"});
  const saving=r.action==="create"||r.action==="fill";
  let saved=ledger.cached(scope);
  let cached=saved?.status==="found"||saved?.status==="empty";
  if(r.action==="poll"&&!saved)throw new FollowupTaskError("Check this profile before trying again.");
  const phoneLookup=r.action==="find"||r.action==="signal";
  if((!saved||saved.status==="empty")&&!saving){
    const {existing,phone}=await inspect(crm,task,scope);
    if(existing&&phone)return answer({status:"existing",person:detail(existing),phone,contactId:existing.id,
      contactUrl:hubspotRecordUrl("contact",existing.id)});
    if(phoneLookup||r.action==="apollo"){
      if(phoneLookup)await checkPhoneSchema(crm);
      const latest=await lookup(rep,r.taskId);
      eligible(latest,scope,r);
      if(latest.company!==task.company)throw denied();
      if(r.action==="find")saved=await ledger.start(scope);
      else {
        await ledger.enrich(scope,r.action==="signal"?"SignalHire":"Apollo");
        saved=ledger.cached(scope);
      }
      cached=false;
    }
    if(!saved)return answer({status:"ready",...(existing&&{person:detail(existing),contactId:existing.id})});
  }
  if(!saved)throw new FollowupTaskError("Check the saved phone result before continuing.");
  if(saved.status==="pending"&&!saving&&!phoneLookup)saved=await ledger.poll(scope);
  if(!saved)throw incomplete();
  if(saved.status==="reserved"||saved.status==="pending")return answer({status:"pending"});
  if(saved.status==="empty"||saved.status==="review")return answer({status:saved.status,cached});
  const phone=saved.phone,lookupId=saved.id;
  if(!phone||maqsamPhone(phone)!==phone)throw incomplete();
  const review=await inspect(crm,task,scope,phone);
  const {existing}=review;
  if(existing&&review.phone)return answer({status:"existing",person:detail(existing),phone:review.phone,
    contactId:existing.id,contactUrl:hubspotRecordUrl("contact",existing.id)});
  if(!saving){
    const target=existing?detail(existing):saved.person?.firstName?saved.person:ledger.options?.(scope)?.apollo.match?.person??saved.person;
    return answer({status:"found",phone,cached,lookupId,person:target,...(existing&&{
      contactId:existing.id,contactUrl:hubspotRecordUrl("contact",existing.id),canFill:review.canFill,
      ...(!review.canFill&&{warning:"Existing number needs review. Compare it in HubSpot before changing it."}),
    })});
  }
  if(r.lookupId!==lookupId||r.confirm!==true)throw denied();
  if(r.action==="fill"&&(!existing||r.existingId!==existing.id||!review.canFill))throw duplicate();
  if(r.action==="create"&&existing)throw duplicate();
  const typeId=await checkPhoneSchema(crm);
  const values:Record<string,string>=r.action==="fill"?{phone}:{firstname:r.firstName,lastname:r.lastName,
    ...(r.title&&{jobtitle:r.title}),company:task.company,gtm_linkedin_url:r.profile,phone,sdr_owner:SDR_OWNERS[rep].ownerId};
  const record=await createJournaledTask<{id:string}>({
    key:"phone/"+phone,lockKey:"phone-contact-write",payload:{company:scope.companyId,profile:r.profile,values,target:existing?.id},
    directory:ctx.directory??join(phoneDirectory(),"contact-writes"),
    async check(){
      const latest=await lookup(rep,r.taskId);
      eligible(latest,scope,r);
      if(latest.company!==task.company||ledger.cached(scope)?.id!==lookupId)throw denied();
      const fresh=await inspect(crm,latest,scope,phone);
      if(fresh.existing?.id!==existing?.id||(existing&&!fresh.canFill))throw duplicate();
      if(r.action==="create"&&fresh.linked.some(person=>
        normalized(field(person,"firstname")+" "+field(person,"lastname"))===normalized(r.firstName+" "+r.lastName)))throw duplicate();
    },
    async create(){
      if(existing){await crm.fillPhoneOnce(existing.id,phone);return {id:existing.id};}
      return crm.createPhoneContactOnce(values,r.companyId,typeId);
    },
    async verify(id){
      const [rows,companies]=await Promise.all([
        crm.batchRead("contacts",[id],unique([...written,...review.cols])),crm.activityIds("contacts",id,"companies"),
      ]);
      if(rows.length!==1||rows[0].id!==id||rows[0].archived||companies.length!==1||companies[0]!==r.companyId||
        (existing&&id!==existing.id)||profiles(rows[0]).length!==1||!profiles(rows[0]).includes(r.profile)||
        Object.entries(values).some(([k,v])=>field(rows[0],k)!==v))throw incomplete();
      return {id};
    },
  }).catch(error=>{
    if(error instanceof FollowupTaskError&&!/task|meeting/i.test(error.message))throw error;
    throw new FollowupTaskError("Could not verify the contact write. Check HubSpot before retrying. No automatic retry was made.",409);
  });
  return answer({status:existing?"updated":"created",contactId:record.task.id,
    contactUrl:hubspotRecordUrl("contact",record.task.id),phone});
}
