import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server.js'
import { SESSION, issueSession, rotateCode } from '../src/lib/workspace-auth.ts'
import { createWorkspaceTaskStore } from '../src/lib/workspace-task-store.ts'
import { SDR_OWNERS } from '../src/lib/sdr-owners.ts'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  ensureTeamHiring, readTeamHiringStatus, teamHiringDay, teamHiringEnabled,
} from '../src/lib/team-hiring-schedule.ts'

const day = '2026-12-18' // Friday, intentionally includes non-working days.
const at = time => () => Date.parse(day+'T'+time+':00+03:00')
const owners = ['marita','daniel','ursula','zein']
async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(),'sdr-team-hiring-'))
  t.after(() => rm(dir,{force:true,recursive:true}))
  return dir
}
function task(owner, id, extra={}) {
  return { owner, id:String(id), status:'NOT_STARTED', company:'Example Industries', domain:'example.org',
    companyId:String(id+7000), contactId:String(id+2000), due:day+'T23:59:59.999+03:00',
    ats:{linked:true}, insights:true, doNotContact:false, ...extra }
}
function proof(extra={}) {
  return { status:'verified', jobs:[{title:'Test'}], checkedAt:new Date(at('01:15')()).toISOString(),
    applyVia:'form', applyUrl:'https://example.org/apply', ...extra }
}
function source(overrides={}) {
  return {
    sleep:async()=>{}, reviews:async()=>{},
    list:async owner=>({owner, after:null,tasks:[task(owner,owners.indexOf(owner)+1)]}),
    scan:async tasks=>new Map(tasks.map(t=>[t.companyId,proof()])),
    apply:async()=>2,
    ...overrides,
  }
}

test('requires production Node + configured portal, supports kill switch, never starts in tests or demo',t=>{
  const original = process.env
  t.after(()=>{process.env=original})
  const base={NODE_ENV:'production',NEXT_RUNTIME:'nodejs',HUBSPOT_PRIVATE_APP_TOKEN:'test'}
  process.env={...base}
  assert.equal(teamHiringEnabled(),true)
  for (const invalid of [{NODE_ENV:'development'},{NEXT_RUNTIME:'edge'},{HUBSPOT_PRIVATE_APP_TOKEN:''},
    {SDR_DAILY_CAREERS:'false'},{DEMO_MODE:'true'},{NODE_TEST_CONTEXT:'child-v8'}]) {
    process.env={...base,...invalid}
    assert.equal(teamHiringEnabled(),false)
  }
})

test('daily Riyadh tick runs once across concurrent workers, refresh adds only new companies',async t=>{
  const dir=await folder(t)
  const scanned=[], applied=[], pages=[]
  let extra=false
  const run=clock=>ensureTeamHiring(async()=>source({
    list:async(owner,scope,cursor,cutoff,stable)=>{
      pages.push({owner,scope,cursor,cutoff,stable})
      const id=owners.indexOf(owner)+1
      return { owner, after:null, tasks:[task(owner,id),task(owner,id+100,{companyId:String(id+7000)}),
        ...(extra&&owner==='zein'?[task(owner,987)]:[])] }
    },
    scan:async tasks=>{
      scanned.push(tasks.map(t=>t.owner))
      return new Map(tasks.map(t=>[t.companyId,proof()]))
    },
    apply:async task=>{applied.push(task.companyId);return 3},
  }),dir,at(clock))
  await run('01:14')
  assert.equal(await readTeamHiringStatus(day,dir),null)
  await Promise.all([run('01:15'),run('01:15')])
  await run('08:04')
  assert.equal(pages.length,4)
  for (const p of pages) {
    assert.equal(p.scope,'overdue')
    assert.equal(p.stable,true)
    assert.equal(p.cutoff.toISOString(),'2026-12-18T21:00:00.000Z')
  }
  assert.deepEqual(scanned,[owners])
  let status=await readTeamHiringStatus(day,dir)
  assert.equal(status.state,'finished')
  assert.equal(status.companies,4)
  for (const owner of owners) assert.deepEqual(status.owners[owner],{
    state:'finished',tasks:2,companies:1,updated:1,fields:3,errors:0,checked:1,jobs:1,methods:1,unavailable:0,
  })
  extra=true
  await run('08:05')
  await run('23:59')
  assert.deepEqual(scanned,[owners,['zein']])
  assert.equal(new Set(applied).size,5)
  assert.equal(applied.length,5)
  status=await readTeamHiringStatus(day,dir)
  assert.equal(status.companies,5)
  assert.equal(status.owners.zein.updated,2)
  assert.equal(status.owners.zein.fields,6)
  assert.equal(status.owners.zein.tasks,3)
  assert.equal(pages.length,8)
  const saved=await readFile(join(dir,day+'.json'),'utf8')
  assert.doesNotMatch(saved,/example\.org|Example Industries|companyId|contactId|applyUrl|taskId/i)
  assert.doesNotMatch(JSON.stringify(status),/[a-f0-9]{64}/)
})

test('late startup includes overdue tasks, deduplicates shared accounts, declines unsafe and held associations',async t=>{
  const dir=await folder(t)
  const cases=[
    {due:'2026-12-18T21:00:00Z'},{due:''},{status:'COMPLETED'},{status:'unknown'},{owner:'daniel'},
    {contactId:''},{companyId:'0'},{id:'x'},{ats:{linked:false}},{ats:undefined},{insights:false},
    {ownershipConflict:true},{companyLeadStatus:'UNQUALIFIED'},{leadStatus:'UNQUALIFIED'},
    {workspaceStop:{key:'hold',crmBlocked:false}},{doNotContact:true},{domain:'localhost'},{domain:'linkedin.com'},{domain:'bayt.com'},
    {hiringReview:{status:'held'}},{hiringReview:{status:'unavailable'}},
  ]
  const scanned=[], applied=[]
  await ensureTeamHiring(async()=>source({
    list:async(owner,scope,cursor)=>({
      owner,after:owner==='marita'&&!cursor?'999':null,
      tasks:owner==='marita'&&!cursor?cases.map((v,i)=>task(owner,i+1,v)):
        [task(owner,100+owners.indexOf(owner),{companyId:'888',due:'2026-02-01T04:00Z'}),
          task(owner,909)],
    }),
    reviews:async tasks=>{for(const t of tasks)if(t.id==='909')t.hiringReview={status:'held'}},
    scan:async tasks=>{scanned.push(...tasks.map(t=>t.id));return new Map([['888',proof()]])},
    apply:async task=>{applied.push(task.companyId);return 1},
  }),dir,at('16:20'))
  assert.deepEqual(scanned,['100'])
  assert.deepEqual(applied,['888'])
  const status=await readTeamHiringStatus(day,dir)
  assert.equal(status.companies,1)
  assert.equal(status.state,'finished')
  for (const k of owners) assert.equal(status.owners[k].checked,1)
  assert.equal(Object.values(status.owners).reduce((sum,v)=>sum+v.fields,0),1)
})

test('isolates a failed owner, stale checks and failed field fill while preserving useful results',async t=>{
  const dir=await folder(t)
  const writes=[]
  await ensureTeamHiring(async()=>source({
    list:async owner=>{
      if(owner==='daniel')throw Error('secret')
      return {owner,after:null,tasks:[task(owner,owners.indexOf(owner)+1)]}
    },
    scan:async tasks=>new Map(tasks.map(t=>[t.companyId,proof(
      t.owner==='marita'?{checkedAt:'2026-12-17T20:59:59Z'}:
      t.owner==='ursula'?{status:'unavailable',jobs:[]}:
      {status:'unconfirmed',jobs:[]}
    )])),
    apply:async t=>{writes.push(t.owner);throw Error('not confirmed')},
  }),dir,at('15:00'))
  const s=await readTeamHiringStatus(day,dir)
  assert.equal(s.state,'partial')
  assert.equal(s.owners.daniel.state,'failed')
  assert.equal(s.owners.marita.state,'partial')
  assert.equal(s.owners.ursula.unavailable,1)
  assert.equal(s.owners.zein.methods,1)
  assert.equal(s.owners.zein.errors,1)
  assert.equal(s.owners.zein.updated,0)
  assert.deepEqual(writes,['zein'])
  assert.doesNotMatch(JSON.stringify(s),/secret|not confirmed/)
})

test('a failed batch leaves a visible gap and another batch can finish', async t=>{
  const dir=await folder(t)
  const groups=[]
  await ensureTeamHiring(async()=>source({
    list:async owner=>({owner,after:null,tasks:Array.from({length:9},(_,i)=>task(owner,owners.indexOf(owner)*100+i+1))}),
    scan:async tasks=>{
      groups.push(tasks.map(t=>t.owner))
      if(groups.length===1)throw Error()
      return new Map(tasks.map(t=>[t.companyId,proof()]))
    },
  }),dir,at('01:16'))
  assert.deepEqual(groups.map(g=>g.length),[28,8])
  assert.deepEqual(groups[0].slice(0,4),owners)
  const s=await readTeamHiringStatus(day,dir)
  assert.equal(s.state,'partial')
  for(const k of owners)assert.equal(s.owners[k].checked,2)
})

test('interrupted startup recovers, malformed coverage cannot be trusted or replayed',async t=>{
  const dir=await folder(t)
  await assert.rejects(ensureTeamHiring(async()=>{throw Error('interrupted')},dir,at('01:20')))
  assert.equal((await readTeamHiringStatus(day,dir)).state,'running')
  await ensureTeamHiring(async()=>source(),dir,at('01:21'))
  assert.equal((await readTeamHiringStatus(day,dir)).state,'finished')
  await writeFile(join(dir,day+'.json'),'{}')
  assert.equal(await readTeamHiringStatus(day,dir),null)
  assert.equal(await readTeamHiringStatus('../'+day,dir),null)
  await assert.rejects(ensureTeamHiring(async()=>source(),dir,at('10:00')))
  assert.equal(teamHiringDay(Date.parse('2026-12-17T21:00:00Z')),day)
})

test('morning retries inconclusive checks and unconfirmed writes once, leaves successful writes alone', async t=>{
  const dir=await folder(t)
  const batches=[],writes=[]
  let morning=false
  const run=clock=>ensureTeamHiring(async()=>source({
    scan:async(tasks,retry)=>{
      batches.push([tasks.map(t=>t.owner),retry])
      return new Map(tasks.map(t=>[t.companyId,!morning&&t.owner==='daniel'?proof({status:'unavailable'}):proof()]))
    },
    apply: async t=>{
      writes.push(t.owner)
      if (!morning && t.owner==='zein')throw Error()
      return 2
    }
  }),dir,at(clock))
  await run('01:30')
  morning=true
  await run('08:10')
  await run('17:30')
  assert.deepEqual(batches,[[owners,false],[['daniel','zein'],true]])
  assert.deepEqual(writes,['marita','ursula','zein','daniel','zein'])
  const status=await readTeamHiringStatus(day,dir)
  assert.equal(status.state,'finished')
  assert.equal(status.companies,4)
  for (const row of Object.values(status.owners)) {
    assert.equal(row.updated,1)
    assert.equal(row.fields,2)
    assert.equal(row.errors,0)
  }
})

test('a new company hold while a public scan runs suppresses its update', async t=>{
  const dir=await folder(t)
  let hold=false
  const applied=[]
  await ensureTeamHiring(async()=>source({
    reviews:async tasks=>{if(hold)for (const task of tasks)if (task.owner==='marita') task.hiringReview={status:'held'}},
    scan:async tasks=>{hold=true;return new Map(tasks.map(t=>[t.companyId,proof()]))},
    apply:async t=>{applied.push(t.owner);return 0},
  }),dir,at('01:30'))
  assert.deepEqual(applied,['daniel','ursula','zein'])
  assert.equal((await readTeamHiringStatus(day,dir)).state,'partial')
})

test('team status is private, manager only, and a read never runs the scanner',async t=>{
  const aliases=registerHooks({resolve(id,context,next) {
    if(id.startsWith('@/lib/'))return next('../src/'+id.slice(2)+'.ts',{...context,parentURL:import.meta.url})
    return next(id,context)
  }})
  const {GET}=await import('../src/app/api/workspace/worklist/team-hiring/route.ts').finally(()=>aliases.deregister())
  const dir=await folder(t)
  const original=process.env
  t.after(()=>{process.env=original})
  const pwd=randomBytes(24).toString('hex')
  process.env={...original,SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:pwd,DEMO_MODE:'false'}
  const request=session=>GET(new NextRequest('https://example.invalid/team-hiring',{
    headers:session?{cookie:SESSION+'='+session}:{},
  }))
  const admin=issueSession('manager',pwd),rep=issueSession('marita',rotateCode('marita'))
  const before=await readdir(dir,{recursive:true})
  assert.equal((await request()).status,401)
  assert.equal((await request(rep)).status,403)
  const response=await request(admin)
  assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'),/no-store/)
  const payload=await response.json()
  assert.equal(payload.status,null)
  assert.equal(payload.scheduledAt,'01:15')
  assert.equal(payload.refreshAt,'08:05')
  assert.deepEqual(await readdir(dir,{recursive:true}),before)
})

test('real worklist reader keeps the cursor stable and skips ambiguous or stale associations', async t=>{
  const dir=await folder(t)
  const original=process.env
  t.after(()=>{process.env=original})
  process.env={...original,SDR_WORKSPACE_DIR:dir}
  const rep=SDR_OWNERS.marita.ownerId
  const queries=[],scanned=[]
  const store=createWorkspaceTaskStore({
    availablePropertyNames:async()=>new Set(['associatedcompanyid','do_not_contact']),
    searchWorkspacePage:async(kind,props,filters,sort)=>{
      const values=Object.fromEntries(filters.map(f=>[f.propertyName,f.value]))
      if(values.hubspot_owner_id!==rep)return{results:[],total:0}
      queries.push({values,sort})
      const ids=values.hs_object_id ? ['31','32','33','34','35','36','37'] : ['30']
      return {results:ids.map(id=>({id})),total:values.hs_object_id?7:8}
    },
    batchRead:async(kind,ids)=>ids.map(id=>({id,properties:
      kind==='tasks'?{
        hubspot_owner_id:id==='31'?SDR_OWNERS.daniel.ownerId:rep,
        hs_task_status:id==='32'?'COMPLETED':'IN_PROGRESS',
        hs_timestamp:id==='33'?'2026-12-18T21:00:00.000Z':'2026-12-18T20:59:59.999Z',
      }:kind==='contacts'?{associatedcompanyid:id==='17'?'21':'20',do_not_contact:id==='15'?'true':'false'}:
        {name:'Testing Inc',domain:'example.org'},
    })),
    readAssociations:async(from,to,ids)=>new Map(ids.map(id=>[id,to==='contacts'?
      id==='34'?['11','12']:id==='35'?['15']:id==='37'?['17']:['10']:
      id==='36'?['20','21']:id==='37'?['21']:['20']])),
  },dir)
  await ensureTeamHiring(async()=>source({
    list:store.list,
    scan:async tasks=>{scanned.push(...tasks.map(t=>t.id));return new Map(tasks.map(t=>[t.companyId,proof()]))},
  }),dir,at('03:00'))
  assert.equal(queries.length,2)
  assert.equal(queries[0].sort,'hs_object_id')
  assert.equal(queries[1].values.hs_object_id,'30')
  assert.equal(queries[0].values.hs_timestamp,String(Date.parse('2026-12-18T21:00Z')))
  assert.deepEqual(scanned,['30','37'])
  const status=await readTeamHiringStatus(day,dir)
  assert.equal(status.owners.marita.tasks,2)
  assert.equal(status.companies,2)
})
