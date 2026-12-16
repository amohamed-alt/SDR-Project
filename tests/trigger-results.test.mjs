import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {trackTouch,trackOutcome,hookReport} from '../src/lib/workspace-hooks.ts'
import {bookingReviews,saveSalesReview} from '../src/lib/meeting-feedback.ts'
import {hiringBrief,hiringDraft} from '../src/lib/recruiting-brief.ts'
import {triggerStamp} from '../src/lib/trigger-snapshot.ts'
import {triggerResults} from '../src/lib/trigger-results.ts'
import {createTaskHiring} from '../src/lib/task-hiring.ts'
import {recordHiringReview} from '../src/lib/hiring-review.ts'

const day=86400000
const start=Date.parse('2026-12-16T09:00:00Z')
const options={days:7,mature:false,group:'used'}
const task={
  id:'20',insights:true,owner:'marita',contactId:'101',companyId:'201',country:'Saudi Arabia',
  company:'Private Co',firstName:'Noor',title:'Recruiter',sector:'technology',doNotContact:false,
  lastContacted:'',kind:'new',status:'NOT_STARTED',
  ats:{linked:true,status:'',vendor:'',careerUrl:'https://acme.org/careers',evidenceUrl:''},
  hiring:{
    checkedAt:new Date(start-500).toISOString(),status:'verified',activeJobs:1,newJobs7d:1,
    jobs:[{title:'Office Manager',url:'https://acme.org/jobs/23',postedAt:new Date(start-day).toISOString(),location:''}],
    sourceUrl:'https://acme.org/jobs',applyVia:'email',applyUrl:'https://acme.org/jobs/23',
  },
}
const target={taskId:task.id,contactId:task.contactId,companyId:task.companyId}
const draft=(channel,lang='en')=>hiringDraft(task,hiringBrief(task,start),lang,channel,'email')
const message={...target,channel:'email',body:draft('email').body,subject:draft('email').subject}
const call={...target,channel:'call',at:start+1,body:'job',activityId:'924788'}
const booking={companyId:task.companyId,id:'1001',ownerId:'42'}

async function setup(t) {
  const root=await mkdtemp(path.join(os.tmpdir(),'triggers-'))
  const env=process.env
  process.env={...env,GOOGLE_TOKEN_ENCRYPTION_KEY:'3'.repeat(64),DEMO_MODE:'false'}
  t.after(async()=>{process.env=env;await rm(root,{recursive:true,force:true})})
  t.mock.method(Date,'now',()=>start)
  const set=n=>Date.now.mock.mockImplementation(()=>start+n)
  const meeting={id:booking.id,properties:{hs_meeting_end_time:String(start+60000),hs_meeting_outcome:'COMPLETED',hubspot_owner_id:booking.ownerId}}
  const crm={
    batchRead:async kind=>kind==='contacts'?[{id:'101',properties:{firstname:'Noor'}}]:[meeting],
    readAssociations:async()=>new Map([[booking.id,['101']]]),listOwners:async()=>[],
  }
  const send=(m=message,who=task)=>trackTouch('marita',m,root,false,who)
  const report=(filters={},client=crm)=>triggerResults('marita',{...options,...filters},client,root)
  return {root,set,crm,send,report,meeting}
}

test('a recommendation alone never proves use, in either language',()=>{
  for(const channel of ['linkedin','whatsapp','email'])for(const language of ['ar','en']){
    const body=draft(channel,language).body
    const stamp=triggerStamp(task,channel,body,start)
    assert.equal(stamp.recommended.key,'job')
    assert.equal(stamp.recommended.postedAt,start-day)
    assert.equal(stamp.used.key,'email')
    assert.equal(stamp.proof,'body')
    assert.equal(triggerStamp(task,channel,body+' changed',start).used,undefined)
  }
  assert.equal(triggerStamp(task,'call','ats',start).used,undefined)
  assert.equal(triggerStamp(task,'call','job',start+2*day).used,undefined)
  assert.equal(triggerStamp({...task,hiringReview:{status:'held'}},'call','job',start).proof,'missing')
})

test('graduate programs and application changes retain their own verified source',()=>{
  const url=task.hiring.applyUrl
  const subject={...task,hiring:{...task.hiring,
    graduate:{kind:'tamheer',title:'Tamheer',url,postedAt:new Date(start-day).toISOString()},
    changes:[{kind:'application',previousAt:new Date(start-day).toISOString(),previousUrl:url,url,before:'CV form',after:'HR email'}],
  }}
  const brief=hiringBrief(subject,start)
  for(const name of ['graduate','routeChange']){
    const body=hiringDraft(subject,brief,'en','email',name).body
    const {used}=triggerStamp(subject,'email',body,start)
    assert.equal(used.key,name)
    assert.equal(used.source,'careers')
    assert.equal(used.checkedAt,start-500)
  }
})

test('replayed provider and poll receipts do not invent a spoken opening or new booking',async t=>{
  const {root,report,set}=await setup(t)
  set(10000)
  await Promise.all([0,1,2].map(()=>trackTouch('marita',{...call,body:''},root,null,task)))
  const summary=(await report({channel:'call'})).current
  assert.equal(summary.totals.touches,1)
  assert.equal(summary.totals.declared,0)
  assert.equal(summary.groups[0].key,'unknown')
  assert.equal((await report({group:'recommended'})).current.groups[0].key,'job')
  set(15*day)
  await trackOutcome('marita','101','meeting',undefined,root,booking)
  assert.equal((await report({days:30})).current.totals.booked,0)
})

test('a confirmed touch persists without identifying content, scoped by rep, company, period, channel and market',async t=>{
  const {root,set,send,report,crm}=await setup(t)
  await send()
  await send()
  await send({...message,taskId:'21',body:'edited'},{...task,id:'21'})
  await send({...message,taskId:'22',companyId:undefined})
  await trackOutcome('marita','101','positive','email',root,undefined,{companyId:'201',at:start})
  const r=await report()
  assert.equal(r.current.totals.touches,2)
  assert.equal(r.current.totals.companies,1)
  assert.equal(r.current.totals.positive,1)
  assert.equal(r.current.totals.matched,1)
  assert.equal(r.current.totals.unmatched,1)
  assert.equal(r.current.multiple,1)
  assert.equal(r.missingCompany,1)
  assert.ok(r.current.groups.some(x=>x.key==='email'))
  assert.deepEqual(r.markets,['SA','UNKNOWN'])
  const dir=path.join(root,'hooks-v1','sent')
  const files=await Promise.all((await readdir(dir)).map(f=>readFile(path.join(dir,f),'utf8')))
  assert.doesNotMatch(files.join('')+JSON.stringify(r),/Noor|Office Manager|acme\.org|Private Co|contactId|companyId|subject|taskId/)
  assert.equal((await report({group:'recommended'})).current.groups[0].recentJobs,1)
  assert.equal((await report({market:'EG'})).current.totals.companies,0)
  assert.equal((await report({channel:'call'})).current.totals.companies,0)
  assert.equal((await triggerResults('daniel',options,crm,root)).current.totals.companies,0)
  assert.equal((await report({mature:true})).current.totals.companies,0)
  set(8*day)
  assert.equal((await report()).previous.totals.companies,1)
  set(15*day)
  assert.equal((await report({mature:true})).current.totals.open,0)
  assert.equal((await report({mature:true})).current.totals.companies,1)
})

test('a later connected call earns a booking only once and replies still attach to the written channel',async t=>{
  const {root,set,send,report,crm,meeting}=await setup(t)
  await send()
  set(10)
  await send(call)
  await send({...call,body:''})
  await send({...call,activityId:'4242',companyId:'999'})
  await trackOutcome('marita','101','meeting',undefined,root,booking)
  await trackOutcome('marita','101','reply','email',root,undefined,{companyId:'201',at:start+10})
  set(3600000)
  const r=(await report()).current
  assert.equal(r.totals.touches,2)
  assert.equal(r.totals.declared,1)
  assert.equal(r.totals.held,1)
  assert.equal(r.totals.pending,1)
  assert.equal(r.groups.find(g=>g.key==='email').replied,1)
  assert.equal(r.groups.find(g=>g.key==='job').booked,1)
  const written=await hookReport(root,crm)
  assert.equal(written[0].sent,1)
  assert.equal(written[0].meetings,0)
  const [row]=(await bookingReviews(crm,root)).rows
  assert.equal((await saveSalesReview({key:row.key,end:row.end,revision:0,decision:'qualified',confirm:true},crm,root)).ok,true)
  const after=(await report()).current.totals
  assert.equal(after.qualified,1)
  assert.equal(after.pending,0)
  const down=(await report({},{...crm,batchRead:async()=>{throw Error('offline')}})).current.totals
  assert.deepEqual([down.booked,down.held,down.qualified,down.unverified],[1,0,0,1])
  meeting.properties.hs_meeting_outcome='NO_SHOW'
  const stale=(await report()).current.totals
  assert.deepEqual([stale.noShows,stale.held,stale.qualified],[1,0,0])
})

test('fresh server lookups rejoin the local daily snapshot and honor corrections across tasks',async t=>{
  const {root,send,report}=await setup(t)
  process.env.SDR_DAILY_CAREERS='true'
  t.mock.method(globalThis,'fetch',async()=>{throw Error('no network')})
  const bare={...task,hiring:undefined,domain:'acme.org',due:new Date(start).toISOString()}
  const daily=createTaskHiring({directory:root,scan:async()=>task.hiring})
  await daily.lookup([bare])
  await daily.idle()
  await send(message,bare)
  assert.equal((await report()).current.totals.matched,1)
  const hold=await recordHiringReview(bare,'marita',{owner:'marita',preview:false},{
    ...target,revision:0,correction:'noEmail',source:'buyer',confirm:true,
  },root)
  assert.equal(hold.code,200)
  await send({...message,taskId:'25'},{...bare,id:'25'})
  const after=(await report()).current.totals
  assert.deepEqual([after.matched,after.missing],[1,1])
  assert.equal(globalThis.fetch.mock.calls.length,0)
})
