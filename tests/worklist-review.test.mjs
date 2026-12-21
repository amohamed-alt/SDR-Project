import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { ctaOffer, ctaHeaders, ctaArm, confirmedCta } from '../src/lib/cta-test.ts'
import { messageOption } from '../src/lib/message-options.ts'
import { reviewQueue, reviewOutcomes } from '../src/lib/worklist-review.ts'
import { trackTouch, trackOutcome, hookReport } from '../src/lib/workspace-hooks.ts'

const now = Date.parse('2026-12-16T08:00:00Z')
const day = 86400000
const raw = { owner:'marita', id:'1', companyId:'19', contactId:'38', firstName:'Noor',
  country:'Saudi Arabia', sector:'technology', email:'signup@example.test', kind:'new', title:'HR Manager',
  onlineSource:false, status:'NOT_STARTED', due:new Date(now-3600000).toISOString(), lastContacted:'' }
const row = (id, data={}, display={}) => ({
  id, raw: {...raw,id,...data}, online:true, started:false, followup:false, ...display
})

test('end-of-day review separates roles, conflicts, replies, pending commitments and missing fields', () => {
  const rows = [
    row('1', {}, {followup:true}), row('1', {}, {followup:true}),
    row('2',{due:new Date(now+day).toISOString()},{followup:true}),
    row('3',{contactId:'44',trials:{replied:true,evidence:{value:'declined'}}},{followup:true}),
    row('4',{contactId:'40',companyId:'80',doNotContact:true}),
    row('5',{contactId:'60',companyId:'80',title:'',leadStatus:'IN_PROGRESS'}, {started:true}),
    row('6',{contactId:'80',companyId:'80',ownershipConflict:true}),
    row('7',{contactId:'',companyId:''}),
    row('8',{contactId:'81',companyId:'90',status:'COMPLETED'}),
  ]
  const {result} = reviewQueue(rows,now)
  assert.deepEqual(result.data.map(r=>r.task.id),['4','5','6','7'])
  assert.deepEqual(result.roles.map(r=>r.task.id),['5'])
  assert.equal(result.next.length,3)
  assert.match(result.next.find(r=>r.task.id==='3').reason,/Declined/)
  assert.match(result.next.find(r=>r.task.id==='1').reason,/another is scheduled/)
  assert.match(result.next.find(r=>r.task.id==='5').reason,/In progress/)
})

test('contact-only reviews surface Gmail receipts without grouping unlinked companies', () => {
  const contact = { companyId: '', contactOnly: true }
  const {result} = reviewQueue([
    row('1', { ...contact, mailReceipt: 'retry' }),
    row('2', { ...contact, contactId: '39' }, {followup: true}),
    row('3', { companyId: '' }),
  ], now)
  assert.deepEqual(result.roles, [])
  assert.deepEqual(result.next.map(r => r.task.id), ['2'])
  assert.match(result.data.find(r => r.task.id === '1').reason, /receipt/)
  assert.match(result.data.find(r => r.task.id === '3').reason, /links/)
})

test('online lead review deduplicates by contact, retains unknowns and keeps later demo requests separate', () => {
  const lead={onlineSource:true,inboundCreatedAt:new Date(now-day*2).toISOString()}
  const rows=[
    row('1',{...lead,firstEngagementMs:day}), row('2',{...lead,firstEngagementMs:day}),
    row('3',{...lead,contactId:'39',firstEngagementMs:day+1}),
    row('4',{...lead,contactId:'40'}),
    row('5',{...lead,contactId:'41',inboundCreatedAt:new Date(now-3600000).toISOString()}),
    row('6',{...lead,contactId:'42',firstEngagementMs:0,form:{kind:'demo',at:new Date(now-30000).toISOString()}}),
    row('7',{...lead,contactId:'43',onlineSource:undefined}),
    row('8',{...lead,contactId:'44',doNotContact:true}),
  ]
  const {result,sla}=reviewQueue(rows,now)
  assert.deepEqual(sla,{met:2,late:1,unknown:2})
  assert.equal(result.online.length,5)
  assert.match(result.online.find(r=>r.task.id==='4').reason,/check missing timing/)
  assert.match(result.online.find(r=>r.task.id==='5').reason,/23h/)
  assert.match(result.online.find(r=>r.task.id==='6').reason,/Later demo request/)
})

test('opt-in CTA assigns a stable company arm and changes just the question on eligible first-touch email',()=>{
  for(const companyId of ['1','4','90071992547409930'])for(const lang of ['ar','en'])for(const owner of ['daniel','marita']){
    const task={...raw,owner,companyId}
    const before=messageOption(task,'email',lang,'scene','example')
    const {receipt,ask}=ctaOffer(task,lang,before)
    assert.equal(receipt.subject,before.subject)
    assert.equal(receipt.body,before.body.replace(before.ask,ask))
    assert.equal(receipt.arm,ctaArm(companyId))
    assert.equal(ctaArm('1'),'A')
    assert.equal(ctaArm('4'),'B')
    const draft={subject:receipt.subject,body:receipt.body}
    const marker=ctaHeaders(task,lang,draft,receipt)['x-workspace-cta-test']
    assert.equal(marker,'v1-'+receipt.arm+'-'+lang)
    assert.deepEqual(ctaHeaders(task,lang,before,receipt),{})
    assert.deepEqual(ctaHeaders(task,lang,draft),{})
    assert.deepEqual(ctaHeaders(task,lang,{...draft,subject:'edited'},receipt),{})
    assert.deepEqual(ctaHeaders({...task,id:'3'},lang,draft,receipt),{})
    assert.deepEqual(ctaHeaders({...task,email:'changed@example.test'},lang,draft,receipt),{})
    assert.deepEqual(ctaHeaders(task,lang==='en'?'ar':'en',draft,receipt),{})
    const send={...draft,companyId,channel:'email',ctaTest:marker}
    assert.deepEqual(confirmedCta(owner,send),{arm:receipt.arm,lang})
    assert.equal(confirmedCta(owner,{...send,companyId:receipt.arm==='A'?'4':'1'}),undefined)
    assert.equal(confirmedCta(owner,{...send,body:before.body}),undefined)
    assert.equal(confirmedCta(owner,{...send,channel:'linkedin'}),undefined)
    assert.equal(confirmedCta(owner,{...send,ctaTest:null}),undefined)
  }
  const sample=messageOption(raw,'email','en','detail','example')
  for(const blocked of [{kind:'followup'},{onlineSource:true},{doNotContact:true},{companyId:''},{ownershipConflict:true},
    {emailOptOut:true},{contactId:''},{trials:{replied:true}},{form:{kind:'demo'}},
    {lastContacted:undefined},{lastContacted:'2026-12-15'},{status:'IN_PROGRESS'}]){
    assert.equal(ctaOffer({...raw,...blocked},'en',sample),undefined)
  }
  assert.equal(ctaOffer(raw,'en',{...sample,body:'Can we talk? Can we meet?'}),undefined)
})

test('only confirmed matching CTA sends appear in the corresponding owner and language results',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'sdr-cta-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const before=messageOption(raw,'email','en','scene','example')
  const {receipt}=ctaOffer(raw,'en',before)
  const send={companyId:raw.companyId,contactId:raw.contactId,taskId:raw.id,channel:'email',
    body:receipt.body,subject:receipt.subject,ctaTest:ctaHeaders(raw,'en',receipt,receipt)['x-workspace-cta-test']}
  assert.deepEqual(await hookReport(root),[])
  await trackTouch(raw.owner,send,root)
  await trackTouch(raw.owner,send,root)
  await trackOutcome(raw.owner,raw.contactId,'positive','email',root,undefined,{companyId:raw.companyId,at:Date.now()})
  await trackTouch(raw.owner,{...send,contactId:'555',ctaTest:undefined},root)
  const stats=await hookReport(root)
  assert.equal(stats.length,2)
  assert.doesNotMatch(JSON.stringify(stats),/Noor|@example|interview feedback|contactId/)
  const {compare,signals}=reviewOutcomes(stats,raw.owner)
  assert.equal(signals.replies,1)
  assert.equal(compare.length,1)
  const testRow=compare[0].arms[receipt.arm]
  assert.equal(testRow.sent,1)
  assert.equal(testRow.positive,1)
  assert.equal(testRow.fullWindow,0)
  assert.deepEqual(reviewOutcomes(stats,'daniel').compare,[])
  assert.deepEqual(await hookReport(root,undefined,true,true),[])
})
