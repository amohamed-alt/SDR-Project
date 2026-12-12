import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commandCodeCredential, commandCodeHttpError } from '../src/lib/commandcode-provider.ts';
import { commandCodeCompletion, getCommandCodeStatus } from '../src/lib/commandcode-gateway.ts';
import { diagnoseCommandCode, commandCodeDiagnosticStatus } from '../src/lib/commandcode-diagnostics.ts';

test('provider errors preserve actionable HTTP categories without echoing secrets or submitted data',()=>{
  const cases=[[401,{},'invalid_credential'],[402,{},'billing'],[403,{code:'upgrade_required'},'billing'],[403,{code:'content_policy_refused'},'access_denied'],[403,{code:'model_region_unavailable'},'model_unavailable'],[400,{code:'unsupported_model'},'model_unavailable'],[429,{},'rate_limited'],[502,{},'provider_unavailable']];
  for(const [status,error,expected] of cases){
    const result=commandCodeHttpError(status,{error:{...error,message:'secret-api-key internal-customer-data'}},'12');
    assert.equal(result.category,expected);assert.equal(result.httpStatus,status);assert.equal(result.retryAfterSeconds,12);
    assert.match(result.message,new RegExp(`HTTP ${status}`));
    assert.doesNotMatch(JSON.stringify(result)+result.message,/secret-api-key|internal-customer-data/);
  }
});

test('canonical credential selection trims empty primary and never confuses presence with successful auth',()=>{
  const prior=[process.env.COMMANDCODE_API,process.env.COMMANDCODE_API_KEY];
  try {
    process.env.COMMANDCODE_API=' primary ';process.env.COMMANDCODE_API_KEY='alias';
    assert.equal(commandCodeCredential().apiKey,'primary');assert.equal(commandCodeCredential().source,'COMMANDCODE_API');
    process.env.COMMANDCODE_API=' ';
    assert.equal(commandCodeCredential().apiKey,'alias');assert.equal(commandCodeCredential().source,'COMMANDCODE_API_KEY');
  }finally{for(const [index,key] of ['COMMANDCODE_API','COMMANDCODE_API_KEY'].entries()){if(prior[index]===undefined)delete process.env[key];else process.env[key]=prior[index];}}
});

test('diagnostic verifies a real tiny completion, caches failures, and checks a rotated credential again',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'commandcode-diagnostic-'));
  const names=['COMMANDCODE_API','COMMANDCODE_API_KEY','COMMANDCODE_GATEWAY_STATE_PATH','COMMANDCODE_FAST_DAILY_LIMIT'];
  const prior=Object.fromEntries(names.map(key=>[key,process.env[key]]));const originalFetch=globalThis.fetch;
  let calls=0;
  try {
    Object.assign(process.env,{COMMANDCODE_API:'bad-secret',COMMANDCODE_GATEWAY_STATE_PATH:join(dir,'state.json'),COMMANDCODE_FAST_DAILY_LIMIT:'10'});
    globalThis.fetch=async(url,init)=>{
      calls++;assert.equal(url,'https://api.commandcode.ai/provider/v1/chat/completions');
      const body=JSON.parse(init.body);assert.equal(body.max_tokens,32);assert.match(body.messages[1].content,/Connection check/);
      return init.headers.Authorization==='Bearer good-secret'?Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:6,completion_tokens:1}}):Response.json({error:{type:'authentication_error',message:'bad-secret rejected'}},{status:401});
    };
    assert.equal((await commandCodeDiagnosticStatus()).state,'not_checked');
    const failed=await diagnoseCommandCode();
    assert.equal(failed.category,'invalid_credential');assert.equal(failed.httpStatus,401);assert.equal(calls,1);
    assert.doesNotMatch(JSON.stringify(failed),/bad-secret|credentialFingerprint/);
    await diagnoseCommandCode();assert.equal(calls,1);
    await assert.rejects(commandCodeCompletion({cacheKey:'blocked',system:'s',user:'u'}),/HTTP 401/);assert.equal(calls,1);
    process.env.COMMANDCODE_API='good-secret';
    assert.equal((await commandCodeDiagnosticStatus()).state,'not_checked');
    assert.equal((await diagnoseCommandCode()).state,'ready');assert.equal(calls,2);
    assert.doesNotMatch(JSON.stringify(await getCommandCodeStatus()),/good-secret|credentialFingerprint/);
    process.env.COMMANDCODE_API='rotated-invalid-secret';
    assert.equal((await diagnoseCommandCode()).category,'invalid_credential');assert.equal(calls,3,'a successful cached completion cannot validate a newly rotated key');
  }finally{globalThis.fetch=originalFetch;for(const name of names){if(prior[name]===undefined)delete process.env[name];else process.env[name]=prior[name];}await rm(dir,{recursive:true,force:true});}
});

test('empty provider completions invalidate previous ready health',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'commandcode-empty-'));
  const names=['COMMANDCODE_API','COMMANDCODE_GATEWAY_STATE_PATH'];const prior=Object.fromEntries(names.map(key=>[key,process.env[key]]));const originalFetch=globalThis.fetch;
  try {
    Object.assign(process.env,{COMMANDCODE_API:'fixture-key',COMMANDCODE_GATEWAY_STATE_PATH:join(dir,'state.json')});
    globalThis.fetch=async()=>Response.json({choices:[{message:{content:'OK'}}]});
    await commandCodeCompletion({cacheKey:'good',system:'s',user:'u'});
    assert.equal((await commandCodeDiagnosticStatus()).state,'ready');
    globalThis.fetch=async()=>Response.json({choices:[{message:{content:''},finish_reason:'length'}]});
    await assert.rejects(commandCodeCompletion({cacheKey:'bad',system:'s',user:'u'}),/incomplete or invalid/);
    assert.equal((await commandCodeDiagnosticStatus()).category,'invalid_response');
  }finally{globalThis.fetch=originalFetch;for(const name of names){if(prior[name]===undefined)delete process.env[name];else process.env[name]=prior[name];}await rm(dir,{recursive:true,force:true});}
});
