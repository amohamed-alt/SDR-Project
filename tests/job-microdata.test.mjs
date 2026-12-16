import test from "node:test"
import assert from "node:assert/strict"
import { scanTaskHiring } from "../src/lib/task-hiring-source.ts"

const s={company:"Acme",domain:"acme.org",career:"https://acme.org/careers",evidence:""}
const now="2026-12-16T12:00:00Z"
const card='<article itemscope itemtype="https://schema.org/JobPosting">'+
  '<h2 itemprop="title">برنامج تمهير</h2><time itemprop="datePosted" datetime="2026-12-15"></time>'+
  '<meta itemprop="validThrough" content="2026-12-22"><link itemprop="url" href="/jobs/123?track=hidden">'+
  '<div itemprop="hiringOrganization" itemscope itemtype="http://schema.org/Organization">'+
  '<span itemprop="name">Acme</span><link itemprop="url" href="https://acme.org/"></div></article>'
const scan=html=>scanTaskHiring(s,now,async url=>{
  assert.equal(url.href,s.career)
  return html
})

test("a dated employer microdata posting is verified through the same scanner",async()=>{
  const r=await scan(card)
  assert.equal(r.status,"verified")
  assert.equal(r.graduate.kind,"tamheer")
  assert.equal(r.jobs[0].url,"https://acme.org/jobs/123")
  assert.equal(r.newJobs7d,1)
})
test("missing, mixed, stale, foreign and closed job evidence cannot trigger",async()=>{
  for(const html of [
    card.replace("Acme","Competitor"),card.replace("https://acme.org/","https://other.org/"),
    card.replace("/jobs/","https://other.org/jobs/"),card.replace("/jobs/123","/jobs/delete"),
    card.replace("2026-12-22","2026-12-01"),card.replace("2026-12-15","2026-12-30"),
    card.replace("2026-12-15","2026-10-01"),card.replace("datePosted","dateModified"),
    card.replace("datePosted","dateModified")+card.replace("title","name"),
    "<template>"+card+"</template>","<!--"+card+"-->",card+"Applications are closed",
    card.replace("hiringOrganization","sponsor"),card.replace("article itemscope","article hidden itemscope")
  ]){
    assert.equal((await scan(html)).jobs.length,0,html)
  }
})
