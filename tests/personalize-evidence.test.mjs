import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { employerAts, personalizeEvidence } from "../src/lib/personalize-evidence.ts";
import { createTaskHiring } from "../src/lib/task-hiring.ts";
import { hiringEvent } from "../src/lib/contact-prep.ts";

const now = Date.parse("2026-12-20T12:30:00.000Z");
const checkedAt = new Date(now).toISOString();
const task = {
  owner: "daniel", company: "Acme", domain: "acme.org", companyId: "24", contactId: "34", id: "101",
  status: "NOT_STARTED", due: "2026-12-25T12:00:00Z", ats: { linked: true, vendor: "", careerUrl: "", evidenceUrl: "" },
};
const url = "https://acme.org/careers";
const checked = { kind: "vendor", vendor: "Greenhouse", careerUrl: url, evidenceUrl: "https://job-boards.greenhouse.io/acme", reason: "Employer application link." };
const job = { title: "Branch manager", location: "Jeddah", postedAt: "2026-12-18", url: url + "/123?token=secret" };
const opening = { status: "verified", sourceUrl: url, checkedAt, activeJobs: 1, newJobs7d: 1, jobs: [job] };
const deps = { now: () => now, cached: async () => undefined, lookup: async () => checked, scan: async () => opening };

test("official SAP link is cited with the employer tenant and does not need a paid lookup", async () => {
  let searches = 0;
  const visits = [];
  const finding = await employerAts("acme.org", "https://other.org/jobs", async site => {
    visits.push(site.href);
    return '<a href="https://career5.successfactors.eu/career?company=Acme&amp;token=secret">Careers</a>';
  }, async () => { searches++; throw Error() });
  assert.deepEqual(visits, ["https://www.acme.org/"]);
  assert.equal(searches, 0);
  assert.match(finding.vendor,/SAP/);
  assert.equal(finding.careerUrl, "https://career5.successfactors.eu/career?company=Acme");
  assert.equal(finding.evidenceUrl, visits[0]);
});

test("missing employer menu falls back to the normal employer-limited lookup",async()=>{
  const domains=[];
  const finding=await employerAts("acme.org","",async()=>"<title>Acme</title>",async domain=>{
    domains.push(domain);
    return {result:checked};
  });
  assert.equal(finding.vendor,"Greenhouse");
  assert.deepEqual(domains,["acme.org"]);
});

test("uses linked employer evidence for a read-only brief without changing the original task", async () => {
  const requests = [];
  const { ats, hiring, evidence } = await personalizeEvidence(task, {
    ...deps, lookup: async (domain) => { requests.push(domain); return checked },
    scan: async (subject) => { requests.push(subject.ats.careerUrl); return opening },
  });
  assert.deepEqual(requests, ["acme.org", url]);
  assert.equal(ats.vendor, "Greenhouse");
  assert.equal(evidence.ats.status, "verified");
  assert.equal(evidence.ats.evidenceUrl, checked.evidenceUrl);
  assert.equal(evidence.jobs.activeJobs, 1);
  assert.equal(evidence.jobs.items[0].url, url + "/123");
  assert.equal(hiring.jobs[0].title, job.title);
  assert.equal(task.ats.vendor, "");
  assert.equal(JSON.stringify(evidence).includes("secret"), false);
});

test("an owned contact without a company can use public evidence without manufacturing a linked ATS", async t=>{
  const subject={...task,contactOnly:true,company:"",companyId:"",ats:undefined};
  const dir=await mkdtemp(path.join(os.tmpdir(),"public-employer-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const requests=[];
  const worker=createTaskHiring({directory:dir,now:()=>now,scan:async s=>{requests.push(s);return opening}});
  try{
    const run=contactId=>personalizeEvidence({...subject,contactId},{...deps,scan:worker.selected});
    const result=await run("34");
    assert.equal(result.ats.linked,false);
    assert.equal(result.evidence.ats.status,"verified");
    assert.equal(result.evidence.jobs.status,"verified");
    assert.equal(hiringEvent({...subject,...result},now).source.title,job.title);
    await run("36");
    assert.equal(requests.length,1);
    assert.deepEqual(requests[0],{domain:"acme.org",company:"",career:url,
      evidence:checked.evidenceUrl,vendor:"Greenhouse",urls:[]});
    assert.equal(await worker.selected({...subject,ownershipReason:"conflict"},0),undefined);
    assert.equal(await worker.selected({...subject,domain:"gmail.com"},0),undefined);
  }finally{await worker.idle()}
});

test("unlinked, restricted, ambiguous and invalid tasks never start research", async () => {
  let attempts = 0;
  const never = async () => { attempts++ };
  for (const patch of [{ats:undefined}, {ats:{linked:false}}, {contactId:""}, {companyId:""}, {domain:"gmail.com"},
    {doNotContact:true}, {ownershipConflict:true}, {status:"COMPLETED"}, {context:"Do not call"}]) {
    const {evidence} = await personalizeEvidence({...task,...patch},{...deps,cached:never,lookup:never,scan:never});
    assert.equal(evidence.jobs.status,"unavailable");
    assert.equal(evidence.ats.status,"unavailable");
  }
  assert.equal(attempts,0);
});

test("verified employer board is reused without a paid search, even for another contact", async () => {
  let attempts = 0;
  const never = async () => { attempts++ };
  const {evidence} = await personalizeEvidence(task,{...deps,cached:async()=>({...opening,
    portalVendor:"SAP SuccessFactors",sourceUrl:"https://careers.acme.org/search"}),lookup:never,scan:never});
  assert.equal(evidence.ats.status,"verified");
  assert.equal(evidence.ats.vendor,"SAP SuccessFactors");
  assert.equal(evidence.jobs.status,"verified");
  assert.equal(attempts,0);
});

test("unverified counts, stale scans and unsafe links are withheld; CRM records stay labeled", async () => {
  const saved={...task,ats:{...task.ats,vendor:"Workday",status:"detected",careerUrl:url,evidenceUrl:"http://acme.org/apply"}};
  for(const scan of [{...opening,checkedAt:"2026-12-18"}, {...opening,sourceUrl:"javascript:bad"},
    {...opening,jobs:[{...job,url:"javascript:bad"}]}, {...opening,status:"unconfirmed"}]){
    const {evidence,hiring}=await personalizeEvidence(saved,{...deps,lookup:async()=>{throw Error("unavailable")},scan:async()=>scan});
    assert.equal(evidence.ats.status,"recorded");
    assert.equal(evidence.ats.evidenceUrl,"");
    assert.equal(evidence.jobs.activeJobs,0);
    assert.deepEqual(evidence.jobs.items,[]);
    assert.notEqual(hiring?.status,"verified");
  }
});

test("an unreachable ATS provider doesn't erase a role, or mistake unknown jobs for zero", async () => {
  const {evidence}=await personalizeEvidence(task,{...deps,lookup:async()=>{throw Error("Daily news limit reached.")}});
  assert.equal(evidence.jobs.status,"verified");
  assert.match(evidence.ats.reason,/limit/i);
  const timed=await personalizeEvidence(task,{...deps,timeoutMs:30,scan:()=>new Promise(()=>{})});
  assert.equal(timed.evidence.ats.status,"verified");
  assert.equal(timed.evidence.jobs.status,"pending");
  const empty=await personalizeEvidence(task,{...deps,scan:async()=>({...opening,status:"empty",activeJobs:0,jobs:[]})});
  assert.equal(empty.evidence.jobs.status,"empty");
});

test("an explicit scan waits only for its employer, deduplicates, and leaves automatic scheduling unchanged",async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"selected-hiring-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  let scans=0, release;
  const blocked=new Promise(resolve=>{release=resolve});
  const worker=createTaskHiring({directory:dir,now:()=>now,scan:async s=>{
    if(s.company==="Other")await blocked;
    scans++;
    return opening;
  }});
  await worker.lookup([{...task,companyId:"45",company:"Other",domain:"other.org",due:checkedAt}]);
  assert.equal((await worker.lookup([task])).size,0);
  try{
    const both=await Promise.all([worker.selected(task,500),worker.selected(task,500)]);
    assert.deepEqual(both.map(r=>r.status),["verified","verified"]);
    assert.equal(scans,1);
  } finally { release(); await worker.idle() }
});
