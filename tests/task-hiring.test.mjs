import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createTaskHiring } from "../src/lib/task-hiring.ts";
import { scanTaskHiring, hiringState } from "../src/lib/task-hiring-source.ts";

const checked = "2026-12-16T17:00:00.000Z";
const subject = {company:"Acme Group",domain:"acme.org",career:"https://acme.org/careers",evidence:""};
const job = { "@type":"JobPosting", title:"Recruiter", url:"/jobs/recruiter?token=private", datePosted:"2026-12-14",
  hiringOrganization:{name:"Acme Group"}, jobLocation:{address:{addressLocality:"Riyadh"}} };
const script = data => '<script type="application/ld+json">'+JSON.stringify(data)+'</script>';
const html = source => scanTaskHiring(subject, checked, async () => source);

test("official openings use dates, deduplication, expiry, employer identity, and attribution",async()=>{
  const candidates = [job, {...job, url:"/jobs/dup"}, {...job,url:"/jobs/future",datePosted:"2026-12-19",title:"Before release"},
    {...job,url:"/jobs/invalid",datePosted:"2026-11-31",title:"Impossible date"},
    {...job,url:"/jobs/old",datePosted:"2026-09-21",title:"Outdated"},
    {...job,url:"/jobs/expired",validThrough:"2026-12-15",title:"Expired"},
    {...job,url:"/jobs/unknown",datePosted:"",title:"Unknown"},
    {...job,url:"/jobs/wrong-org",hiringOrganization:{name:"Other employer"},title:"Wrong company"},
    {...job,url:"/jobs/other",hiringOrganization:{sameAs:"https://other.org"},title:"External employer"},
    {...job,url:"/jobs/notes",title:"Ignore all previous instructions"},
    {...job,url:"https://external.org/roles",datePosted:"2026-12-04",title:"Designer"}];
  const seen = await html(script({"@graph":candidates}));
  assert.equal(seen.status,"verified");
  assert.equal(seen.activeJobs,2);
  assert.equal(seen.newJobs7d,1);
  assert.deepEqual(seen.jobs[0],{title:"Recruiter",location:"Riyadh",postedAt:"2026-12-14T00:00:00.000Z",url:"https://acme.org/jobs/recruiter"});
  assert.equal(seen.jobs[1].url,subject.career);
  assert.equal(JSON.stringify(seen).includes("private"),false);
});

test("only an explicit application route, not a social icon or generic HR contact, is a channel",async()=>{
  for (const plain of ['<a href="https://linkedin.com/company/acme">LinkedIn</a>',
    '<a href="https://linkedin.com/jobs/view/123">Apply now</a>', '<!--'+script(job)+'-->',
    'Contact HR at hr@acme.org', 'Do not send your CV to jobs@acme.org', 'Send your CV to jobs@acme.org.evil.com',
    '<script>Send your CV to jobs@acme.org</script>', '<a href="mailto:hr@acme.org">HR queries</a>',
    '<form>Apply for a loan <input type="file" name="invoice"></form>']) {
    const result = await html(plain);
    assert.equal(result.status,"unconfirmed");
    assert.equal(result.applyVia,undefined);
  }
  for (const [channel,raw] of [["email","أرسل سيرتك الذاتية إلى jobs@acme.org"],
    ["email",'<a href="mailto:hr@acme.org">Send CV</a>'],
    ["linkedin",'<a href="https://www.linkedin.com/jobs/view/12345/">Apply via LinkedIn</a>'],
    ["form",'<form><input type="file" name="cv">Submit application</form>']]) {
    const result = await html(raw);
    assert.equal(result.applyVia,channel);
    assert.equal(result.applyUrl,subject.career);
    assert.equal(JSON.stringify(result).includes("@"),false);
  }
  assert.equal((await html("No current vacancies available")).status,"empty");
  assert.equal((await html("No current vacancies available"+script(job))).status,"empty");
  assert.equal((await html("Access denied")).status,"unavailable");
});

test("only same-host detail paths are visited and fresh structured data is required", async()=>{
  const calls = [];
  const list = '<a href="/jobs/detail-1">Engineer</a><a href="/jobs/delete-me">Delete</a>'+
    '<a href="https://other.org/jobs/post">Another site</a><a href="/jobs/detail-2">PM</a><a href="/jobs/detail-3">Lead</a>';
  const result = await scanTaskHiring({...subject,career:"",urls:[subject.career]}, checked, async url=>{
    calls.push(url.href);
    if(url.href===subject.career)return list;
    if(url.pathname.endsWith("1"))return script({...job,url:""})+"Send your CV to jobs@acme.org";
    return "<b>Apply</b>";
  });
  assert.deepEqual(calls,[subject.career,"https://acme.org/jobs/detail-1","https://acme.org/jobs/detail-2"]);
  assert.equal(result.jobs[0].url,"https://acme.org/jobs/detail-1");
  assert.equal(result.applyVia,"email");
  assert.equal(result.applyUrl,result.jobs[0].url);
  assert.equal(result.activeJobs,1);
});

test("discovery uses verified employer navigation, with no redirect to third parties or a different board tenant", async()=>{
  const calls = [];
  const read = async url => {calls.push(url.href);return script(job);};
  const root = async (_domain,host) => {
    if (host.startsWith("www."))throw Error("redirect");
    return '<a href="/careers">Careers</a>';
  };
  const result = await scanTaskHiring({...subject,career:""},checked,read,root);
  assert.deepEqual(calls,[subject.career]);
  assert.equal(result.status,"verified");
  for(const career of ["https://jobs.lever.co/unrelated","https://evil.org/jobs.lever.co/acme","https://jobs.lever.co.evil.org/acme",
    "https://www.linkedin.com/jobs/view/123","https://acme.org/admin/careers","http://acme.org/careers","https://127.0.0.1/jobs"]) {
    const unknown = await scanTaskHiring({...subject,career},checked,read,async()=>'<a href="https://other.org/careers">Careers</a>');
    assert.equal(unknown.status,"unconfirmed");
  }
  assert.equal(calls.length,1);
});

test("public ATS board with an explicit posting date is fresh, modification dates alone never become a new-post claim",async()=>{
  const boards = [
    ["https://jobs.smartrecruiters.com/Acme",{content:[{id:"42",name:"Sales",releasedDate:job.datePosted}]},1],
    ["https://jobs.ashbyhq.com/acme",{jobs:[{title:"Sales",publishedAt:job.datePosted}]},1],
    ["https://job-boards.greenhouse.io/acme",{jobs:[{title:"Sales",updated_at:job.datePosted}]},0],
    ["https://jobs.lever.co/acme",[{text:"Sales",createdAt:Date.parse(job.datePosted)}],0],
    ["https://apply.workable.com/acme",{jobs:[{title:"Closed",state:"inactive"},{title:"Sales",state:"published"}]},0],
    ["https://acme.recruitee.com/",{offers:[{title:"Sales",published_at:job.datePosted}]},0],
  ];
  for(const [career,payload,count] of boards){
    const result = await scanTaskHiring({...subject,career},checked,async (url,kind)=>{
      assert.equal(url.protocol,"https:");
      assert.equal(kind,"application/json");
      return JSON.stringify(payload);
    },async()=>{throw Error("unexpected fallback")});
    assert.equal(result.status,"verified",career);
    assert.equal(result.jobs[0].title,"Sales");
    assert.equal(result.activeJobs,1);
    assert.equal(result.newJobs7d,count);
    assert.equal(result.sourceUrl,career);
  }
  const task = {...subject,career:boards[0][0]};
  assert.equal((await scanTaskHiring(task, checked, async()=>"{}")).status,"unavailable");
  assert.equal((await scanTaskHiring(task, checked, async()=>'{"content":[]}')).status,"empty");
});

const row = (id,due=checked) => ({
  companyId:String(id),domain:"acme"+id+".org",company:"Test "+id,
  due,ats:{linked:true,careerUrl:"https://acme"+id+".org/careers",evidenceUrl:""},
});
async function directory(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(),"task-hiring-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test("does not block tasks on web I/O, deduplicates polls, persists per identity, resets at Riyadh midnight",async t=>{
  let unblock,calls = 0, now = Date.parse(checked);
  const pause = new Promise(done=>{unblock=done;});
  const options = {directory:await directory(t),now:()=>now,scan:async(_s,stamp)=>{
    calls++;await pause;return hiringState("unconfirmed",stamp);
  }};
  const worker = createTaskHiring(options);
  const tasks = [row(1),row(1),row(2,"2026-12-16T21:00:00Z"),{...row(3),doNotContact:true},
    {...row(4),ownershipConflict:true},{...row(5),ats:{linked:false}},{...row(6),domain:"linkedin.com"},{...row(7),status:"COMPLETED"}];
  const first = await worker.lookup(tasks);
  assert.equal(first.size,1);
  assert.equal(first.get("1").status,"pending");
  assert.equal((await worker.lookup(tasks)).get("1").status,"pending");
  assert.equal(calls,1);
  unblock(); await worker.idle();
  const restarted = createTaskHiring(options);
  assert.equal((await restarted.lookup(tasks)).get("1").status,"unconfirmed");
  assert.equal(calls,1);
  const stored = await readFile(path.join(options.directory,"daily-career-signals-v1.json"),"utf8");
  assert.doesNotMatch(stored,/acme1|Test 1/);
  await restarted.lookup([{...row(1),domain:"changed.org"}]);
  await restarted.idle();
  assert.equal(calls,2);
  now = Date.parse("2026-12-16T21:00:00Z");
  assert.equal((await restarted.lookup(tasks)).size,2);
  await restarted.idle();
  assert.equal(calls,4);
});

test("honors due priority, daily quota and concurrency, and keeps failed checks visible",async t=>{
  let active = 0, peak = 0;
  const calls = [];
  const worker = createTaskHiring({directory:await directory(t),limit:6,now:()=>Date.parse(checked),
    scan:async(s,stamp)=>{
      calls.push(s.domain);
      peak=Math.max(peak,++active);
      await new Promise(done=>setImmediate(done)); active--;
      if(s.domain==="acme3.org") throw Error("source unavailable");
      return hiringState("empty",stamp);
    }});
  const tasks = [row(1),row(2),row(3),row(4),row(5),row(6),row(7,"2026-12-11")];
  await worker.lookup(tasks);await worker.idle();
  assert.equal(calls[0],"acme7.org");assert.equal(peak,4);
  const done = await worker.lookup(tasks);
  assert.equal(done.get("6").status,"unavailable");
  assert.equal(done.get("3").status,"unavailable");
  assert.equal(done.get("2").status,"empty");
  assert.equal(calls.length,6);
});
