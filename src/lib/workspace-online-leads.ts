import {formEvidence,type Attention} from "./inbound-evidence.ts";
import {lifecycleMap,leadState} from "./inbound-lifecycle.ts";
import {formActivity} from "./inbound-activity.ts";
import {taskKind} from "./workspace-task-kind.ts";
import {contactStops} from "./workspace-contact-stop.ts";
import {withChannelStops} from "./channel-preferences.ts";
import { ATTEMPT_DISPOSITIONS, CONNECTED_DISPOSITIONS, WRONG_NUMBER_DISPOSITION } from "./meeting-creator-queue.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import { nextObjectId } from "./workspace-task-page.ts";
import type { HubSpotRecord } from "./types.ts";
import type { WorkspaceCandidate, WorkspaceOnlineLeadsResponse } from "./workspace-task-types.ts";

type Crm = Pick<typeof import("./hubspot.ts"),
  "getPropertyDefinitions" | "searchWorkspacePage" | "batchRead" | "readAssociations" | "confirmEmptyHistory">;

// Dashboard workspace-online uses Original Traffic Source, excluding Offline
// and Unknown. Match the confirmed portal options, never a free-text source.
const sources = new Map([
  ["ORGANIC_SEARCH","Organic Search"], ["PAID_SEARCH","Paid Search"], ["EMAIL_MARKETING","Email Marketing"],
  ["SOCIAL_MEDIA","Organic Social"], ["REFERRALS","Referrals"], ["OTHER_CAMPAIGNS","Other Campaigns"],
  ["DIRECT_TRAFFIC","Direct Traffic"], ["PAID_SOCIAL","Paid Social"], ["AI_REFERRALS","AI Referrals"],
]);
const complete = {complete:true,allowMissingSources:true} as const;
const distinct = (ids:string[]) => [...new Set(ids.filter(Boolean))];
const index = (rows:HubSpotRecord[]) => new Map(rows.filter(r=>!r.archived).map(r=>[r.id,r]));
const field = (row:HubSpotRecord|undefined,key:string) => String(row?.properties[key] ?? "").trim();
const account = (row:HubSpotRecord) => field(row,"associatedcompanyid") || field(row,"company_id");
const linkedIds = (ids:string[], links:Map<string,string[]>) => distinct(ids.flatMap(id=>links.get(id)||[]));

function excluded(row:HubSpotRecord) {
  return /^(?:unqualified|existing[ _-]?(?:client|customer))$/i.test(field(row,"hs_lead_status")) ||
    /^customer$/i.test(field(row,"lifecyclestage")) ||
    /^(?:retention|customer|existing[ _-]?client)$/i.test(field(row,"account_type")) ||
    /^(?:active|churned|active[ _-]?customer)$/i.test(field(row,"account_status"));
}

// Examine every call on this contact, regardless of call owner or dashboard
// date range. A call to another person at the same company does not disqualify
// this lead. No-answer, busy and voicemail still qualify.
function callHistory(ids:string[], calls:Map<string,HubSpotRecord>) {
  let unknown = false, wrong = false;
  for (const id of ids) {
    const row = calls.get(id);
    const code = field(row,"hs_call_disposition").toLowerCase();
    if (CONNECTED_DISPOSITIONS.has(code)) return "connected";
    if (code===WRONG_NUMBER_DISPOSITION) wrong = true;
    if (!ATTEMPT_DISPOSITIONS.has(code) && !(row && !code && /^(BUSY|NO_ANSWER)$/i.test(field(row,"hs_call_status")))) {
      unknown = true;
    }
  }
  return unknown ? "unknown" : wrong ? "wrong" : "clear";
}

export async function onlineLeadsPage(
  crm:Crm, owner:SdrKey, after:string|undefined, contactFields:string[],
  describe:(contact:HubSpotRecord,company?:HubSpotRecord)=>WorkspaceCandidate,
  isOpen:(task:HubSpotRecord)=>boolean,
  view:"forms"|"all"="all",
):Promise<WorkspaceOnlineLeadsResponse> {
  const ownerId = SDR_OWNERS[owner].ownerId;
  const now=Date.now(),since=now-90*86400000;
  const forms=view==="forms";
  const page = await crm.searchWorkspacePage("contacts",["hs_object_id"],[
    {propertyName:"sdr_owner",operator:"EQ",value:ownerId},
    {propertyName:"hs_analytics_source",operator:"IN",values:[...sources.keys()]},
    ...(forms?[{propertyName:"recent_conversion_date",operator:"GTE",value:String(since)}]:[]),
    ...(after ? [{propertyName:"hs_object_id",operator:"GT",value:after}] : []),
  ],"hs_object_id",50);
  const next = nextObjectId(page,after);
  const scanned = page.results.map(row=>row.id);
  const output:WorkspaceOnlineLeadsResponse = {owner,items:[],scanned:scanned.length,after:next,unverified:0};
  if (!scanned.length) return output;
  // Search results can be stale. Never fetch activity for a reassigned contact.
  const [contactStages,companyStages,fresh]=await Promise.all([
    lifecycleMap(crm,"contacts"),lifecycleMap(crm,"companies"),
    crm.batchRead("contacts",scanned,distinct([
      ...contactFields,"sdr_owner","hs_analytics_source","createdate","lifecyclestage",
      "recent_conversion_event_name","recent_conversion_date","num_associated_deals",
    ])).then(index),
  ]);
  const signal=(r:HubSpotRecord)=>formEvidence(field(r,"recent_conversion_event_name"),field(r,"recent_conversion_date"),now);
  const contacts:HubSpotRecord[] = [];
  for (const id of scanned) {
    const row = fresh.get(id);
    if (!row) { output.unverified++; continue; }
    if (field(row,"sdr_owner")!==ownerId || excluded(row) || !sources.has(field(row,"hs_analytics_source")) ||
      /^(?:connected|replied_connected)$/i.test(field(row,"sdr_outreach_outcome")) ||
      /@(?:[\w-]+\.)*(?:evalufy\.com|talentera\.com|bayt\.com|bayt\.net)$/i.test(field(row,"email")) ||
      describe(row).doNotContact) continue;
    const stage=leadState(field(row,"lifecyclestage"),contactStages);
    if(stage==="exclude")continue;
    if(stage==="unknown"){output.unverified++;continue}
    const form=signal(row);
    if(forms&&(!form||Date.parse(form.at)<since))continue;
    contacts.push(row);
  }
  if (!contacts.length) return output;
  const ids = contacts.map(row=>row.id);
  const [companies, links, taskLinks] = await Promise.all([
    crm.batchRead("companies",distinct(contacts.map(account)),[
      "name","domain","country","gtm_country","sdr_owner","account_type","account_status","hs_lead_status","lifecyclestage",
    ]).then(index),
    crm.readAssociations("contacts","calls",ids,complete),
    crm.readAssociations("contacts","tasks",ids,complete),
  ]);
  // Batch 207 missing source is not evidence of zero calls. Confirm those
  // contacts individually and cap fallback concurrency for the shared portal.
  const missing = ids.filter(id=>!links.has(id));
  let cursor=0;
  async function confirmMissing() {
    while (cursor<missing.length) {
      const id = missing[cursor++];
      if (await crm.confirmEmptyHistory("contacts","calls",id).catch(()=>false)) links.set(id,[]);
    }
  }
  await Promise.all(Array.from({length:Math.min(3,missing.length)},confirmMissing));
  const [calls,tasks] = await Promise.all([
    crm.batchRead("calls",linkedIds(ids,links),["hs_call_disposition","hs_call_status"]).then(index),
    crm.batchRead("tasks",linkedIds(ids,taskLinks),["hs_task_status","hubspot_owner_id","hs_timestamp","hs_task_subject"]).then(index),
  ]);
  const ownedTasks = [...tasks.values()].filter(t=>isOpen(t) && field(t,"hubspot_owner_id")===ownerId)
    .sort((a,b)=>field(a,"hs_timestamp").localeCompare(field(b,"hs_timestamp")));
  const people = await crm.readAssociations("tasks","contacts",ownedTasks.map(t=>t.id),complete);
  const eligible=[];
  for (const row of contacts) {
    const company = companies.get(account(row));
    if (account(row) && !company) { output.unverified++; continue; }
    if (company && (excluded(company) || field(company,"sdr_owner") && field(company,"sdr_owner")!==ownerId)) continue;
    const stage=leadState(field(company,"lifecyclestage"),companyStages);
    if(stage==="exclude")continue;
    if(stage==="unknown"){output.unverified++;continue}
    const history = links.get(row.id);
    const outcome = history ? callHistory(history,calls) : "unknown";
    if (outcome==="unknown") { output.unverified++; continue; }
    if (outcome==="connected") continue;
    const stops=await contactStops(row.id);
    if(stops.all)continue;
    const candidate = withChannelStops(describe(row,company),stops);
    if(stops.call)candidate.phone="";
    if (outcome==="wrong") {
      candidate.phone="";
      candidate.whatsappOptIn=false;
    }
    eligible.push({row,candidate,form:signal(row),outcome,stage});
  }
  const activity=await formActivity(crm,eligible.filter(x=>x.form).map(x=>x.row.id));
  for(const {row,candidate,form,outcome,stage} of eligible){
    const task = ownedTasks.find(t=>taskLinks.get(row.id)?.includes(t.id) &&
      people.get(t.id)?.length===1 && people.get(t.id)?.[0]===row.id);
    const attention=activity.get(row.id)??new Set<Attention>();
    if(stage==="sales"||leadState(field(row,"lifecyclestage"),contactStages)==="sales"||
       field(row,"hs_lead_status")==="OPEN_DEAL"||Number(field(row,"num_associated_deals"))>0)attention.add("open-deal");
    if(field(row,"hs_lead_status")==="BAD_TIMING")attention.add("bad-timing");
    if(field(row,"hs_sequences_is_enrolled")==="true")attention.add("sequence");
    if(field(row,"rm_meeting_outcome"))attention.add("rm");
    if(outcome==="wrong")attention.add("wrong");
    const related=taskLinks.get(row.id);
    if(!related||related.some(id=>!tasks.has(id)))attention.add("unverified");
    const open=(related??[]).map(id=>tasks.get(id)).filter((t):t is HubSpotRecord=>!!t&&isOpen(t));
    if(open.some(t=>field(t,"hubspot_owner_id")!==ownerId))attention.add("other-owner");
    if(open.length>1)attention.add("other-task");
    if(open.some(t=>taskKind(field(t,"hs_task_subject"),"")==="followup"))attention.add("followup");
    output.items.push({...candidate,...(form?{form}:{}),...(attention.size?{attention:[...attention]}:{}),
      ...(outcome==="clear"&&links.get(row.id)?.length?{priorAttempts:links.get(row.id)!.length}:{}),source:sources.get(field(row,"hs_analytics_source"))!,
      createdAt:field(row,"createdate") || row.createdAt || "",leadStatus:field(row,"hs_lead_status"),
      ...(task && {taskId:task.id})});
  }
  return output;
}
