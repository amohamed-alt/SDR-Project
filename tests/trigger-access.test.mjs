import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {randomBytes} from 'node:crypto'
import {mkdtemp,rm,readdir} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {NextRequest} from 'next/server.js'
import {issueSession,rotateCode,SESSION} from '../src/lib/workspace-auth.ts'

const aliases=registerHooks({resolve(id,context,next){
  if(id==='@/lib/hubspot')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next('../src/'+id.slice(2)+'.ts',{...context,parentURL:import.meta.url})
  return next(id,context)
}})
const {GET}=await import('../src/app/api/workspace/trigger-results/route.ts')
aliases.deregister()

test('trigger results require a signed manager with one delegated rep, never a query owner',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'trigger-results-'))
  const password=randomBytes(20).toString('hex')
  const env=process.env
  process.env={...env,SDR_WORKSPACE_DIR:dir,SDR_ADMIN_PASSWORD:password,DEMO_MODE:'false'}
  t.after(async()=>{process.env=env;await rm(dir,{recursive:true,force:true})})
  const admin=issueSession('manager',password),rep=issueSession('daniel',rotateCode('daniel'))
  const request=(cookie,mode,query='')=>GET(new NextRequest('https://example.invalid/report'+query,{
    headers:{...(cookie?{cookie:SESSION+'='+cookie}:{}),...(mode?{'x-workspace-mode':mode,'x-workspace-owner':'daniel'}:{})},
  }))
  const before=await readdir(dir,{recursive:true})
  assert.equal((await request(undefined,'live')).status,401)
  assert.equal((await request(rep,'live')).status,403)
  assert.equal((await request(admin)).status,403)
  assert.equal((await request(admin,'simulate','?owner=marita')).status,400)
  assert.equal((await request(admin,'live','?days=14&days=7')).status,400)
  for(const mode of ['simulate','live']){
    const res=await request(admin,mode,'?days=14&channel=email')
    assert.equal(res.status,200)
    assert.match(res.headers.get('cache-control'),/no-store/)
    assert.equal((await res.json()).owner,'daniel')
  }
  assert.deepEqual(await readdir(dir,{recursive:true}),before)
})
