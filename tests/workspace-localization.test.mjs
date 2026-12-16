import {test} from "node:test";
import assert from "node:assert/strict";
import {templates,channelUrl,MONTH_TARGET,CALL_TARGET,WORK_DAYS,contactName} from "../src/lib/outreach-copy.ts";
import {validateNews,applyCopy} from "../src/lib/workspace-copy-ai.ts";
import {issueSession, workspaceActor, rotateCode} from "../src/lib/workspace-auth.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const task={owner:"daniel",country:"Saudi Arabia",firstName:"سعود",company:"Demo Org",phone:"+966500000000",email:"test@example.invalid",linkedin:"https://www.linkedin.com/in/example-test/",whatsappOptIn:false,emailOptOut:false,doNotContact:false};
test("Localize recipient, product, rep and signature consistently in both directions",()=>{
 const ar=templates(task,"ar"),en=templates(task,"en");
 assert.match(ar.call,/هلا سعود، معك دانيال من إيفاليوفاي/);
 assert.match(en.call,/Hi Saud, it’s Daniel from Evalufy/);
 assert.match(ar.email,/دانيال\nإيفاليوفاي$/);
 for(const copy of Object.values(ar))assert.doesNotMatch(copy,/[A-Za-z]/);
 for(const copy of Object.values(en))assert.doesNotMatch(copy,/[\u0600-\u06FF]/);
 assert.match(templates({...task,owner:"marita",firstName:"Saud",country:"EG"},"ar").email,/ماريتا\nتالنتيرا$/);
 assert.equal(contactName("Unknown","ar"),"");
 assert.equal(CALL_TARGET*WORK_DAYS,MONTH_TARGET);
 assert.equal(MONTH_TARGET,1650);
});
test("Draft channels and manual send respect recipient restrictions",()=>{
 const d=templates(task,"en");
 assert.equal(channelUrl("whatsapp",task,d),"");
 assert.match(channelUrl("whatsapp",{...task,whatsappOptIn:true},d),/^https:\/\/wa.me\/966500000000\?text=/);
 assert.match(channelUrl("email",task,d),/^mailto:test@example.invalid\?subject=/);
 assert.equal(channelUrl("email",{...task,emailOptOut:true},d),"");
 for(const channel of ["whatsapp","email","linkedin"]){
  const open={...task,whatsappOptIn:true,linkedin:"https://www.linkedin.com/in/example"};
  assert.ok(channelUrl(channel,open,d));
  assert.equal(channelUrl(channel,open,{...d,[channel]:"Hello\nPrivate sales brief · Talentera"}),"");
 }
 assert.equal(channelUrl("email",task,{...d,subject:"Rep label · Requested a meeting"}),"");
 assert.ok(channelUrl("email",task,{...d,subject:"A brief look at your sales process"}));
 assert.equal(channelUrl("linkedin",{...task,linkedin:"https://linkedin.com.example.org/in/a"},d),"");
 for(const step of ["call","email","whatsapp","linkedin"])assert.equal(channelUrl(step,{...task,doNotContact:true,whatsappOptIn:true},d),"");
});
test("LinkedIn opens only a normalized person profile, without putting the draft in the URL",()=>{
 const draft={linkedin:"رسالة تجريبية"};
 const url=linkedin=>channelUrl("linkedin",{...task,linkedin},draft);
 assert.equal(url("https://m.linkedin.com/in/test.person/en/?trk=ignored"),"https://www.linkedin.com/in/test.person/");
 assert.equal(url("https://sa.linkedin.com/in/نور"),"https://www.linkedin.com/in/%D9%86%D9%88%D8%B1/");
 for(const path of ["company/a","sales/lead/123","in/a%2Fb","in/"])assert.equal(url("https://linkedin.com/"+path),"");
 assert.equal(channelUrl("linkedin",{...task,workspaceChannels:{linkedin:{}}},draft),"");
});
test("News is dated and hosted by the company. AI bodies cannot re-introduce mixed-language names",()=>{
 const evidence={url:"https://example.org/news/branch",published_date:new Date().toISOString(),title:"New branch opens in Riyadh"};
 assert.equal(validateNews([evidence],"unrelated.org"),null);
 assert.equal(validateNews([{...evidence,published_date:"2020-01-01"}],"example.org"),null);
 assert.equal(validateNews([evidence],"example.org").title,evidence.title);
 const draft={subject:"التقييم",call:"عندك دقيقة؟",email:"كيف يتم التقييم عندكم؟",whatsapp:"يناسبك أرسل لك مثال؟",linkedin:"ممكن نتواصل؟"};
 assert.match(applyCopy(task,"ar",draft,null).call,/دانيال/);
 assert.throws(()=>applyCopy(task,"ar",{...draft,email:"Hi سعود"},null));
});
test("Only valid role-bound codes create sessions. Rotation revokes old sessions",t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"sdr-session-"));
 process.env.SDR_WORKSPACE_DIR=folder;process.env.SDR_ADMIN_PASSWORD="local-test-only";
 t.after(()=>{fs.rmSync(folder,{recursive:true,force:true});delete process.env.SDR_WORKSPACE_DIR;delete process.env.SDR_ADMIN_PASSWORD});
 const code=rotateCode("marita"),session=issueSession("marita",code);
 const req=value=>({cookies:{get:()=>({value})}});
 assert.equal(workspaceActor(req(session)),"marita");
 assert.equal(issueSession("daniel",code),null);
 assert.equal(workspaceActor(req(session.replace("marita","manager"))),null);
 rotateCode("marita");
 assert.equal(workspaceActor(req(session)),null);
});
