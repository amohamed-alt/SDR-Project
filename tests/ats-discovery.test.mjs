import test from 'node:test';
import assert from 'node:assert/strict';
import { atsDiscoveryAccountView, atsResearchEligibility, researchAtsAccount, reusableAtsResearch, selectedCareerCandidates } from '../src/lib/ats-discovery.ts';
import { officialResearchUrl, parseAtsDiscoveryPages, publicResearchAddress } from '../src/lib/ats-discovery-crawl.ts';
import { CommandCodeProviderError } from '../src/lib/commandcode-provider.ts';

const now = Date.parse('2026-11-29T10:00:00Z');
const checkedAt = new Date(now).toISOString();
const company = (changes={}) => ({ domain:'company.example', name:'Company', country:'Saudi Arabia', employeeCount:500, industry:'Software', exclusionStatus:'eligible', exclusionReason:'', status:'candidate', hubspotCompanyId:'', evidence:{}, ...changes });

test('research scope blocks excluded, government, staffing, malformed size and out-of-scope companies before any spend',()=>{
  assert.equal(atsResearchEligibility(company()).eligible,true);
  for(const changes of [{employeeCount:249},{employeeCount:NaN},{employeeCount:Infinity},{country:'United Arab Emirates'},{exclusionStatus:'excluded'},{name:'Ministry of Education'},{domain:'agency.gov.sa'},{industry:'GOVERNMENT_ADMINISTRATION'},{industry:'STAFFING_AND_RECRUITING'},{name:'Saudi Recruitment Agency'},{domain:'localhost'}]) assert.equal(atsResearchEligibility(company(changes)).eligible,false);
});

test('vendor footer references do not establish ATS use but an observed application portal does',()=>{
  const footer = '<h1>Our company</h1><a href="https://www.talentera.com">Technology partner</a>';
  assert.equal(parseAtsDiscoveryPages([{url:'https://company.example',html:footer}],checkedAt).status,'unknown');
  const application = '<h1>Careers</h1><a href="https://company.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/jobs">Apply</a>';
  const result = parseAtsDiscoveryPages([{url:'https://company.example/careers',html:application}],checkedAt);
  assert.equal(result.status,'detected');
  assert.equal(result.vendor,'Oracle Recruiting');
  assert.equal(result.evidenceUrl,'https://company.example/careers');
});

test('verified careers pages are retained when the application system is unknown',()=>{
  const result = parseAtsDiscoveryPages([{url:'https://company.example/careers',html:'<h1>Join our team</h1><p>Current roles will be announced soon.</p>'}],checkedAt);
  assert.equal(result.status,'unknown');
  assert.equal(result.careerUrl,'https://company.example/careers');
  assert.equal(result.evidenceUrl,result.careerUrl);
  assert.equal(parseAtsDiscoveryPages([],checkedAt).careerUrl,'');
});

test('no-ATS observation needs a real direct CV application process, not an empty page or generic contact form',()=>{
  for(const html of ['<h1>Careers</h1>','<h1>Careers</h1><form><input name="email"></form>']) {
    assert.equal(parseAtsDiscoveryPages([{url:'https://company.example/careers',html}],checkedAt).status,'unknown');
  }
  const result=parseAtsDiscoveryPages([{url:'https://company.example/careers',html:'<h1>Careers</h1><form><input type="file" name="resume"></form>'}],checkedAt);
  assert.equal(result.status,'no_ats_observed');
  assert.equal(result.vendor,'');
  assert.match(result.reason,/internal systems are not established/);
  assert.equal(parseAtsDiscoveryPages([{url:'https://company.example/opportunities',html:'<h1>Careers</h1><form><input type="file" name="resume"></form><a href="https://www.talentera.com">Technology partner</a>'}],checkedAt).status,'no_ats_observed');
});

test('model output cannot create URLs or choose indices outside observed evidence',()=>{
  const observed=[{url:'https://company.example/careers',label:'Careers'},{url:'https://company.example/about',label:'About'}];
  assert.deepEqual(selectedCareerCandidates('{"urls":["http://169.254.169.254/latest/meta-data"]}',observed),[]);
  assert.deepEqual(selectedCareerCandidates('{"indices":[999,-1,"1",0,0]}',observed),[observed[0]]);
  assert.deepEqual(selectedCareerCandidates('Oracle Recruiting is verified',observed),[]);
});

test('public research rejects private, mapped, local and unrelated destinations',()=>{
  for(const ip of ['127.0.0.1','10.0.0.2','172.16.1.1','192.168.1.1','169.254.169.254','100.64.0.1','::1','fc00::1','fe80::1','::ffff:127.0.0.1','2001:db8::1','2002:7f00:1::']) assert.equal(publicResearchAddress(ip),false,ip);
  for(const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111']) assert.equal(publicResearchAddress(ip),true,ip);
  for(const url of ['http://127.0.0.1','http://company.example:8080','https://user:secret@company.example/careers','https://company.example.attacker.com/careers','file:///etc/passwd','https://unrelated.example/jobs']) assert.throws(()=>officialResearchUrl(url,'company.example',true));
  assert.equal(officialResearchUrl('https://jobs.company.example/openings','company.example'),'https://jobs.company.example/openings');
  assert.equal(officialResearchUrl('https://company.myworkdayjobs.com/careers','company.example',true),'https://company.myworkdayjobs.com/careers');
});

test('a provider credential failure stops model work while factual free crawling continues',async()=>{
  const requested=[];
  let modelCalls=0;
  const result=await researchAtsAccount(company(),true,{
    now:()=>now,
    readPage:async(url)=>{requested.push(url);if(url==='https://company.example')return {url,html:'<a href="/careers">Careers</a><a href="/about">About us</a>'};return {url,html:'<h1>Careers</h1><a href="https://company.myworkdayjobs.com/careers">Apply now</a>'};},
    complete:async()=>{modelCalls++;throw new CommandCodeProviderError('invalid_credential',401);},
  });
  assert.equal(modelCalls,1);
  assert.equal(result.providerBlock.category,'invalid_credential');
  assert.equal(result.ats.status,'detected');
  assert.equal(result.ats.vendor,'Workday');
  assert.equal(result.research.aiUsed,false);
  assert.deepEqual(requested,['https://company.example','https://company.example/careers']);
});

test('AI can select a genuine nonstandard careers link but cannot verify ATS without fetched evidence',async()=>{
  const requested=[];
  const result=await researchAtsAccount(company(),true,{
    now:()=>now,
    readPage:async(url)=>{requested.push(url);if(url==='https://company.example')return {url,html:'<a href="/opportunities">Our opportunities</a><a href="/contact">Contact</a>'};return {url,html:'<h1>Careers</h1><p>We welcome applicants.</p>'};},
    complete:async()=>({content:'{"indices":[0],"vendor":"Oracle","url":"https://invented.example/jobs"}',model:'fixture',cached:false,usage:{}}),
  });
  assert.equal(result.research.aiUsed,true);
  assert.equal(result.ats.status,'unknown');
  assert.equal(result.ats.careerUrl,'https://company.example/opportunities');
  assert.deepEqual(requested,['https://company.example','https://company.example/opportunities']);
});

test('fresh verified evidence is reusable; generic inventory modification dates never imply research freshness',()=>{
  const ats={status:'detected',vendor:'Workday',careerUrl:'https://company.example/careers',evidenceUrl:'https://company.example/careers',reason:'Observed application link',checkedAt};
  assert.equal(reusableAtsResearch(company({evidence:{inventoryAts:ats}}),now),true);
  assert.equal(reusableAtsResearch(company({updatedAt:checkedAt,evidence:{}}),now),false);
  assert.equal(atsDiscoveryAccountView(company({updatedAt:checkedAt}),now).research.lastCheckedAt,null);
});

test('new inconclusive observation is shown and cached even when stronger historical ATS evidence is retained',()=>{
  const historical={status:'detected',vendor:'Workday',careerUrl:'https://company.example/careers',evidenceUrl:'https://company.example/careers',reason:'Old application link',checkedAt:'2026-09-01T00:00:00Z'};
  const observation={status:'unknown',vendor:'',careerUrl:'https://company.example/careers',evidenceUrl:'https://company.example/careers',reason:'Career page verified; application process unknown.',checkedAt};
  const record=company({evidence:{inventoryAts:historical,atsDiscovery:{lastCheckedAt:checkedAt,state:'unknown',description:observation.reason,observation}}});
  const view=atsDiscoveryAccountView(record,now);
  assert.equal(view.ats.status,'unknown');
  assert.equal(view.research.state,'unknown');
  assert.equal(view.research.reusable,true);
  assert.equal(view.research.lastCheckedAt,checkedAt);
  assert.equal(reusableAtsResearch(record,now+25*3600_000),false);
});
