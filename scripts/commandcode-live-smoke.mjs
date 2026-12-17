// The historical script filename is retained for existing deployment links.
// No CRM data, generated content, upstream error text, credentials or contact information in logs.
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const directory=await mkdtemp(join(tmpdir(),'sdr-openai-'));
process.env.OPENAI_STATE_PATH=join(directory,'drafts.json');
process.env.OPENAI_GATEWAY_STATE_PATH=join(directory,'gateway.json');
let stage='configuration';
try {
  if(process.env.OPENAI_PROVIDER_ONLY==='true'){
    const {commandCodeCompletion}=await import('../src/lib/commandcode-gateway.ts');
    const {draftTask}=await import('../src/lib/workspace-copy-ai.ts');
    stage='OpenAI authorization and Arabic';
    const result=await commandCodeCompletion({cacheKey:'provider-check',system:'اكتب سؤالًا واحدًا بالعربية فقط لفريق التوظيف.',user:'كيف تتابعون المرشحين؟',maxOutputTokens:100});
    assert.match(result.content,/[ء-ي]/);
    console.log('OpenAI live request succeeded. Model',result.model,'tokens',result.usage.totalTokens);
    for(const [owner,lang,sender] of [['daniel','ar','دانيال'],['marita','en','Marita']]){
      stage='synthetic '+owner+' '+lang;
      const sample={owner, firstName:'Saud',company:'Demo Group',country:'Saudi Arabia',title:'Recruitment Lead',status:'NOT_STARTED'};
      const answer=await draftTask(sample,lang,false,reason=>console.error('OpenAI smoke: draft',reason));
      assert.equal(answer.local,false);
      for(const channel of ['call','email','whatsapp','linkedin']){
        stage='synthetic '+owner+' '+channel+' sender and language';
        assert.ok(answer.draft[channel].includes(sender));
        assert.ok(!(/[a-z]/i.test(answer.draft[channel]) && lang==='ar'));
        assert.ok(!(/[ء-ي]/.test(answer.draft[channel]) && lang==='en'));
      }
      console.log('Verified four synthetic channels',owner,lang);
    }
    // Exercise preparation and replay using a synthetic vacancy. No real
    // prospect data, unbounded web search, or outbound channel connection.
    stage='contact preparation and usage receipt';
    const {monthlySnapshot}=await import('../src/lib/openai-monthly.ts');
    const {contactBrief}=await import('../src/lib/contact-prep.ts');
    const now=new Date().toISOString();
    const task={owner:'marita',firstName:'Lina',company:'Demo Retail',domain:'example.org',country:'SA',
      title:'Recruiting Manager',context:'Several branches need interview feedback.',status:'NOT_STARTED',
      ats:{linked:true},hiring:{status:'verified',checkedAt:now,activeJobs:1,
        jobs:[{title:'Store Supervisor',url:'https://example.org/careers/store-supervisor',postedAt:now}]}};
    const prepared=await draftTask(task,'en',true,undefined,0,true);
    assert.equal(prepared.source?.posting,true);
    assert.equal(prepared.local,false);
    assert.match(contactBrief(task,prepared.source,prepared.draft,'en').basis,/Task notes/);
    assert.ok(Object.values(prepared.draft).every(s=>s.trim().length>0));
    const cost=monthlySnapshot();
    assert.ok(cost.usedUsd>0&&cost.usedUsd<=cost.limitUsd);
    const replay=await draftTask(task,'en',true,undefined,0,true);
    assert.equal(replay.cached,true);
    assert.equal(monthlySnapshot().usedUsd,cost.usedUsd);
    console.log('Verified synthetic career trigger and cached replay. Outstanding holds',cost.heldUsd);
  }else{
    const token=process.env.ACQUISITION_OWNER_TOKEN || process.env.SDR_ADMIN_PASSWORD;
    assert.ok(token);
    const origin='https://sdr.dashboardtalentera.tech';
    const headers={'Content-Type':'application/json','x-acquisition-owner-token':token,Origin:origin};
    const post=(path,data)=>fetch(origin+path,{method:'POST',headers,body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(40000)});
    stage='production OpenAI probe';
    const response=await post('/api/workspace/ai-check',{action:'verify'});
    const answer=await response.json();
    if(response.status===429 && answer.provider==='openai' && answer.verified===false &&
      answer.skipped===true && answer.error==='monthly_limit'){
      console.log('Production OpenAI probe skipped at the dashboard monthly budget limit. Provider not verified.');
    }else if(response.status!==200 || answer.verified!==true || answer.provider!=='openai'){
      console.error('Probe HTTP',response.status,['quota','configuration','model','key','limit','forbidden'].includes(answer.error)?answer.error:'provider');
      throw Error('Probe failed');
    }else console.log('Production OpenAI verified. Cached',answer.cached===true);
    stage='protected CRM input rejection';
    const invalid=await post('/api/ai/task-message',{contactId:'invalid-smoke-id'});
    assert.equal(invalid.status,400);
    console.log('Protected handler rejected invalid input before CRM access');
  }
}catch(error){
  const reason=error instanceof Error && /^OpenAI unavailable \(HTTP \d{3}\)\.([ a-z_]+)?$/.test(error.message) ? error.message:'check failed';
  console.error('OpenAI smoke:',stage,reason);
  process.exitCode=1;
}finally{await rm(directory,{recursive:true,force:true})}
