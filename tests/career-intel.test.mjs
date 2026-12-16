import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp,readFile,rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { scanTaskHiring,hiringState } from "../src/lib/task-hiring-source.ts"
import { createTaskHiring,cachedTaskHiring } from "../src/lib/task-hiring.ts"
import { createCareerHistory } from "../src/lib/task-hiring-history.ts"
import { afterCall,careerChanges,careerCoverage,graduationSignal } from "../src/lib/career-intel.ts"

const checked="2026-12-16T11:11:00Z", now=Date.parse(checked), prior="2026-12-15T11:11:00Z"
const source="https://acme.org/careers"
const s={company:"Acme",domain:"acme.org",career:source,evidence:""}
const task={companyId:"1",contactId:"3",insights:true,domain:s.domain,company:s.company,due:"2026-12-13T09:00:00Z",ats:{linked:true,careerUrl:source,evidenceUrl:""}}
const cv='<form><input type="text" required><input type="file" name="cv" aria-required="true"><button>Submit application</button><input type="hidden" value="secret"><input type="submit"></form>'
const current={title:"Accountant",url:"https://acme.org/jobs/002",location:"Dammam",postedAt:"2026-12-16T09:00:00Z"}
const old={...current,url:"https://acme.org/jobs/001",postedAt:"2026-12-14T09:00:00Z"}
const h=(at,job,via)=>({...hiringState("verified",at,source),jobs:[job],activeJobs:1,applyVia:via,applyUrl:source})

test("candidate journey visits one safe same-site Apply page, never submits or stores values",async()=>{
  const calls=[]
  const scan=await scanTaskHiring(s,checked,async url=>{
    calls.push(url.href)
    return calls.length===1?'<a href="/apply?track=secret">Apply now</a>':cv
  })
  assert.deepEqual(calls,[source,"https://acme.org/apply"])
  assert.equal(scan.applyVia,"form")
  assert.deepEqual(scan.journey,{stop:"form",fields:2,required:2,steps:[{kind:"careers",url:source},{kind:"apply",url:calls[1]}]})
  assert.doesNotMatch(JSON.stringify(scan),/secret/)
})

test("external site, login, JS and blocked pages stop the journey without an application claim",async()=>{
  for(const [body,stop] of [['<a href="https://other.org/apply">Apply</a>',"external"],["Log in to apply","account"],
    ["<html>Please enable JavaScript to see jobs.</html>","javascript"],["<noscript>Please enable JavaScript.</noscript>","javascript"],["Access denied","access"]]){
    let count=0
    const result=await scanTaskHiring(s,checked,async()=>{count++;return body})
    assert.equal(result.journey.stop,stop)
    assert.equal(result.applyVia,undefined)
    assert.equal(count,1)
  }
})

test("graduation signal respects role title, language, verified active jobs and excludes programme managers",async()=>{
  for(const [title,expected] of [["Tamheer Accounting","tamheer"],["برنامج تمهير","tamheer"],
    ["Graduate Development Programme","graduate"],["برنامج تطوير الخريجين","graduate"],["Fresh graduates","graduate"],
    ["Graduate Program Manager",undefined],["مدير برنامج تمهير",undefined],["Undergraduate degree required",undefined]]){
    assert.equal(graduationSignal([{...current,title}])?.kind,expected)
  }
  const jobs=Array.from({length:5},(_,i)=>({"@type":"JobPosting",title:i===4?"برنامج تمهير":"Role "+i,description:i===0?"<p>Review monthly budgets.</p>":"Ask hr@acme.org",url:"/jobs/test"+i,datePosted:"2026-12-14"}))
  const result=await scanTaskHiring(s,checked,async()=>'<script type="application/ld+json">'+JSON.stringify(jobs)+'</script>')
  assert.equal(result.graduate.kind,"tamheer")
  assert.equal(result.jobs.length,3)
  assert.equal(result.jobs[0].excerpt,"Review monthly budgets.")
  assert.equal(result.jobs[1].excerpt,undefined)
  const closed=await scanTaskHiring(s,checked,async()=>'<script type="application/ld+json">'+JSON.stringify({...jobs[4],validThrough:"2026-12-01"})+'</script>')
  assert.equal(closed.graduate,undefined)
  const stale=await scanTaskHiring(s,checked,async()=>'<p>انتهت فترة التقديم</p><script type="application/ld+json">'+JSON.stringify(jobs[4])+'</script>')
  assert.equal(stale.graduate,undefined)
})

test("one row per linked company, reliable results first, holds and stale checks never trigger outreach",()=>{
  const record=h(checked,current,"email")
  const a={...task,hiring:record}
  const rows=[task,a,{...task,companyId:"2",hiring:{...record,status:"pending"}},
    {...task,companyId:"3",hiring:{...record,issue:"javascript",status:"unconfirmed",applyVia:undefined}},
    {...task,companyId:"4",hiring:{...record,checkedAt:prior}},{...task,companyId:""}].map(raw=>({raw}))
  const result=careerCoverage(rows,now)
  assert.equal(result.companies.length,4)
  assert.equal(result.unlinked,1)
  assert.deepEqual(result.companies.map(x=>x.status),["jobs","pending","review","review"])
  assert.equal(result.companies[2].reason,"Needs JavaScript")
  assert.equal(afterCall({...a,hiringReview:{status:"held"}},Date.parse(prior),now).length,0)
  assert.equal(afterCall({...a,doNotContact:true},Date.parse(prior),now).length,0)
  assert.equal(afterCall(a,Date.parse(prior),now+86_400_000).length,0)
})

test("reliable before/after separates probable reposts from URL edits and respects actual call timestamps",()=>{
  const history=createCareerHistory()
  history.add("a",h(prior,old,"email"))
  history.add("a",hiringState("unavailable","2026-12-15T15:00:00Z",source))
  const scanned=history.attach("a",h(checked,current,"form"))
  assert.deepEqual(scanned.changes.map(x=>x.kind),["application","repost"])
  assert.equal(scanned.previousAt,prior)
  const t={...task,hiring:scanned}
  assert.equal(careerChanges(t,undefined,now).length,2)
  assert.deepEqual(afterCall(t,Date.parse("2026-12-15T18:00:00Z"),now).map(x=>x.kind),["repost"])
  assert.equal(afterCall(t,Date.parse("2026-12-16T09:30:00Z"),now).length,0)
  assert.deepEqual(history.attach("a",h(checked,{...old,url:current.url},"email")).changes,[])
  assert.deepEqual(history.attach("a",h(checked,{...current,url:old.url},"email")).changes,[])
  assert.equal(history.attach("b",h(checked,current,"form")).changes,undefined)
  assert.equal(history.attach("a",h("2027-12-16T11:00:00Z",current,"form")).changes,undefined)
})

test("changes survive a restart, resource outage and Riyadh day roll; matching uses company ID plus domain",async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),"daily-career-"))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const run=async(date,scan)=>{
    const worker=createTaskHiring({directory,now:()=>Date.parse(date),scan:async()=>scan})
    await worker.lookup([task]);await worker.idle()
    return (await worker.lookup([task])).get(task.companyId)
  }
  await run("2026-12-14T11:00:00Z",h("2026-12-14T11:00:00Z",old,"email"))
  await run(prior,hiringState("unavailable",prior,source))
  const scanned=await run(checked,h(checked,current,"form"))
  assert.equal(scanned.changes[0].kind,"application")
  assert.equal(scanned.changes[1].kind,"repost")
  const snapshots=JSON.parse(await readFile(path.join(directory,"career-history-v1.json"),"utf8"))
  assert.equal(snapshots.length,1)
  assert.equal(snapshots[0][1].length,1)
  assert.equal((await cachedTaskHiring(task,directory,now))?.status,"verified")
  assert.equal(await cachedTaskHiring({...task,domain:"other.org"},directory,now),undefined)
  assert.equal(await cachedTaskHiring({...task,companyId:"77"},directory,now),undefined)
  assert.equal(await cachedTaskHiring(task,directory,now+86_400_000),undefined)
})
