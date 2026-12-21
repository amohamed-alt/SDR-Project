import test from 'node:test'
import assert from 'node:assert/strict'
import {reserveDay,dayKey} from '../src/lib/day-capacity.ts'
import {repTemplates} from '../src/lib/rep-templates.ts'
import {contactHistory} from '../src/lib/workspace-history.ts'
test('KSA midnight and 100 open tasks block future additions but allow same-day moves',async()=>{
 const due='2099-02-01T21:00:00.000Z'
 assert.equal(dayKey(Date.parse(due)),'2099-02-02')
 let total=100
 const crm={searchWorkspacePage:async()=>({total})}
 const run=async()=>42
 await assert.rejects(reserveDay(crm,'marita',due,'',run),/insufficient room/)
 assert.equal(await reserveDay(crm,'marita',due,'2099-02-02T10:00:00Z',run),42)
 total=99
 await assert.rejects(reserveDay(crm,"marita",due,"",run,2),/insufficient room/)
 assert.equal(await reserveDay(crm,'marita',due,'',run),42)
})
test('all three drafts include a greeting in each language',()=>{
 for(const ar of [true,false]){
  const drafts=repTemplates('Sam','Acme',ar)
  assert.equal(drafts.length,3)
  assert.ok(drafts.every(t=>t.body.includes('Sam')&&t.subject))
 }
})
test('contact timeline sorts records and reports missing channels',async()=>{
 const crm={readAssociations:async(_,kind,id)=>new Map([[id[0],[kind]]]),batchRead:async kind=>kind==='emails'?[]:[{id:kind,properties:{hs_timestamp:kind==='notes'?'2025-01-01':'2024-01-01'}}]}
 const h=await contactHistory(crm,{contactId:'1',companyId:''},true)
 assert.equal(h.incomplete,true)
 assert.equal(h.timeline[0].kind,'Note')
 assert.equal(h.timeline.length,3)
})
