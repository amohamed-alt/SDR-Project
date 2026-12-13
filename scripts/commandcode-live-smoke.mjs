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
  }else{
    const token=process.env.ACQUISITION_OWNER_TOKEN || process.env.SDR_ADMIN_PASSWORD;
    assert.ok(token);
    const origin='https://sdr.dashboardtalentera.tech';
    const headers={'Content-Type':'application/json','x-acquisition-owner-token':token,Origin:origin};
    const post=(path,data)=>fetch(origin+path,{method:'POST',headers,body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(40000)});
    stage='production OpenAI probe';
    const response=await post('/api/workspace/ai-check',{action:'verify'});
    const answer=await response.json();
    if(response.status!==200 || answer.verified!==true || answer.provider!=='openai'){
      console.error('Probe HTTP',response.status,['quota','configuration','model','key','limit','forbidden'].includes(answer.error)?answer.error:'provider');
      throw Error('Probe failed');
    }
    console.log('Production OpenAI verified. Cached',answer.cached===true);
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
