import { batchRead, getPropertyDefinitions, listDealStages, listOwners, readAssociations, searchAll } from './hubspot';
import { DEAL_FIELDS, EDIT_FIELDS } from './meeting-followup';
import { HUBSPOT_PORTAL_ID, hubspotRecordUrl } from './config';
import { CONTACT_REVIEW_FIELDS } from './rm-review-core';
import { withResponsibleOwners } from './rm-journey-core';
import { journeyOutreach } from './rm-journey-outreach';
import { participation, RM_PROFILES, plainText, afterMeeting } from './rm-journey-core';
import { RM_REPORTING_START, rmReportingToday } from './rm-reporting-period';
import { projectRmWorkspace } from './rm-workspace-summary';
import { RmWorkspaceCache, rmWorkspaceFile } from './rm-workspace-cache';
export const JOURNEY_MEETING_FIELDS=['hs_meeting_title','hs_meeting_start_time','hs_meeting_end_time','hs_meeting_outcome','hs_created_by_user_id','hs_attendee_owner_ids','hubspot_owner_id','hs_internal_meeting_notes','hs_meeting_body','hs_meeting_summary','hs_has_meeting_transcript','hs_lastmodifieddate'];
export const JOURNEY_TASK_FIELDS=['hs_task_subject','hs_task_status','hs_timestamp','hs_task_completion_date','hubspot_owner_id'];
type JourneyStore = {
  full: Map<string, { expires: number; value: RmJourneyData }>;
  inflight: Map<string, Promise<RmJourneyData>>;
  generation: number;
  workspace: RmWorkspaceCache;
  warmupStarted: boolean;
};

const processState = globalThis as typeof globalThis & { __sdrRmJourneyStoreV1?: JourneyStore };
const store: JourneyStore = processState.__sdrRmJourneyStoreV1 ??= {
  full: new Map(), inflight: new Map(), generation: 0, warmupStarted: false,
  workspace: new RmWorkspaceCache({
    build: async (from, to) => projectRmWorkspace(await loadRmJourney(from, to, true)),
    storage: rmWorkspaceFile(process.env.RM_WORKSPACE_SNAPSHOT_PATH || '/app/data/rm-workspace-snapshot-v1.json', HUBSPOT_PORTAL_ID),
  }),
};

export async function loadRmJourney(from:string,to:string,refresh=false): Promise<RmJourneyData> {
 const { full, inflight } = store;
 const key=from+':'+to; const cached=full.get(key);
 if(!refresh&&cached&&cached.expires>Date.now())return cached.value;
 const running=inflight.get(key);if(running)return running;
 const generation=store.generation;
 const promise=buildRmJourney(from,to).then(value=>{if(generation===store.generation){full.delete(key);if(full.size>=8)full.delete(full.keys().next().value!);full.set(key,{expires:Date.now()+120000,value});}return value;}).finally(()=>{if(inflight.get(key)===promise)inflight.delete(key);});
 inflight.set(key,promise);return promise;
}

export async function loadRmWorkspace(from: string, to: string, refresh = false) {
  if (process.env.DEMO_MODE === 'true' || !process.env.HUBSPOT_PRIVATE_APP_TOKEN) throw new Error('Live HubSpot required');
  return store.workspace.load(from, to, refresh);
}

export function peekRmWorkspace(from: string, to: string) {
  if (process.env.DEMO_MODE === 'true') return Promise.resolve(null);
  return store.workspace.peek(from, to);
}

export function invalidateRmJourney() {
  store.generation++;
  store.full.clear();
  store.inflight.clear();
  return store.workspace.invalidate();
}

export function startRmWorkspaceWarmup() {
  if (store.warmupStarted || process.env.DEMO_MODE === 'true' || !process.env.HUBSPOT_PRIVATE_APP_TOKEN) return;
  store.warmupStarted = true;
  let nextRefresh = 0;
  let warmedDay = '';

  const warm = () => {
    const day = rmReportingToday();
    const now = Date.now();
    if (warmedDay === day && now < nextRefresh) return;
    warmedDay = day;
    nextRefresh = now + 10 * 60_000;
    void loadRmWorkspace(RM_REPORTING_START, day).catch(() => console.warn('RM workspace warmup unavailable'));
  };
  setTimeout(warm, 15_000).unref();
  setInterval(warm, 60_000).unref();
}

async function loadJourneyTasks(dealIds: string[], contactIds: string[]) {
 const [dealTasks, contactTasks] = await Promise.all([
  readAssociations('deals', 'tasks', dealIds),
  readAssociations('contacts', 'tasks', contactIds),
 ]);
 const taskIds = [...new Set([...dealTasks.values(), ...contactTasks.values()].flat())];
 const tasks = await batchRead('tasks', taskIds, JOURNEY_TASK_FIELDS);
 return { dealTasks, contactTasks, tasks };
}

async function buildRmJourney(from:string,to:string){
 if(process.env.DEMO_MODE==='true')throw new Error('Live HubSpot required');
 const [meetings,owners,stages,fields,outcomes,contactFields]=await Promise.all([
 searchAll('meetings',JOURNEY_MEETING_FIELDS,[{propertyName:'hs_meeting_start_time',operator:'GTE',value:from+'T00:00:00+03:00'},{propertyName:'hs_meeting_start_time',operator:'LTE',value:to+'T23:59:59.999+03:00'}]),listOwners(),listDealStages(),getPropertyDefinitions('deals',EDIT_FIELDS),getPropertyDefinitions('meetings',['hs_meeting_outcome']),getPropertyDefinitions('contacts',CONTACT_REVIEW_FIELDS)]);
 const scoped=meetings.map(m=>({m,people:participation(m,owners)})).filter(r=>r.people.sdrs.length);
 const ids=scoped.map(r=>r.m.id);
 const [meetingContacts,meetingCompanies,directDeals]=await Promise.all([readAssociations('meetings','contacts',ids),readAssociations('meetings','companies',ids),readAssociations('meetings','deals',ids)]);
 const contactIds=[...new Set([...meetingContacts.values()].flat())];
 const [contacts,contactCompanies,contactDeals]=await Promise.all([batchRead('contacts',contactIds,['firstname','lastname','email','phone','mobilephone','jobtitle','company','hubspot_owner_id','createdate','hs_analytics_source','lastmodifieddate',...CONTACT_REVIEW_FIELDS]),readAssociations('contacts','companies',contactIds),readAssociations('contacts','deals',contactIds)]);
 const internalEmails=new Set(owners.map(o=>o.email?.toLowerCase()).filter(Boolean));
 const externalContacts=contacts.filter(c=>!internalEmails.has(String(c.properties.email||'').toLowerCase()));
 const externalContactIds=externalContacts.map(c=>c.id);
 const contactMap=new Map(externalContacts.map(c=>[c.id,c]));
 const companyIds=[...new Set([...meetingCompanies.values(),...contactCompanies.values()].flat())];
 const dealIds=[...new Set([...directDeals.values(),...externalContacts.map(c=>contactDeals.get(c.id)||[])].flat())];
 const [companies, deals, { dealTasks, contactTasks, tasks }] = await Promise.all([
  batchRead('companies', companyIds, ['name', 'domain']),
  batchRead('deals', dealIds, DEAL_FIELDS),
  loadJourneyTasks(dealIds, externalContactIds),
 ]);
 const companyMap=new Map(companies.map(c=>[c.id,c]));const dealMap=new Map(deals.map(d=>[d.id,d]));
 const taskMap=new Map(tasks.map(t=>[t.id,t]));
 const outreach=await journeyOutreach(externalContactIds,dealIds);
 const now=new Date().toISOString();
 const name=(id:string)=>owners.find(o=>o.id===id)?.name||id||'Not recorded';
 const rows=scoped.map(({m,people:participants})=>{
  const people={...participants,rms:[...participants.rms]};
  const cids=(meetingContacts.get(m.id)||[]).filter(id=>contactMap.has(id));
  const cs=cids.map(id=>contactMap.get(id)!);
  const companyId=(meetingCompanies.get(m.id)||[])[0]||cids.flatMap(id=>contactCompanies.get(id)||[])[0]||'';
  const company=companyMap.get(companyId);
  const direct=(directDeals.get(m.id)||[]).filter(id=>dealMap.get(id)?.properties.pipeline==='default');
  const indirect=cids.flatMap(id=>contactDeals.get(id)||[]).filter(id=>dealMap.get(id)?.properties.pipeline==='default');
  const candidates=[...new Set([...direct,...indirect])].map(id=>dealMap.get(id)!).filter(Boolean);
  const taskIds=[...new Set([...cids.flatMap(id=>contactTasks.get(id)||[]),...candidates.flatMap(d=>dealTasks.get(d.id)||[])])];
  const linkedTasks=taskIds.map(id=>taskMap.get(id)!).filter(Boolean).map(t=>({id:t.id,title:String(t.properties.hs_task_subject||'Follow-up task'),status:String(t.properties.hs_task_status||''),due:String(t.properties.hs_timestamp||''),completedAt:String(t.properties.hs_task_completion_date||''),ownerId:String(t.properties.hubspot_owner_id||''),owner:name(String(t.properties.hubspot_owner_id||'')),dealIds:candidates.filter(d=>(dealTasks.get(d.id)||[]).includes(t.id)).map(d=>d.id)}));
  const rmIds=new Set<string>(RM_PROFILES.map(p=>p.id));
  const unique=(ids:string[])=>[...new Set(ids.filter(id=>rmIds.has(id)))];
  const directOwners=unique(candidates.filter(d=>direct.includes(d.id)).map(d=>String(d.properties.hubspot_owner_id||'')));
  const assignedOwners=unique([people.assignedId]);
  const contactOwners=unique(cs.map(c=>String(c.properties.hubspot_owner_id||'')));
  const indirectOwners=unique(candidates.map(d=>String(d.properties.hubspot_owner_id||'')));
  const responsibleRmIds=directOwners.length?directOwners:assignedOwners.length?assignedOwners:contactOwners.length?contactOwners:indirectOwners.length===1?indirectOwners:[];
  const responsibilitySource=directOwners.length?'Direct opportunity owner':assignedOwners.length?'Meeting assigned owner':contactOwners.length?'Contact owner':indirectOwners.length===1?'Contact-linked opportunity owner':'No follow-up owner confirmed';
  people.rms=withResponsibleOwners(people.rms,responsibleRmIds,responsibilitySource);
  const responsibleRmNames=responsibleRmIds.map(id=>name(id));
  const recordUrl=cs[0]?hubspotRecordUrl('contact',cs[0].id):company?hubspotRecordUrl('company',company.id):'';
  const followups=outreach.events.filter(e=>afterMeeting(e.at,String(m.properties.hs_meeting_end_time||m.properties.hs_meeting_start_time),now)&&(e.contactIds.some(id=>cids.includes(id))||e.dealIds.some(id=>candidates.some(d=>d.id===id))));
  return {responsibleRmIds,responsibleRmNames,responsibilitySource,followups,id:m.id,title:String(m.properties.hs_meeting_title||'Untitled meeting'),start:String(m.properties.hs_meeting_start_time||''),end:String(m.properties.hs_meeting_end_time||m.properties.hs_meeting_start_time||''),outcome:String(m.properties.hs_meeting_outcome||''),version:String(m.properties.hs_lastmodifieddate||''),people,assignedName:name(people.assignedId),creatorName:name(people.creatorId),company:company?{id:company.id,name:String(company.properties.name||''),domain:String(company.properties.domain||''),url:hubspotRecordUrl('company',company.id)}:null,contacts:cs.map(c=>({properties:c.properties,ownerId:String(c.properties.hubspot_owner_id||''),version:String(c.properties.lastmodifieddate||''),id:c.id,name:[c.properties.firstname,c.properties.lastname].filter(Boolean).join(' ')||String(c.properties.email||'Contact'),email:String(c.properties.email||''),title:String(c.properties.jobtitle||''),createdAt:String(c.properties.createdate||''),source:String(c.properties.hs_analytics_source||''),url:hubspotRecordUrl('contact',c.id)})),deals:candidates.map(d=>({id:d.id,name:String(d.properties.dealname||'Opportunity'),ownerId:String(d.properties.hubspot_owner_id||''),owner:name(String(d.properties.hubspot_owner_id||'')),stage:stages.get(String(d.properties.dealstage))||String(d.properties.dealstage||''),properties:d.properties,direct:direct.includes(d.id),url:hubspotRecordUrl('deal',d.id)})),tasks:linkedTasks,notes:plainText(m.properties.hs_internal_meeting_notes),summary:plainText(m.properties.hs_meeting_summary),description:plainText(m.properties.hs_meeting_body),hasTranscript:m.properties.hs_has_meeting_transcript==='true',recordUrl,prospectKey:companyId?'company:'+companyId:cids.length?'contact:'+cids.slice().sort().join(','):'meeting:'+m.id};
 }).filter(r=>r.people.rms.length).sort((a,b)=>b.start.localeCompare(a.start));
 return {warnings:outreach.warnings,rows,profiles:RM_PROFILES,fields,contactFields,outcomes:outcomes[0]?.options||[],updatedAt:new Date().toISOString(),from,to,counts:{scannedMeetings:meetings.length,matchedMeetings:rows.length},coverage:'Meeting start date cohort. RM involvement includes verified contact/opportunity ownership, labeled separately from attendance; SDR must have explicit meeting involvement. Attendance is not booking credit. Contact-linked opportunities are labeled separately. Counts across RMs overlap for shared meetings.'};
}
export type RmJourneyData=Awaited<ReturnType<typeof buildRmJourney>>;
export type JourneyRow=RmJourneyData['rows'][number];
