import type * as hubspot from "./hubspot.ts";
import { normalizeCountry } from "./country-normalization.ts";
import { isPersonalEmail } from "./email-domain-policy.ts";
import { newsDomain } from "./workspace-news.ts";
import { hasWorkContact } from "./work-contact.ts";
import { activeStates, completeLinks, concurrentQueue, contactOwnerProblem, property, primaryLinks } from "./ownership-rules.ts";
import { reviewTaskNote } from "./prep-eligibility.ts";
import { canMarkCompanyTransition, getTrials, markCompanyTransition } from "./workspace-trials.ts";
import { OwnershipBusy, withOwnershipLock } from "./ownership-lock.ts";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";
import type { WorkspaceTask } from "./workspace-task-types.ts";
import type { HubSpotRecord } from "./types.ts";

type Crm = Pick<typeof hubspot,"searchWorkspacePage"|"readAssociations"|"batchRead"|
  "confirmEmptyHistory"|"associateWorkCompanyOnce">;
type Dependencies = {
  crm: Crm;
  lookup: (owner:SdrKey, id:string, beforeDial?:boolean)=>Promise<WorkspaceTask|null>;
  recentDial: (phones:string[])=>boolean;
  directory?:string;
  trialDirectory?:string;
};
type Info = {
  name:string; domain:string;
  state:"linked"|"ambiguous"|"unverified"|"unavailable"|"conflict"|"deferred";
};
type Resolution = Info & {task?:WorkspaceTask};
const companyFields = ["name","domain","country","sdr_owner","hs_lead_status"];
const blank = (state:Info["state"]):Info=>({name:"",domain:"",state});
const validId = (id:string)=>/^[1-9]\d{0,19}$/.test(id);
const clean = (raw:string) => {
  const name = (raw||"").trim().replace(/\s+/g," ");
  if (!name || name.length>160 || /[@<>\\]|https?:|[\u0000-\u001f]/i.test(name) ||
    /^(?:n\/?a|none|unknown|personal|self[- ]employed|not (?:available|set)|company|individual|freelance[r]?|لا يوجد)$/i.test(name) ||
    !/\p{L}{2}/u.test(name)) return "";
  return name;
};
const key = (name:string)=>name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");

// A mailbox provider, shared host or directory is not an employer. Reject
// malformed input before URL parsing so that credentials/paths cannot be hints.
export function workDomain(raw:string) {
  const s = (raw||"").trim().toLowerCase();
  if (!/^(?:https?:\/\/)?[a-z0-9.-]+\/?$/.test(s)) return "";
  const domain = newsDomain(s);
  if (!domain || /(?:^|\.)xn--/.test(domain) || isPersonalEmail("x@"+domain) ||
    /(?:^|\.)(?:gmail|googlemail|outlook|yahoo|ymail|rocketmail|msn|hotmail|live|icloud|mac|me|aol|protonmail|proton|fastmail|gmx|yandex|tutanota|mail|qq|163|126|hey|zoho|pm|mailinator|guerrillamail|tempmail|example)\.(?:(?:co|com)\.)?[a-z]{2,}$/i.test(domain) ||
    /(?:^|\.)(?:onmicrosoft\.com|github\.io|wordpress\.com|wixsite\.com|blogspot\.com|pages\.dev|talentera\.com|evalufy\.com|bayt\.com)$/.test(domain)) return "";
  return domain;
}
function hints(t:WorkspaceTask):Info {
  const email = (t.email||"").trim();
  const host = /^[^@\s]+@[a-z0-9.-]+$/i.test(email) ? email.split("@")[1] : "";
  return {name:clean(t.company),domain:workDomain(host),state:"unverified"};
}
const live = (t:WorkspaceTask|null,owner:SdrKey,id:string,contactId:string):t is WorkspaceTask =>
  !!t && t.owner===owner && t.id===id && t.contactId===contactId && hasWorkContact(t) &&
  activeStates.includes(t.status) && t.doNotContact===false && !t.workspaceStop && !reviewTaskNote(t);

// This lookup only uses trusted CRM fields. Neither web results nor model
// output can select an object ID for a write. Incomplete searches prove nothing.
async function candidate(t:WorkspaceTask,crm:Pick<Crm,"searchWorkspacePage">):
  Promise<{info:Info;record?:HubSpotRecord}> {
  const hint=hints(t);
  const find = (propertyName:string,value:string) => crm.searchWorkspacePage("companies",companyFields,
    [{propertyName,operator:"EQ",value}],"hs_object_id",2);
  if (!hint.name && !hint.domain) return {info:hint};
  try {
    let page = hint.domain ? await find("domain",hint.domain) : await find("name",hint.name);
    if (hint.domain && hint.name && page.total===0 && !page.results.length && !page.paging?.next)
      page = await find("name",hint.name);
    if (!page.total && !page.results.length && !page.paging?.next) return {info:hint};
    if (page.paging?.next || page.total!==1 || page.results.length!==1)
      return {info:{...hint,state:"ambiguous"}};
    const row=page.results[0], name=clean(property(row,"name")), domain=workDomain(property(row,"domain"));
    if (row.archived || !validId(row.id) || !name || !domain) return {info:hint};
    if ((hint.domain && hint.domain!==domain) || (hint.name && key(hint.name)!==key(name)))
      return {info:{...hint,domain:"",state:"conflict"}};
    if (property(row,"sdr_owner") && property(row,"sdr_owner")!==SDR_OWNERS[t.owner].ownerId ||
        property(row,"hs_lead_status").toUpperCase()==="UNQUALIFIED")
      return {info:{...hint,state:"conflict"}};
    const country = normalizeCountry(property(row,"country"));
    if (!hint.domain && country && t.country && key(country)!==key(normalizeCountry(t.country)))
      return {info:{...hint,state:"conflict"}};
    return {info:{name,domain,state:"unverified"},record:row};
  } catch { return {info:{...hint,state:"unavailable"}}; }
}

// Used by drafts, research and previews. Never creates an association.
export async function resolveWorkCompany(t:WorkspaceTask,crm?:Pick<Crm,"searchWorkspacePage">):Promise<Info> {
  if (!hasWorkContact(t) || t.doNotContact || t.workspaceStop) return blank("conflict");
  if (t.companyId) return {name:clean(t.company),domain:workDomain(t.domain),state:"linked"};
  return (await candidate(t,crm ?? await import("./hubspot.ts"))).info;
}

function busy(t:WorkspaceTask,deps:Dependencies) {
  return !!(t.trials?.replied || t.trials?.wrong || t.trials?.exhausted || t.trials?.evidenceUnavailable ||
    t.mailReceipt || t.leadStatus?.toUpperCase()==="UNQUALIFIED" ||
    deps.recentDial([t.phone,...(t.phoneDetails??[]).map(p=>p.number)].filter(Boolean)));
}
function linked(t:WorkspaceTask):Resolution {
  return {state:"linked",name:clean(t.company),domain:workDomain(t.domain),task:t};
}

// Run only on a live, explicitly selected task. The sole write is an
// idempotent default association, never a primary replacement or a new record.
export async function linkWorkCompany(owner:SdrKey,id:string,contactId:string,deps:Dependencies):Promise<Resolution> {
  const {crm,lookup,directory}=deps;
  if (!validId(id)||!validId(contactId)) return blank("conflict");
  try {
    const t=await lookup(owner,id);
    if (!live(t,owner,id,contactId)) return blank("conflict");
    if (t.companyId) return linked(t);
    const {info,record}=await candidate(t,crm);
    if (!record) return info;
    if (busy(t,deps)) return {...info,state:"deferred"};
    const companyId=record.id;
    const [people,companies]=await Promise.all([
      crm.batchRead("contacts",[contactId],["sdr_owner","hubspot_owner_id","email","company","website","associatedcompanyid"]),
      crm.batchRead("companies",[companyId],companyFields),
    ]);
    const p=people[0], c=companies[0];
    if (people.length!==1 || companies.length!==1 || p.id!==contactId || c.id!==companyId || p.archived || c.archived ||
        contactOwnerProblem(owner,p) || property(p,"associatedcompanyid") || property(p,"email")!==t.email ||
        property(p,"company")!==t.company || companyFields.some(k=>property(c,k)!==property(record,k))) return blank("conflict");
    // Name-only search provides a research lead, never proof by itself.
    // Require a separate domain signal already on the contact.
    const website=workDomain(property(p,"website"));
    if (website && website!==info.domain) return blank("conflict");
    if (!hints(t).domain && !website) return info;
    // A primary on the contact will also affect its other open tasks.
    const related=(await crm.readAssociations("contacts","tasks",[contactId],completeLinks)).get(contactId);
    if (!related?.includes(id) || related.length>500) return {...info,state:"deferred"};
    const others=related.filter(other=>other!==id);
    if (others.length) {
      const rows=await crm.batchRead("tasks",others,["hs_task_status"]);
      if (others.some(other=>!rows.some(row=>row.id===other && property(row,"hs_task_status")))) return blank("conflict");
      const open=rows.filter(row=>!row.archived && activeStates.includes(property(row,"hs_task_status"))).map(row=>row.id);
      const accounts=await crm.readAssociations("tasks","companies",open,completeLinks);
      if (open.some(taskId=>!accounts.has(taskId) || accounts.get(taskId)?.some(account=>account!==companyId)))
        return blank("conflict");
    }
    return await withOwnershipLock({contactId},()=>withOwnershipLock(companyId,async():Promise<Resolution>=>{
      // Two contacts at the same unassigned account might be selected at once.
      // Check competing queues inside the same company lock used for transfers.
      if (await concurrentQueue(crm,owner,p,c,id)) return blank("conflict");
      const [fresh,empty,account,peopleNow]=await Promise.all([
        lookup(owner,id),crm.confirmEmptyHistory("contacts","companies",contactId),
        crm.batchRead("companies",[companyId],companyFields),
        crm.batchRead("contacts",[contactId],["email","company","website","associatedcompanyid","sdr_owner","hubspot_owner_id"]),
      ]);
      if (!live(fresh,owner,id,contactId)) return blank("conflict");
      if (fresh.companyId) return fresh.companyId===companyId ? linked(fresh) : blank("conflict");
      if (!empty || fresh.email!==t.email || fresh.company!==t.company || fresh.country!==t.country ||
          peopleNow.length!==1 || peopleNow[0].archived || peopleNow[0].id!==contactId || contactOwnerProblem(owner,peopleNow[0]) ||
          ["email","company","website","associatedcompanyid"].some(k=>property(peopleNow[0],k)!==property(p,k)) ||
          account.length!==1 || account[0].archived || account[0].id!==companyId ||
          companyFields.some(k=>property(account[0],k)!==property(c,k))) return blank("conflict");
      if (busy(fresh,deps)) return {...info,state:"deferred"};
      if (!await canMarkCompanyTransition({owner,contactId,companyId},deps.trialDirectory)) return blank("conflict");
      // Even a lost PUT response can mean success. Re-read instead of retrying.
      let acknowledged=false;
      try {
        await crm.associateWorkCompanyOnce(contactId,companyId);
        acknowledged=true;
      } catch { /* verify below */ }
      // Persist acknowledged writes even if the subsequent read times out.
      // The bridge only takes effect when the store independently verifies
      // this exact company on the same rep's contact. Never expose success
      // in the UI without confirming the primary as well.
      const transition={owner,contactId,companyId};
      if (acknowledged && !await markCompanyTransition(transition,deps.trialDirectory)) return blank("unavailable");
      const [after,primary]=await Promise.all([
        lookup(owner,id,true),crm.readAssociations("contacts","companies",[contactId],primaryLinks),
      ]);
      const ids=primary.get(contactId);
      if (!live(after,owner,id,contactId) || after.companyId!==companyId || ids?.length!==1 || ids[0]!==companyId)
        return {...info,state:"unavailable"};
      if (!acknowledged && !await markCompanyTransition(after,deps.trialDirectory)) return {...info,state:"unavailable"};
      const trials=await getTrials(after,deps.trialDirectory);
      const active=trials.attempts || trials.replied || trials.connected || trials.wrong || trials.email || trials.whatsapp || trials.linkedin;
      return linked({...after,trials:active?trials:after.trials??fresh.trials});
    },directory),directory);
  } catch (err) { return blank(err instanceof OwnershipBusy?"deferred":"unavailable"); }
}
