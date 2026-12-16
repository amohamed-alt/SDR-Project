import test from "node:test"
import assert from "node:assert/strict"
import {scanTaskHiring} from "../src/lib/task-hiring-source.ts"

const subject={company:"Acme Group",domain:"acme.org",career:"https://acme.org/careers",evidence:""}
const checked="2026-12-17T11:00:00Z"
const posting=(overrides={})=>'<script type = "application/ld+json; charset=utf-8">'+
  JSON.stringify({"@type":"JobPosting",datePosted:"2026-12-12",title:"HR Lead",hiringOrganization:{name:"Acme Group"},...overrides})+'</script>'
const visible='<main><h1>Sales Engineer</h1><span>Posted on: 15 December 2026</span>'+
  '<p>Job requirements</p><p>Apply by 2026-12-23</p><a href="/apply">Apply now</a></main>'
const detail="https://acme.org/en-US/job/sales-engineer/987654/"
async function run(pages,career=subject.career,home="") {
  const calls=[]
  const result=await scanTaskHiring({...subject,career},checked,async url=>{
    calls.push(url.href)
    return pages[url.href]||""
  },async()=>home)
  return {calls,result}
}

test("Arabic homepage and localized second board lead to the observed public vacancy, not a guessed URL",async()=>{
  const root="https://www.acme.org/ar/careers"
  const board="https://jobs.acme.org/ar-SA/careers/jobs/"
  const job="https://jobs.acme.org/ar-SA/careers/jobs/sales-engineer/42"
  const {calls,result}=await run({
    [root]:'<a href="'+board+'">استعرض جميع الوظائف المتاحة ←</a>',
    [board]:'<a href="sales-engineer/42">مهندس مبيعات</a>',
    [job]:posting()+'<p>أرسل سيرتك الذاتية إلى jobs@acme.org</p>'
  },"",'<a href="/ar/careers" aria-label="انضم إلينا"><svg></svg></a>')
  assert.deepEqual(calls,[root,board,job])
  assert.equal(result.jobs[0].url,job)
  assert.equal(result.applyUrl,job)
  assert.equal(result.sourceUrl,board)
  assert.equal(result.applyVia,"email")
  assert.deepEqual(result.journey.steps.map(x=>x.url),calls)
})

test("a single current first-party role with an explicit posting date and application action is evidence",async()=>{
  const {calls,result}=await run({
    [subject.career]:'<a href="'+detail+'">Sales Engineer</a>',
    [detail]:visible,
    "https://acme.org/apply":'<form>Submit application <input type="file" name="cv"></form>'
  })
  assert.deepEqual(calls,[subject.career,detail,"https://acme.org/apply"])
  assert.equal(result.status,"verified")
  assert.equal(result.applyVia,"form")
  assert.deepEqual(result.jobs,[{title:"Sales Engineer",url:detail,postedAt:"2026-12-15T00:00:00.000Z",location:""}])
  const arabic=visible.replace("Sales Engineer","برنامج تمهير").replace("Posted on: 15 December 2026","تاريخ النشر: ١٦ ديسمبر ٢٠٢٦")
    .replace("Job requirements","المهام").replace("Apply now","قدم الآن")
  const localized=await run({[detail]:arabic},detail)
  assert.equal(localized.result.graduate?.kind,"tamheer")
})

test("date borrowing, ambiguous dates, hidden jobs, expired or closed roles, and third-party listings stay unconfirmed",async()=>{
  for(const body of [
    visible.replace("Posted on","Last updated"),visible.replace("15 December 2026","15/12/2026"),
    visible.replace("15 December 2026","2026-02-31"),visible.replace("15 December 2026","yesterday"),
    visible.replace("2026-12-23","2026-11-30"),visible.replace("2026-12-23","Friday"),
    visible.replace("Apply now","Subscribe"),visible.replace("Job requirements","Newsletter"),
    visible.replace("/apply","https://other.org/apply"),visible+"<p>Applications are now closed</p>",
    visible.replace("<h1>","<h1 hidden>"),visible.replace("<h1>","<h1>Second job</h1><h1>"),
    visible.replace("<h1>","<span>On behalf of our client</span><h1>"),
    visible+posting({hiringOrganization:{name:"Different company"}}),
    visible+posting({validThrough:"2026-12-01"})
  ])assert.equal((await run({[detail]:body},detail)).result.jobs.length,0,body)
})

test("only self-contained article cards are evidence, adjacent dates and application links cannot be combined",async()=>{
  const card=visible.replaceAll("main","article").replaceAll("h1","h2")
  assert.equal((await run({[subject.career]:card})).result.activeJobs,1)
  const unmatched=card.replace("Posted on","Updated")+card.replace("Apply now","Details")
  assert.equal((await run({[subject.career]:unmatched})).result.activeJobs,0)
})

test("unsupported source, access and eligibility gaps are distinguishable from an empty board",async()=>{
  for(const [body,issue] of [
    [posting({datePosted:""}),"undated"],[posting({datePosted:"2026-02-02"}),"expired"],
    [posting({hiringOrganization:{name:"Other"}}),"ownership"],["Job is closed","closed"],
    ['<a href="https://other.org/index">Explore current openings</a>',"external"],
    ['<a href="/jobs/123">test</a>',"unreachable"],["Enable JavaScript","javascript"],["Access denied","access"]
  ]){
    const {result}=await run({[subject.career]:body})
    assert.equal(result.issue,issue)
    assert.notEqual(result.status,"empty")
  }
})

test("portal hints need strong labels and are sanitized, deduplicated and capped without third-party reads",async()=>{
  const external=Array.from({length:7},(_,i)=>'<a href="https://portal'+i+'.org/jobs?token=redact">Apply now</a>').join("")
  const body='<a href="https://wrong.org/jobs">LinkedIn</a><a href="https://wrong.org/">Apply for a loan</a>'+
    '<a href="https://127.0.0.1/jobs">Careers</a>'+external
  const {result,calls}=await run({[subject.career]:body})
  assert.deepEqual(calls,[subject.career])
  assert.deepEqual(result.discoveredPortals,Array.from({length:5},(_,i)=>"https://portal"+i+".org/jobs"))
  assert.equal(result.status,"unconfirmed")
})

test("deny account and action paths, nested navigation loops, encoded separators and foreign job details",async()=>{
  const paths=["/jobs/%64elete-me","/careers/logout","/jobs/%252e%252e","/jobs/list%2fwithdraw",
    "/admin/jobs/123","/jobs/%ff","https://other.org/job/engineer/12","https://acme.org.evil.org/jobs/123",
    "/careers/jobs/submit/123","/careers/jobs/withdraw/123"]
  const body=paths.map(path=>'<a href="'+path+'">Jobs</a>').join("")+'<a href="/careers">Careers</a>'
  assert.deepEqual((await run({[subject.career]:body})).calls,[subject.career])
})
