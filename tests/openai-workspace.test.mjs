import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commandCodeConfig, commandCodeOutreach, outreachUsage } from "../src/lib/commandcode-outreach.ts";
import { draftTask } from "../src/lib/workspace-copy-ai.ts";
import { templates,withSender } from "../src/lib/outreach-copy.ts";

const task = {
  id:"123456789", contactId:"99887766", firstName:"Saud", lastName:"TestName", owner:"daniel",
  company:"Example Organization", domain:"www.example.org", title:"Recruitment Leader",
  email:"not-sent@example.invalid", country:"Saudi Arabia", phone:"+966500000000", context:"private-notes"
};
const ar = {
  subject:"تقييم المرشحين", call:"كيف ترتّبون التقييم قبل المقابلات؟",
  email:"كيف تقيسون مهارات المرشحين؟ ممكن أشارككم مثال صغير؟",
  whatsapp:"يناسبك أرسل لك مثال على تقييم المهارات؟", linkedin:"ممكن نتواصل بخصوص تقييم المرشحين؟"
};
const completion = body => Response.json({
  choices:[{message:{content:JSON.stringify(body)},finish_reason:"stop"}],
  usage:{prompt_tokens:350,completion_tokens:50,total_tokens:400}
});
test("a question used as the whole hook gets an offer without adding a second question",async t=>{
  await fixture(t);
  globalThis.fetch=async()=>completion({...ar,
    whatsapp:"شنو يفرّق بين إجابتين قبل المقابلة؟.",
    linkedin:"يناسبك نقارن ردّين في عشر دقايق؟"});
  const {draft}=await draftTask({...task,country:"QA"},"ar",false);
  assert.match(draft.whatsapp,/شنو يفرّق بين إجابتين قبل المقابلة؟ نقدر نقارن/);
  for(const text of [draft.whatsapp,draft.linkedin]){
    assert.equal(text.match(/عشر دقايق/g)?.length,1);
    assert.equal(text.match(/؟/g)?.length,1);
  }
});
test("unrequested closing questions do not displace a meeting or damage quoted examples on cache hits",async t=>{
  await fixture(t);
  let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    return completion({...ar,
      subject:"دعوة واحدة للمعلم",
      email:"لو اختارت مدرستان المعلم نفسه، تحدد الملاحظة من يرسل الدعوة.\n\nيقدر المدير يحدد المستند الناقص قبل تثبيت المقابلة. شو يفرّق عندك في توحيد هالخطوة بين الأقسام؟.",
      whatsapp:"لو ظهر اسم المعلم عند قسمين، يكفي تحديد من يدعوه. كيف تنسقونها؟.",
      linkedin:"سؤال واحد في ملاحظة الترشيح يوضح المسؤول عن الدعوة «مين بيتابع؟»"});
  };
  const example={...task,country:"AE",owner:"marita",sector:"education",company:"مدرسة النور"};
  for(const cached of [false,true]){
    const response=await draftTask(example,"ar",false);
    assert.equal(response.cached,cached);
    assert.equal(response.local,false);
    assert.deepEqual(response.localChannels,[]);
    const {email,whatsapp,linkedin,call}=response.draft;
    assert.match(email,/المستند الناقص/);
    assert.match(linkedin,/«مين بيتابع؟»/);
    assert.match(call,/كيف ترتّبون التقييم قبل المقابلات؟$/);
    for(const channel of [email,whatsapp,linkedin]){
      assert.doesNotMatch(channel,/شو يفرّق|كيف تنسقونها|؟\./);
      assert.equal(channel.match(/عشر دقايق/g)?.length,1);
    }
  }
  assert.equal(calls,1);
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),"openai-draft-"));
  const state = join(dir,"usage.json");
  const vars = {OPENAI_API_KEY:"test-secret",OPENAI_MODEL:"gpt-6-luna",OPENAI_DAILY_LIMIT:"200",
    OPENAI_STATE_PATH:state,OPENAI_WORKSPACE_DAILY_LIMIT:"",TAVILY_API_KEY:"test-search",DEMO_MODE:"false"};
  const old = Object.keys(vars).map(k=>[k,process.env[k]]);
  const requests=[];
  // Never allow a test to reach an external service.
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    requests.push({url:String(url),body:options.body});
    return completion(ar);
  };
  Object.assign(process.env,vars);
  t.after(async()=>{
    globalThis.fetch=original;
    for(const [name,value] of old) {
      if(value===undefined)delete process.env[name];
      else process.env[name]=value;
    }
    await rm(dir,{recursive:true,force:true});
  });
  return {requests,state};
}

test("Emirates graduate outreach keeps invitation ownership separate from the assessment brief in both languages",async t=>{
  await fixture(t);
  const prompts=[];
  globalThis.fetch=async(url,opts)=>{
    if(String(url).includes("tavily.com"))return Response.json({results:[{
      title:"Emirates invites UAE national graduates to its graduate programme",
      url:"https://www.emirates.com/newsroom/graduates",published_date:new Date().toISOString()
    }]});
    const input=JSON.parse(JSON.parse(opts.body).messages.find(m=>m.role==="user").content);
    prompts.push(input);
    return completion(input.lang==="ar"?{...ar,email:"لو فريقين اختاروا نفس الخريج، دعوة واحدة تكفي مع إبقاء شرح البدائل للمسافر ضمن سياقه المنفصل."}:
      {subject:"One graduate",call:"Who sends the invitation?",email:"The teams could agree on one invitation while keeping passenger rebooking in its separate context.",
        whatsapp:"One invitation owner makes the decision clear.",linkedin:"One graduate might interest two different teams."});
  };
  const recipient={...task,company:"Emirates",country:"AE",domain:"emirates.com",sector:"airline",title:"Training Manager",context:"bilingual assessment"};
  for(const lang of ["ar","en"]){
    const result=await draftTask({...recipient,owner:"marita"},lang,true);
    const brief=prompts.at(-1);
    assert.match(brief.shortlistExample,/دعوة|invitation/);
    assert.doesNotMatch(JSON.stringify(brief),/workSample|hypotheticalRole|possibleScenario|مسافر|رحلة الربط|passenger|rebook|trainer|تدريب/i);
    assert.doesNotMatch(JSON.stringify(result.draft),/سياقه المنفصل|مسافر|رحلة الربط|passenger|rebook|separate context/i);
    assert.match(result.draft.email,/دعوة|invitation/);
    await draftTask(recipient,lang,true);
    assert.match(prompts.at(-1).workSample,/مسافر|passenger/i);
    assert.equal(prompts.at(-1).shortlistExample,undefined);
  }
});

test("reuse a regional draft without mixing employers or accepting bureaucratic hooks",async t=>{
  const {requests}=await fixture(t);
  globalThis.fetch=async(url,opts)=>{
    requests.push(opts.body);
    return completion({...ar,whatsapp:"ودي أشاركك مثالًا يوضح تجربة تدوين أسباب الاستبعاد.",email:"لو مدير القسم عندكم طلب أسماء ثانية، أول ملاحظة عندكم تفرق في الفرز.",linkedin:"لو فريقين اختاروا نفس المرشح، اسم مسؤول واحد يكفي عشان ما توصله دعوتين."});
  };
  const person={...task,firstName:"Maha",title:"HR Manager",owner:"marita",company:"Noor Company"};
  const a=await draftTask(person,"ar",false);
  const b=await draftTask({...person,company:"Badr Company"},"ar",false);
  const repeat=await draftTask({...person,firstName:"Nora"},"ar",false);
  assert.equal(requests.length,2);
  assert.match(repeat.draft.whatsapp,/نورة.*شركة نور/);
  assert.doesNotMatch(requests[0],/Badr|شركة نور|شركة بدر|Maha|مها/);
  assert.doesNotMatch(requests[1],/Noor|شركة نور|شركة بدر|Maha|مها/);
  assert.deepEqual(a.localChannels,["whatsapp"]);
  assert.doesNotMatch(a.draft.whatsapp,/تجربة تدوين/);
  for(const ch of ["whatsapp","linkedin","email"]){
    assert.equal(a.draft[ch].split("شركة نور").length,2);
    assert.equal(b.draft[ch].split("شركة بدر").length,2);
    assert.doesNotMatch(b.draft[ch],/شركة نور/);
  }
});

test("one OpenAI request covers all channels, names stay local, and workspace and legacy ceilings are independent",async t=>{
  const {requests,state}=await fixture(t);
  assert.equal(commandCodeConfig().dailyLimit,100);
  process.env.OPENAI_DAILY_LIMIT="1";
  process.env.OPENAI_WORKSPACE_DAILY_LIMIT="1";
  const other={...task,firstName:"Omar",id:"77887788"};
  const [a,b]=await Promise.all([draftTask(task,"ar",false),draftTask(other,"ar",false)]);
  assert.equal(a.local,false);
  assert.deepEqual(Object.keys(a.draft).sort(),Object.keys(ar).sort());
  assert.match(a.draft.whatsapp,/^السلام عليكم أستاذ سعود، معك دانيال من إيفاليوفاي/);
  assert.match(b.draft.email,/هلا عمر،/);
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,"https://api.openai.com/v1/chat/completions");
  const format=JSON.parse(requests[0].body).response_format;
  assert.equal(format.type,"json_schema");
  assert.equal(format.json_schema.strict,true);
  assert.equal(format.json_schema.schema.additionalProperties,false);
  assert.deepEqual(format.json_schema.schema.required.sort(),["setting","subject","call","whatsapp","linkedin","emailQuestion","linkedinQuestion","firstAnswer","secondAnswer"].sort());
  assert.doesNotMatch(requests[0].body,/Saud|TestName|Omar|123456789|99887766|not-sent|966500000000|private-notes|Recruitment Leader/);
  assert.doesNotMatch(await readFile(state,"utf8"),/Saud|سعود|Omar|عمر|not-sent|test-secret/);
  assert.equal((await draftTask(task,"ar",false)).local,false);
  let reason;
  assert.equal((await draftTask(task,"en",false,value=>reason=value)).local,true);
  assert.equal(reason,"limit");
  assert.equal(requests.length,1);
  globalThis.fetch=async()=>completion({hook:"شو أول شي يلفت نظرك في جواب مرشح خدمة العملاء؟",connection:"السلام عليكم، معك فريق إيفاليوفاي وحبيت نتواصل حول تمارين خدمة العملاء.",message:"شكراً على قبول الإضافة. كيف تختار الرد المناسب على شكوى العميل؟"});
  await commandCodeOutreach({...task,brand:"Evalufy"});
  await assert.rejects(commandCodeOutreach({...task,company:"Other",brand:"Evalufy"}),/daily message limit/);
  assert.equal(outreachUsage().draft,1);
  assert.equal(outreachUsage().workspace,1);
  const usage=outreachUsage();
  assert.equal(usage.workspaceCacheHits,2); // concurrent join + stored pack
  assert.equal(usage.workspacePromptTokens,350);
  assert.equal(usage.workspaceCompletionTokens,50);
  assert.equal(usage.workspaceMeasured,1);
  assert.equal(usage.workspaceFailed,0);
});

test("a provider pause conserves new calls and search credits, preserving a cached draft and not exposing errors",async t=>{
  const {requests,state}=await fixture(t);
  const good=await draftTask(task,"ar",false);
  globalThis.fetch=async()=>{requests.push("attempt");return Response.json({error:{code:"insufficient_quota",message:"sensitive failure text"}},{status:429})};
  const blocked=await draftTask({...task,company:"First Other"},"ar",false);
  assert.equal(blocked.local,true);
  assert.equal(requests.length,2);
  const reuse=await draftTask(task,"ar",false);
  assert.deepEqual(reuse.draft,good.draft);
  assert.equal(reuse.cached,true);
  const saved=await draftTask({...task,company:"Second Other",domain:"example.net"},"ar",true);
  assert.equal(saved.local,true);
  assert.equal(saved.newsStatus,"disabled");
  assert.match(saved.newsReason,/No search credit/);
  assert.equal(requests.length,2);
  const usage=outreachUsage();
  assert.equal(usage.workspace,2);
  assert.equal(usage.workspaceFailed,1);
  assert.equal(usage.workspaceCacheHits,1);
  assert.equal(usage.workspaceMeasured,1);
  assert.equal(usage.news,0);
  assert.doesNotMatch(JSON.stringify([usage,saved,blocked])+await readFile(state+".stats","utf8"),/test-secret|sensitive failure text|private-notes|Saud|123456789/);
  process.env.OPENAI_API_KEY="replacement-test-only";
  await draftTask({...task,company:"Second Other"},"ar",false);
  assert.equal(requests.length,3);
});

test("provider counters never fabricate tokens, expire by Riyadh day and ignore legacy volumes",async t=>{
  const {state}=await fixture(t);
  globalThis.fetch=async()=>Response.json({choices:[{message:{content:JSON.stringify(ar)},finish_reason:"stop"}]});
  const result=await draftTask(task,"ar",false);
  assert.equal(result.local,false);
  const usage=outreachUsage();
  assert.equal(usage.workspace,1);
  assert.equal(usage.workspaceMeasured,0);
  assert.equal(usage.workspacePromptTokens,0);
  assert.equal(usage.workspaceCompletionTokens,0);
  await writeFile(state+".stats",JSON.stringify({day:"2000-01-01",workspaceCacheHits:80,workspacePromptTokens:10000,workspaceMeasured:10}));
  assert.equal(outreachUsage().workspaceCacheHits,0);
  assert.equal(outreachUsage().workspacePromptTokens,0);
  assert.equal((await draftTask(task,"ar",false)).cached,true);
  assert.equal(outreachUsage().workspaceCacheHits,1);
});

test("workspace reservations default to 600 across the team and stop research when no generation can be booked",async t=>{
  const {state,requests}=await fixture(t);
  const {day}=outreachUsage();
  await writeFile(state,JSON.stringify({day,workspace:599,draft:0,news:0,cache:{}}));
  const first=await draftTask(task,"ar",false);
  assert.equal(first.local,false);
  const limit=await draftTask({...task,owner:"marita"},"ar",true);
  assert.equal(limit.newsStatus,"disabled");
  assert.equal(limit.local,true);
  assert.equal((await draftTask(task,"ar",false)).cached,true);
  assert.equal(outreachUsage().workspace,600);
  assert.equal(outreachUsage().news,0);
  assert.equal(requests.length,1);
  process.env.OPENAI_WORKSPACE_DAILY_LIMIT="601";
  await draftTask({...task,owner:"marita"},"ar",false);
  assert.equal(requests.length,2);
});

test("retry framing stays local to each call while a second and third try reuse one checked pack",async t=>{
  const {requests}=await fixture(t);
  for(const owner of ["marita","daniel"]){
    const lead={...task,owner,company:"شركة نور",country:"SA"};
    const second=await draftTask({...lead,trials:{attempts:1,email:true}},"ar",false);
    const third=await draftTask({...lead,trials:{attempts:2,email:true}},"ar",false);
    assert.equal(third.cached,true);
    assert.notEqual(second.draft.call,third.draft.call);
    assert.equal(second.draft.whatsapp,third.draft.whatsapp);
    assert.match(second.draft.call,/سؤالي عن/);
    assert.match(third.draft.call,/عندي مثال/);
    assert.match(third.draft.call,/شركة نور/);
    assert.doesNotMatch(third.draft.call,/حاولت|كلمتك|شفت رسالتي/);
    assert.doesNotMatch(JSON.stringify(requests.at(-1)),/lastAttempt|contactId|attempts|private-notes|Saud/);
  }
  assert.equal(requests.length,2);
});

test("a generated claim of a prior read or of a vendor is repaired locally without another provider call",async t=>{
  await fixture(t);
  let calls=0;
  globalThis.fetch=async()=>{calls++;return completion({...ar,call:"بما أنكم تستخدمون نظام تقييم، كيف تقارنون بين مرشحين؟",whatsapp:"شفت رسالتي عن التقييم؟"})};
  const {draft}=await draftTask(task,"ar",false);
  assert.doesNotMatch(draft.call,/بما أنكم/);
  assert.doesNotMatch(draft.whatsapp,/شفت رسالتي/);
  assert.equal(calls,1);
});

test("no-news drafts use a fixed role example and a locally spelled employer, with no CRM notes in the prompt",async t=>{
  await fixture(t);
  const requests=[];
  const employer="فنادق الندى";
  const person={...task,owner:"marita",company:employer,sector:"hospitality",kind:"followup",title:"Recruiter for a confidential team"};
  globalThis.fetch=async (url,opts)=>{
    if(String(url).includes("api.tavily.com"))return Response.json({results:[]});
    requests.push(JSON.parse(opts.body));
    return completion({...ar,subject:"قرار مقابلة موظف استقبال",
      email:"لو مدير الفندق اختار مرشح من القائمة عندكم، مين يبلغ المرشح بالموعد؟",
      whatsapp:"هل يناسبكم التواصل لمناقشة تنظيم مراحل التوظيف ومتابعة المرشحين؟"});
  };
  const result=await draftTask(person,"ar",true);
  assert.equal(result.newsStatus,"empty");
  assert.deepEqual(result.localChannels,["whatsapp"]);
  assert.equal(result.draft.whatsapp,templates(person,"ar").whatsapp);
  assert.doesNotMatch(result.draft.whatsapp,/يناسبكم التواصل|لمناقشة تنظيم/);
  assert.match(result.draft.email,/في فنادق الندى/);
  assert.match(result.draft.email,/ماريتا\nتالنتيرا$/);
  const prompt=JSON.parse(requests[0].messages.find(m=>m.role==="user").content);
  assert.match(prompt.example,/استقبال/);
  assert.equal(prompt.headline,null);
  assert.doesNotMatch(JSON.stringify(requests),/private-notes|not-sent|confidential team|Saud|TestName/);
  await draftTask({...person,firstName:"Nora"},"ar",false);
  assert.equal(requests.length,1);
  await draftTask({...person,sector:"banking"},"ar",false);
  await draftTask({...person,kind:"new"},"ar",false);
  assert.equal(requests.length,3);
});

test("research sends the company domain only and reuses the verified headline",async t=>{
  await fixture(t);
  const searches=[], prompts=[];
  globalThis.fetch=async(url,opts)=>{
    if(String(url)==="https://api.tavily.com/search"){
      searches.push(opts.body);
      return Response.json({results:[
        {published_date:new Date().toISOString(),url:"https://othersite.org/jobs",title:"Hiring roles at another company"},
        {published_date:new Date().toISOString(),url:"https://www.example.org/news/hiring?ref=123",title:"New branch opens in Riyadh"}
      ]});
    }
    prompts.push(opts.body);
    return completion(ar);
  };
  const a=await draftTask(task,"ar",true);
  const b=await draftTask({...task,firstName:"Nora"},"ar",true);
  const repeat=await draftTask(task,"ar",false);
  assert.deepEqual(repeat.source,a.source);
  assert.equal(repeat.cached,true);
  assert.equal(repeat.newsStatus,"found");
  assert.equal(a.local,false);
  assert.equal(a.source.url,"https://www.example.org/news/hiring");
  assert.deepEqual(b.source,a.source);
  assert.equal(searches.length,1);
  assert.equal(prompts.length,1);
  assert.match(searches[0],/example.org/);
  assert.doesNotMatch(searches[0],/Saud|TestName|private-notes|not-sent|Example Organization/);
  assert.match(prompts[0],/New branch opens in Riyadh/);
  assert.doesNotMatch(prompts[0],/another company/);
  const different=await draftTask({...task,domain:"example.com"},"ar",false);
  assert.equal(different.source,null);
  assert.equal(searches.length,1);
  assert.doesNotMatch(prompts.at(-1),/New branch opens in Riyadh/);
});

test("changing the sender is reversible without changing the recipient, brand or custom copy",()=>{
  for(const [owner,company,rep] of [["daniel","Evalufy","Daniel"],["marita","Talentera","Marita"]]){
    for(const lang of ["en","ar"]){
      const original=templates({...task,country:"Egypt",owner,firstName:rep},lang);
      const draft=withSender(original,owner,lang,"abdullah");
      assert.match(draft.email,lang==="ar"?/\nعبدالله\n/:new RegExp("Hi "+rep+",.*\\nAbdullah\\n"+company+"$","s"));
      for(const channel of ["call","whatsapp","linkedin"]){
        assert.match(draft[channel],lang==="ar"?/، أنا عبدالله من /:new RegExp("^Hi "+rep+", (it’s )?Abdullah (here )?from "+company));
      }
      assert.deepEqual(withSender(draft,owner,lang,"abdullah"),draft);
      assert.deepEqual(withSender(draft,owner,lang,"rep"),original);
      const edited={...original,email:original.email+"\ncustom footer",whatsapp:"Hi Daniel,\nDaniel from Evalufy here. Custom copy."};
      assert.equal(withSender(edited,owner,lang,"abdullah").email,edited.email);
      assert.equal(withSender(edited,owner,lang,"abdullah").whatsapp,edited.whatsapp);
    }
  }
});

test("one brief per country and angle, with only abstract note and verified application cues",async t=>{
  const {requests}=await fixture(t);
  const person={...task,title:"Campus Recruiter",country:"Qatar",
    context:"Bilingual hiring. Contact private@address.com, do not forward this note.",
    ats:{linked:true,status:"detected",vendor:"SecretSoftware",careerNotFound:false,careerUrl:"https://example.org/jobs",evidenceUrl:"https://example.org/jobs?token=confidential"}};
  const first=await draftTask(person,"ar",false);
  const alternate=await draftTask(person,"ar",false,undefined,true);
  const repeat=await draftTask(person,"ar",false,undefined,true);
  assert.equal(first.cached,false);
  assert.equal(alternate.cached,false);
  assert.equal(repeat.cached,true);
  assert.equal(requests.length,2);
  const data=JSON.parse(JSON.parse(requests[0].body).messages.find(row=>row.role==="user").content);
  assert.equal(data.market,"QA");
  assert.match(data.roleLens,/خريجين/);
  assert.match(data.possibleScenario,/بلغتين/);
  assert.match(data.applicationContext,/مسار تقديم/);
  assert.match(requests[0].body,/قطري/);
  assert.match(requests[1].body,/اختلاف مقيّمين/);
  assert.doesNotMatch(JSON.stringify(requests),/SecretSoftware|example\.org|confidential|private|Bilingual|Campus Recruiter/);
  for(const [country,dialect] of [["Egypt","مصري"],["KSA","سعودي"],["UAE","إماراتي"]]){
    await draftTask({...person,country,ats:{...person.ats,linked:false}},"ar",false);
    assert.ok(requests.at(-1).body.includes(dialect));
    assert.doesNotMatch(requests.at(-1).body,/«هيه»/);
    assert.match(requests.at(-1).body,/سؤال واحد فقط/);
    assert.doesNotMatch(requests.at(-1).body,/applicationContext/);
  }
});

test("a long LinkedIn draft and an invented conversation do not discard a good personalized email",async t=>{
  await fixture(t);
  globalThis.fetch=async()=>completion({...ar,linkedin:"مثال على تقييم المرشحين ".repeat(9),whatsapp:"بعد محادثتنا أرسل لك مثال على تقييم المرشحين.",
    email:"لو مرشحين عندكم ردوا على نفس شكوى العميل، واحد وعد بحل فوري والثاني سأل عن رقم الطلب عشان يتأكد."});
  const recipient={...task,country:"Qatar",company:"شركة نور"};
  const result=await draftTask(recipient,"ar",false);
  assert.equal(result.local,false);
  assert.deepEqual(result.localChannels,["whatsapp","linkedin"]);
  assert.match(result.draft.email,/شركة نور.*رقم الطلب/);
  assert.doesNotMatch(result.draft.whatsapp,/محادثتنا/);
  assert.match(result.draft.whatsapp,/شنو/);
  assert.match(withSender(result.draft,"daniel","ar","abdullah").email,/\nعبدالله\nإيفاليوفاي$/);
});

test("Arabic HR terms are expanded safely and a weak opener gets a concrete job exercise in the local dialect",async t=>{
  const {requests}=await fixture(t);
  globalThis.fetch=async(url,opts)=>{
    requests.push(opts.body);
    return completion({...ar,subject:"سؤال سريع",call:"هل لديك وقت نتكلم عن الفرز؟",linkedin:"شفت إعلانكم عن افتتاح الفرع الجديد في القاهرة.",
      email:"لو شفت في الـCV خبرة استقبال، جرّب تعرض على المرشح موقف نزيل حجزه مش ظاهر.",
      whatsapp:"لو فريق HR عندكم راجع طلبين على نظام ATS، أول رد على النزيل بيوضح الفرق."});
  };
  const recipient={...task,country:"Egypt",company:"فنادق النيل",sector:"hospitality"};
  const result=await draftTask(recipient,"ar",false);
  assert.equal(result.local,false);
  assert.deepEqual(result.localChannels,["linkedin","call"]);
  assert.doesNotMatch(result.draft.linkedin,/إعلانكم|افتتاح|القاهرة/);
  assert.match(result.draft.call,/فنادق النيل.*نزيل.*إيه أول حاجة/);
  assert.match(result.draft.subject,/استقبال الفندق/);
  assert.match(result.draft.email,/السيرة الذاتية/);
  assert.match(result.draft.whatsapp,/الموارد البشرية.*نظام تتبع المتقدمين/);
  assert.doesNotMatch(result.draft.email+result.draft.whatsapp,/[a-z]|نظام نظام/i);
  assert.equal(requests.length,1);
});

test("the English draft uses one brief, a localized recipient, one brand and a channel-specific ask",async t=>{
  const {requests}=await fixture(t);
  globalThis.fetch=async(url,opts)=>{
    requests.push(JSON.parse(opts.body));
    return completion({
      subject:"One receptionist, two hotels",
      call:"Who would tell a second hotel that a receptionist has already passed an interview?",
      email:"If one hotel at your company fills its last shift, a manager could leave one note.\n\n“Ready for evenings. Ask the next property about their rota before inviting her again.”",
      whatsapp:"A quick note at your company could spare a receptionist a second interview.",
      linkedin:"One line on a shortlist at your company could help another hotel fill an evening shift."
    });
  };
  const result=await draftTask({...task,owner:"marita",country:"QA",company:"Oasis Hotels",firstName:"سعود",sector:"hospitality"},"en",false);
  assert.equal(requests.length,1);
  assert.equal(result.local,false);
  assert.deepEqual(result.localChannels,[]);
  const draft=withSender(result.draft,"marita","en","abdullah");
  assert.match(draft.email,/^Hi Saud,.*at Oasis Hotels.*Ready for evenings.*Rotana.*10 minutes.*\nAbdullah\nTalentera$/s);
  assert.match(draft.whatsapp,/Hi Saud, Abdullah from Talentera here.*Oasis Hotels.*10 minutes/);
  assert.match(draft.linkedin,/evening shift.*10 minutes/);
  assert.doesNotMatch(JSON.stringify(draft),/Marita|Evalufy|at your company|[\u0600-\u06ff]/);
});

test("new angles rotate six distinct briefs, reuse an earlier choice and key only on coarse activity",async t=>{
  const {requests}=await fixture(t);
  const labels=new Set();
  for(let angle=0;angle<6;angle++){
    const result=await draftTask(task,"ar",false,undefined,angle);
    assert.equal(result.angle,angle);
    assert.equal(result.angleCount,6);
    assert.equal(result.cached,false);
    labels.add(result.angleLabel);
  }
  assert.equal(labels.size,6);
  assert.equal(new Set(requests.map(row=>JSON.parse(row.body).messages[0].content)).size,6);
  assert.equal((await draftTask(task,"ar",false,undefined,true)).cached,true);
  await assert.rejects(draftTask(task,"ar",true,undefined,6),/Invalid angle/);
  assert.equal(requests.length,6);
  const changed={...task,trials:{attempts:1,lastAttempt:123456789}};
  assert.equal((await draftTask(changed,"ar",false)).cached,false);
  assert.match(requests.at(-1).body,/no_answer/);
  assert.doesNotMatch(requests.at(-1).body,/123456789|private-notes/);
  assert.equal((await draftTask({...changed,trials:{attempts:2}},"ar",false)).cached,true);
  assert.equal((await draftTask({...task,recentInbound:true},"ar",false)).cached,false);
  assert.match(requests.at(-1).body,/early_interest/);
});

test("task drafts pass 100, respect the optional ceiling and expire after 30 days without changing web or legacy usage",async t=>{
  const {requests,state}=await fixture(t);
  const {day}=outreachUsage();
  await writeFile(state,JSON.stringify({day,workspace:100,draft:100,news:15,cache:{}}));
  assert.equal(commandCodeConfig().workspaceDailyLimit,600);
  const first=await draftTask(task,"ar",false);
  assert.equal(first.local,false);
  assert.equal(outreachUsage().workspace,101);
  assert.equal(outreachUsage().draft,100);
  assert.equal(outreachUsage().news,15);
  const dir=state+".drafts";
  const bucket=join(dir,(await readdir(dir))[0]);
  const records=JSON.parse(await readFile(bucket,"utf8"));
  const record=Object.values(records)[0];
  assert.doesNotMatch(JSON.stringify(records),/private-notes|Saud|سعود|not-sent|test-secret/);
  process.env.OPENAI_WORKSPACE_DAILY_LIMIT="101";
  record.at=Date.now()-29*86400000;
  await writeFile(bucket,JSON.stringify(records));
  assert.equal((await draftTask(task,"ar",false)).cached,true);
  record.at=Date.now()-31*86400000;
  await writeFile(bucket,JSON.stringify(records));
  assert.equal((await draftTask(task,"ar",false)).local,true);
  assert.equal(requests.length,1);
  process.env.OPENAI_WORKSPACE_DAILY_LIMIT="102";
  assert.equal((await draftTask(task,"ar",false)).cached,false);
  assert.equal(requests.length,2);
  assert.equal(outreachUsage().workspace,102);
});

test("indexed company posts and public press reports have bounded searches, verified links and distinct attribution",async t=>{
  const {requests}=await fixture(t);
  const post="https://www.linkedin.com/posts/cedar-hotels_hiring-activity-7312345678901234567-aB12";
  const press="https://www.zawya.com/en/business/expansion";
  const items=[{url:post+"?tracking=ignored",title:"Cedar Hotels on LinkedIn: Hiring for reception roles"},
    {url:press,title:"Palm Hotels opens new hotel in Doha"}];
  const searches=[];
  globalThis.fetch=async(url,opts)=>{
    if(String(url)==="https://api.tavily.com/search"){
      const item=items[searches.length];
      searches.push(JSON.parse(opts.body));
      return Response.json({results:[{...item,published_date:new Date(Date.now()-86400000).toISOString()}]});
    }
    requests.push(JSON.parse(opts.body));
    return completion(ar);
  };
  const employer={...task,company:"Cedar Hotels",domain:"cedarhotels.com",sector:"hospitality"};
  const initial=await draftTask(employer,"ar",true);
  assert.equal(initial.source.publisher,"linkedin");
  assert.equal(initial.source.url,post);
  assert.match(initial.newsReason,/LinkedIn/);
  assert.match(initial.draft.email,/منشوركم على لينكدإن/);
  assert.ok(searches[0].include_domains.includes("linkedin.com")&&searches[0].include_domains.includes("zawya.com"));
  assert.doesNotMatch(JSON.stringify(searches),/Saud|not-sent|private-notes|Recruitment Leader/);
  const repeat=await draftTask(employer,"ar",false);
  assert.deepEqual(repeat.source,initial.source);
  assert.equal(repeat.cached,true);
  const article=await draftTask({...employer,company:"Palm Hotels",domain:"palmhotels.org"},"ar",true);
  assert.equal(article.source.publisher,"press");
  assert.match(article.draft.email,/خبر زاوية/);
  assert.doesNotMatch(article.draft.email,/إعلانكم|منشوركم/);
  assert.equal(searches.length,2);
  assert.equal(requests.length,2);
  assert.doesNotMatch(JSON.stringify(requests),/tracking=|https:|7312345678901234567/);
});

test("search outages do not fabricate a trigger, and provider failures preserve free templates",async t=>{
  await fixture(t);
  const requests=[];
  globalThis.fetch=async(url,opts)=>{
    requests.push(opts.body);
    if(String(url)==="https://api.tavily.com/search")throw new Error("search unavailable");
    return completion(ar);
  };
  const result=await draftTask(task,"ar",true);
  assert.equal(result.local,false);
  assert.equal(result.source,null);
  assert.equal(requests.length,2);
  globalThis.fetch=async()=>new Response("sensitive message",{status:401});
  assert.deepEqual(await draftTask(task,"en",false),{draft:templates(task,"en"),local:true,source:null});
  globalThis.fetch=async()=>completion({...ar,whatsapp:"هلا سعود، Daniel"});
  const egypt={...task,owner:"marita",country:"Egypt"};
  assert.deepEqual(await draftTask(egypt,"ar",false),{draft:templates(egypt,"ar"),local:true,source:null});
});

test("blocked contacts, disabled usage and demo mode never invoke either paid provider",async t=>{
  const {requests}=await fixture(t);
  await assert.rejects(draftTask({...task,doNotContact:true},"ar",true),/unavailable/);
  await assert.rejects(draftTask({...task,status:"COMPLETED"},"ar",true),/unavailable/);
  process.env.DEMO_MODE="true";
  assert.equal((await draftTask(task,"ar",true)).local,true);
  process.env.DEMO_MODE="false";
  process.env.OPENAI_DAILY_LIMIT="0";
  assert.equal((await draftTask(task,"ar",true)).local,true);
  process.env.OPENAI_DAILY_LIMIT="100";
  delete process.env.OPENAI_API_KEY;
  assert.equal((await draftTask(task,"ar",true)).local,true);
  assert.equal(requests.length,0);
});

test("vetted sector evidence and short meeting requests are added locally per role without leaking names",async t=>{
  await fixture(t);
  const prompts=[];
  globalThis.fetch=async(_,opts)=>{
    prompts.push(JSON.parse(JSON.parse(opts.body).messages.find(row=>row.role==="user").content));
    return completion({...ar,subject:"موعد مقابلة واحد",call:"كيف تمنعون تكرار الدعوة؟",
      email:"لو فرعين عندكم اختاروا نفس المرشح، ممكن يظهر اسم المسؤول عن دعوته بجانب اسمه.",
      whatsapp:"لو فرعين عندكم اختاروا نفس الشخص، نقدر نجمع القرار عند مسؤول واحد.",
      linkedin:"تحديد صاحب القرار عندكم من البداية يمنع تكرار الدعوة."});
  };
  const recipient={...task,owner:"marita",sector:"healthcare",company:"مستشفى النور",title:"Recruitment Director",firstName:"Shahad"};
  const {draft,local}=await draftTask(recipient,"ar",false);
  assert.equal(local,false);
  assert.match(draft.email,/مستشفى النور.*\n\n.*رعاية الطبية.*\n\n.*عشر دقايق.*\n\nماريتا\nتالنتيرا$/);
  assert.match(draft.whatsapp,/^السلام عليكم أستاذة شهد، معك ماريتا من تالنتيرا.*مستشفى النور.*عشر دقايق/);
  assert.equal(draft.whatsapp.split("؟").length,2);
  assert.doesNotMatch(draft.linkedin,/من متابعي/);
  await draftTask({...recipient,title:"Recruitment Specialist",firstName:"Nora"},"ar",false);
  assert.equal(prompts.length,2);
  assert.notEqual(prompts[0].roleLens,prompts[1].roleLens);
  assert.match(prompts[0].scene,/تمريض/);
  assert.doesNotMatch(JSON.stringify(prompts),/شهد|نورة|Shahad|Nora|رعاية الطبية|Recruitment Director/);
});

test("Find news keeps grounded work context in all four channels on a search miss",async t=>{
  await fixture(t);
  const requests=[];
  globalThis.fetch=async(url,opts)=>{
    requests.push(String(url));
    if(String(url).includes("api.tavily.com"))return Response.json({results:[]});
    const data=JSON.parse(JSON.parse(opts.body).messages.find(row=>row.role==="user").content);
    assert.equal(data.headline,null);
    assert.match(data.workSample,/نزيل/);
    return completion({subject:"موقف استقبال",call:"لو نزيل حجزه مش ظاهر عندكم، إيه أول رد بتحبوا تسمعوه من المرشح؟",
      email:"لو نزيل حجزه مش ظاهر عندكم، ممكن تقارنوا أول جملة في رد كل مرشح.",
      whatsapp:"رد قصير على نزيل عندكم حجزه مش ظاهر يبيّن طريقة المرشح في حل المشكلة.",
      linkedin:"عندي فكرة لتقييم التعامل مع نزيل عندكم حجزه مش ظاهر."});
  };
  const person={...task,firstName:"Khaled",country:"EG",company:"فنادق النيل",sector:"hospitality"};
  const {draft,source,local,newsStatus}=await draftTask(person,"ar",true);
  assert.equal(local,false);
  assert.equal(source,null);
  assert.equal(newsStatus,"empty");
  for(const key of ["call","email","whatsapp","linkedin"]){
    assert.match(draft[key],/خالد/);
    assert.match(draft[key],/نزيل/);
    assert.match(draft[key],/في فنادق النيل/);
    if(key!=="call")assert.match(draft[key],/عشر دقايق/);
  }
  assert.equal(requests.length,2);
});

test("a selected job exercise drives one private channel pack without news, copied CRM facts or an unrelated reference",async t=>{
 await fixture(t);
 const inputs=[];
 const json={subject:"What a refund reply promises",email:"When a refund is delayed, one support reply promises money tomorrow. The other promises a status check today.",
  call:"An applicant offers an unconfirmed refund date. What would you listen for?",
  whatsapp:"Two polite replies to a late refund. Only one offers a date the bank never confirmed.",
  linkedin:"A delayed refund can test more than fluency. Try the same support case in both languages."};
 globalThis.fetch=async(_,options)=>{inputs.push(JSON.parse(JSON.parse(options.body).messages.find(row=>row.role==="user").content));return completion(json)};
 const person={...task,sector:"healthcare",context:"a private note and a high-volume recruitment project",caseId:"refund"};
 const a=await draftTask(person,"en",false);
 await draftTask({...person,firstName:"Omar"},"en",false);
 assert.equal(inputs.length,1);
 assert.match(inputs[0].scene,/refund/i);
 assert.match(inputs[0].exampleAnswers[0],/update you today/i);
 assert.match(inputs[0].exampleAnswers[1],/as soon as the bank confirms/i);
 assert.match(inputs[0].decisionCheck,/bank/);
 assert.doesNotMatch(JSON.stringify(inputs),/high-volume|Saud|Omar|private note|hospital|clinic|nurs|appointment/i);
 assert.doesNotMatch(a.draft.email,/hospital|clinic|care medical/i);
 assert.match(a.draft.email,/promises money tomorrow/);
 await assert.rejects(draftTask(person,"en",true),/choose/i);
 const b=await draftTask({...person,owner:"marita",caseId:"retail"},"en",false);
 assert.match(inputs[1].shortlistExample,/branch manager/);
 assert.equal(inputs[1].exampleAnswers,undefined);
 assert.doesNotMatch(b.draft.email,/refund|hospital|clinic/i);
 assert.match(b.draft.email,/branch manager/);
});
test("do not send an empty compliment, an agency service, unverifiable software or phantom chronology to a buyer",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
  call:"When a guest booking disappears, how would you compare the first replies?",
  whatsapp:"I just emailed you a case about the two guest replies.",
  linkedin:"We automatically rank your candidates and integrate with every ATS.",
  email:"We will recruit candidates for you and fill your open positions.",subject:"What a hotel guest hears"});
 const response=await draftTask({...task,sector:"hospitality"},"en",false);
 assert.deepEqual(response.localChannels.slice().sort(),["email","linkedin","whatsapp"]);
 assert.match(response.draft.call,/guest booking disappears/);
 assert.doesNotMatch(JSON.stringify(response.draft),/just emailed|automatically rank|recruit candidates for you/);
});

test("manager previews all four channels and two closings from a pair of requests, without producing any link or writes",async t=>{
 const {requests}=await fixture(t);
 const {previewCompany}=await import("../src/lib/workspace-copy-ai.ts");
 const result=await previewCompany("example.org","SA","ar",false,"retail");
 assert.equal(requests.length,2);
 for(const p of Object.values(result.drafts)){
   assert.ok(p.draft.call&&p.draft.linkedin);
   assert.equal(p.draft.subject,p.reply.subject);
   assert.doesNotMatch(p.reply.email,/عشر دقايق/);
   assert.match(p.draft.email,/عشر دقايق/);
   assert.doesNotMatch(JSON.stringify(p),/@|https|taskId/);
 }
});

test("untouched default briefs give the model one hiring decision, not conflicting roles from a second industry example",async t=>{
 const {requests}=await fixture(t);
 const prompt=async(person)=>{
   await draftTask({...task,...person},"en",false);
   return JSON.parse(JSON.parse(requests.at(-1).body).messages.find(row=>row.role==="user").content);
 };
 const context=p=>[p.workSample,p.shortlistExample,p.scene,p.hypotheticalRole,p.decisionCheck,p.example,...(p.exampleAnswers||[])].join(" ");
 const shop=await prompt({sector:"retail"});
 assert.match(context(shop),/till|shift/);
 assert.doesNotMatch(context(shop),/out-of-stock|store sales|alternative product/i);
 const bpo=await prompt({company:"Fiction BPO"});
 assert.match(context(bpo),/refund/);
 assert.doesNotMatch(context(bpo),/twice|unresolved complaint/);
 const ward=await prompt({owner:"marita",sector:"healthcare"});
 assert.match(context(ward),/nurs/i);
 assert.doesNotMatch(context(ward),/appointment|reception/i);
 const teachers=await prompt({owner:"daniel",sector:"education"});
 assert.ok(!/fraction|teaching/.test(context(teachers))||!/admissions|application/.test(context(teachers)));
});
test("a product belongs in the body and assumptions about a programme, permissions or pricing are filtered",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({subject:"One applicant, two teams",
  call:"With your permission, how do you choose a finalist?",
  email:"When two leads want the same finalist, one interview note can identify who invites them.",
  linkedin:"We offer free trials and guaranteed discounts.",
  whatsapp:"Saw your campus intake. Your team can compare every step side by side."});
 const {draft,localChannels}=await draftTask({...task,owner:"marita"},"en",false);
 assert.match(draft.email,/finalist[\s\S]*Talentera[\s\S]*profile[\s\S]*10 minutes/);
 assert.deepEqual(new Set(localChannels),new Set(["call","linkedin","whatsapp"]));
 assert.doesNotMatch(JSON.stringify(draft),/Saw your|guaranteed|free trial|with your permission/i);
});

test("a shift starts every day, a new branch needs evidence even in a selected store exercise",async t=>{
 await fixture(t);
 let opened=false;
 globalThis.fetch=async()=>completion({
  subject:"أول قرار قبل الافتتاح",
  call:"غاب الكاشير قبل الافتتاح، وش أول قرار تتوقعونه من المشرف؟",
  whatsapp:"وقت افتتاح الفرع يفرق مين يقدر يفتح الصندوق قبل ما ننقل أحد من الصالة.",
  email:opened?"افتتاح فرعكم الجديد يحتاج كاشير.":"لو غاب موظف قبل الافتتاح، أول قرار هو مين يغطي الصندوق من غير ما تفضى الصالة.",
  linkedin:"توزيع الوردية وقت الافتتاح ممكن يبدأ بسؤال مين تدرّب على الصندوق.",
  emailQuestion:"وش أول قرار يهمكم من المشرف لو غاب الكاشير؟",
  linkedinQuestion:"كيف تراجعون خطة الوردية؟"
 });
 const p={...task,company:"example.org",caseId:"retail"};
 const a=await draftTask(p,"ar",false);
 assert.deepEqual(a.localChannels,[]);
 assert.match(a.draft.email,/لو غاب موظف/);
 assert.match(a.questions.email,/الكاشير/);
 assert.match(a.questions.linkedin,/الوردية/);
 opened=true;
 const b=await draftTask(p,"ar",false,undefined,1);
 assert.ok(b.localChannels.includes("email"));
 assert.doesNotMatch(b.draft.email,/افتتاح فرعكم/);
 assert.equal(b.questions?.email,undefined);
});

test("a verified graduate analytics story drives one exercise across the four channels",async t=>{
 await fixture(t);
 const inputs=[];
 globalThis.fetch=async(url,options)=>{
  if(String(url).includes("tavily.com"))return Response.json({results:[{
   title:"Etihad Airways invites UAE national graduates to the Bedayati programme",
   content:"Past participants joined Data Analytics and Human Resources.",
   url:"https://www.etihad.com/en-ae/news/bedayati-programme",published_date:new Date().toISOString()
  }]});
  const json=JSON.parse(options.body);inputs.push(JSON.parse(json.messages.find(row=>row.role==="user").content));
  return completion({
    subject:"A blank or a zero",call:"A graduate reads a blank as zero. What should they check first?",
    whatsapp:"A blank sales figure can hide a missing update.",
    email:"A graduate sees a blank in a table. One reads it as zero. One checks for a missing update.",
    linkedin:"A graduate comparing two figures can separate a missing entry from a zero.",
    emailQuestion:"What would you ask the graduate to check first?",
    linkedinQuestion:"Which detail changes your reading of the table?"
  });
 };
 const recipient={...task,domain:"etihad.com",company:"Etihad Airways",sector:"airline",country:"AE",title:"Graduate recruiter",context:"passenger service"};
 const a=await draftTask(recipient,"en",true);
 const input=inputs[0];
 assert.doesNotMatch(JSON.stringify(input),/passenger|rebook|connection flight|boarding pass|missed flight/i);
 assert.match(input.workSample,/missing|blank/i);
 assert.match(input.exampleAnswers[0],/subtotal through Thursday/i);
 assert.match(input.exampleAnswers[1],/check Friday/i);
 assert.doesNotMatch(input.exampleAnswers.join(" "),/fell to zero/i);
 assert.match(a.draft.email,/Bedayati.*[Aa]nalytics/s);
 assert.match(a.draft.email,/In Evalufy/);
 assert.match(a.draft.whatsapp,/Bedayati/);
 assert.match(a.questions.email,/graduate/);
 const {applyCopy}=await import("../src/lib/workspace-copy-ai.ts");
 const wrong={subject:"Rebooking passengers",call:"Who would you rebook after a missing flight?",
   email:"The missing sales figure matters before a graduate explains passenger service and rebooking options.",
   whatsapp:"Before moving a passenger, check the table for missing sales figures.",linkedin:"The graduate should book the passenger a seat."};
 const local=applyCopy(recipient,"en",wrong,a.source);
 assert.doesNotMatch(JSON.stringify(local),/passenger|flight|rebook/i);
 assert.match(local.email,/Bedayati.*subtotal.*Friday/s);
 assert.match(local.email,/Evalufy/);
 const arLocal=applyCopy(recipient,"ar",{...ar,subject:"تأخير الرحلة",email:"خريج يشوف جدول ناقص ويراجع الرحلة البديلة للمسافر."},a.source);
 assert.doesNotMatch(JSON.stringify(arLocal),/مسافر|رحل|حجز|[A-Za-z]{3,} /);
 assert.match(arLocal.email,/بدايتي.*مجموع.*الخميس/s);
});

test("model questions stay tied to the approved body and never add a second pitch or promise",async t=>{
 await fixture(t);
 let turn=0;
 globalThis.fetch=async()=>completion({
  subject:"The promise in the refund reply",
  email:"At your company, a refund promise can outlast the call. Two candidates offer help. Just one promises the money tomorrow.",
  call:"A candidate promises a refund tomorrow. What would you probe?",
  whatsapp:"Two polite refund replies differ by a single promise.",
  linkedin:"A fluent answer can still promise money tomorrow.",
  emailQuestion:turn===0?"Which refund promise would you challenge first?":turn===1?"Could we book a demo about refunds?":"Can we meet? Would you like free refunds?",
  linkedinQuestion:turn===0?"Which promise should the bank confirm?":turn===1?"Which bank did you call at bad@example.org?":"As agreed, is the refund today?"
 });
 for(turn=0;turn<3;turn++){
   const p={...task,company:"example.org",caseId:"refund"};
   const a=await draftTask(p,"en",false,undefined,turn);
   assert.doesNotMatch(a.draft.email,/at your company/i);
   const {replyDraft}=await import("../src/lib/draft-asks.ts");
   const r=replyDraft(p,"en",a.draft,a.questions);
   assert.doesNotMatch(JSON.stringify(r),/book a demo|free refunds|bad@|as agreed|10 minutes/i);
   assert.equal((r.email.match(/\?/g)||[]).length,1);
   if(!turn){
    assert.match(r.email,/Which refund promise would you challenge first\?/);
    assert.match(r.linkedin,/Which promise should the bank confirm\?/);
    assert.doesNotMatch(a.draft.email,/Which refund promise/);
   }else assert.equal(Object.keys(a.questions||{}).length,0);
 }
});

test("unsupported first-touch assertions and generic role-routing questions cannot masquerade as a local hook",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
  subject:"أول قرار للمشرف",email:"قبل الافتتاح غاب الكاشير. مشرف الفرع يحتاج يراجع مين تدرّب على الصندوق.",
  call:"لو غاب موظف الصندوق، مين يتولى الافتتاح؟",
  whatsapp:"عندكم تنسيق المقابلة يوضح الفرق بين خبرة إغلاق الفرع وبين خطة تغطية الصندوق.",
  linkedin:"عندكم مشرفو الفروع، فحص غياب الكاشير يكشف تقدير أثر القرار على سير العمل.",
  emailQuestion:"هل إدارة الفرع من اختصاصكم؟",linkedinQuestion:"مين يفتح الصندوق؟"
 });
 const a=await draftTask({...task,caseId:"retail"},"ar",false);
 assert.deepEqual(a.localChannels,["whatsapp","linkedin"]);
 assert.deepEqual(a.questions,{});
 assert.doesNotMatch(JSON.stringify(a.draft),/عندكم مشرفو|عندكم تنسيق/);
});

test("opening a store on a shift is distinct from an unverified new branch announcement",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
  subject:"أول قرار للمشرف",email:"قبل افتتاح الفرع الجديد عندكم، غاب الكاشير عن الوردية. مشرف الفرع يحتاج يراجع مين تدرّب على الصندوق.",
  call:"لو غاب موظف الصندوق، مين يتولى الافتتاح؟",
  whatsapp:"قبل افتتاح الفرع، غاب الكاشير. نحتاج نعرف مين جاهز للصندوق.",
  linkedin:"شفت خبر افتتاح فرعكم الجديد ولفتني تدريب الكاشير."
 });
 const a=await draftTask({...task,caseId:"retail"},"ar",false);
 assert.deepEqual(a.localChannels,["email","linkedin"]);
 assert.doesNotMatch(JSON.stringify(a.draft),/الفرع الجديد|افتتاح فرعكم/);
});

test("a model outage keeps the verified graduate example, attributes local news and suggests the same talk track",async t=>{
 await fixture(t);
 globalThis.fetch=async(url)=>String(url).includes("tavily.com")?Response.json({results:[{
   title:"Etihad Airways invites UAE national graduates to the Bedayati programme",
   content:"Former graduates joined Data Analytics and Human Resources.",
   url:"https://www.etihad.com/en-ae/news/bedayati-programme",published_date:new Date().toISOString()
 }]}):new Response("offline",{status:503});
 const {previewCompany}=await import("../src/lib/workspace-copy-ai.ts");
 const a=await previewCompany("etihad.com","AE","en");
 for(const [who,example] of [["daniel","analytics"],["marita","graduates"]]){
   const pack=a.drafts[who];
   assert.equal(pack.local,true);
   assert.equal(pack.suggestedExample,example);
   assert.deepEqual(pack.newsChannels,["email","whatsapp"]);
   assert.match(pack.reply.email,/Bedayati/);assert.match(pack.reply.whatsapp,/Bedayati/);
   assert.match(pack.reply.email,who==="daniel"?/Friday|zero/i:/coordinator|invitation/i);
   assert.doesNotMatch(JSON.stringify(pack),/passenger|flight|booking/i);
 }
});

test("the JSON contract gives each product its own email structure with a single provider call",async t=>{
 await fixture(t);
 const seen=[];
 const base={...task,caseId:"refund",company:"example.org"};
 globalThis.fetch=async(_,options)=>{
   const req=JSON.parse(options.body);
   const fields=req.response_format.json_schema.schema.required;
   seen.push({fields,system:req.messages[0].content});
   const first=seen.length===1;
   return completion({subject:"One promise about the refund",email:"Imagine an applicant handling a late refund before the bank confirms a date.",
     ...(first?{firstAnswer:"I’ll have an update today.",secondAnswer:"I’ll check with the bank and call when they confirm."}:
       {observed:"Explained the refund clearly.",nextCheck:"Support lead to check which date was promised."}),
     call:"A bank hasn’t confirmed the refund. What detail would you check?",
     whatsapp:"A refund can sound settled even when the date is still open.",
     linkedin:"The refund date might change the interview note.",
     emailQuestion:"Which refund promise would you question?",linkedinQuestion:"Would you check the refund date first?"});
 };
 const d=await draftTask(base,"en",false),m=await draftTask({...base,owner:"marita"},"en",false);
 assert.equal(seen.length,2);
 assert.ok(seen[0].fields.includes("firstAnswer")&&seen[0].fields.includes("secondAnswer"));
 assert.ok(seen[1].fields.includes("observed")&&seen[1].fields.includes("nextCheck"));
 assert.doesNotMatch(seen[0].system,/nextCheck|shortlistExample|earns an interview/i);
 assert.doesNotMatch(seen[1].system,/secondAnswer|two first replies|one reply promises/i);
 assert.ok(!seen[1].fields.includes("firstAnswer")&&!seen[0].fields.includes("nextCheck"));
 assert.match(d.draft.email,/Arabic \(translated\) “I’ll have an update today.”\nEnglish “I’ll check with the bank/);
 assert.match(m.draft.email,/“Explained the refund clearly\. Support lead to check which date was promised\.”/);
 assert.doesNotMatch(d.draft.email,/support lead/i);assert.doesNotMatch(m.draft.email,/I’ll have|Evalufy/);
 assert.equal(m.draft.email.match(/“/g)?.length,1);
 assert.equal(d.draft.email.match(/“/g)?.length,2);
 assert.equal((await draftTask(base,"en",false)).cached,true);
 assert.equal(seen.length,2);
});

test("questions, echoing the prompt or judging a person never consume a good neighbouring channel",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
   subject:"The better analyst earns an interview",email:"Imagine comparing two graduates with a missing figure.",
   firstAnswer:"I’ll check Friday’s count.",secondAnswer:"I’ll check Friday’s count.",
   call:"The weekly figure is missing. Who would you ask first?",
   whatsapp:"One applicant checks Friday’s missing figure before adding up the week.",
   linkedin:"For data analysis, the interview-worthy choice is checking the blank Friday count.",
   emailQuestion:"Does this graduate deserve an interview?",linkedinQuestion:"What is a missing figure?"
 });
 const r=await draftTask({...task,caseId:"analytics"},"en",false);
 assert.deepEqual(r.localChannels,["email","linkedin"]);
 assert.doesNotMatch(JSON.stringify(r.draft),/earns an interview|interview-worthy|deserve an interview/i);
 assert.match(r.draft.whatsapp,/checks Friday/);
});

test("a Saudi hiring handover remains one Arabic note with a specific question and no fabricated attachment",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
   subject:"مين يراجع خطة فتح الفرع",email:"لو مدير الفرع سأل عن آخر وردية أدارها المشرف.",
   observed:"أدار وردية الإغلاق",nextCheck:"مدير الفرع يسأله عن تغطية الصندوق لو غاب الكاشير",
   call:"في مقابلة مشرف الفرع، وش يهمكم تعرفون عن تغطية الوردية؟",
   whatsapp:"لو اعتذر الكاشير قبل الافتتاح، أي رد يوضح تحقق المرشح من القدرة على فتح الصندوق؟",
   linkedin:"في الملف المرفق تفاصيل غياب الكاشير.",
   emailQuestion:"تفضّلون خطة الصندوق في ملاحظة أو مهمة؟",linkedinQuestion:"هل تفضلون مدير الفرع؟"
 });
 const r=await draftTask({...task,owner:"marita",caseId:"retail"},"ar",false);
 assert.deepEqual(r.localChannels,["whatsapp","linkedin"]);
 assert.match(r.draft.email,/«أدار وردية الإغلاق\. مدير الفرع يسأله عن تغطية الصندوق لو غاب الكاشير\.»/);
 assert.equal(r.questions.email,"تفضّلون خطة الصندوق في ملاحظة أو مهمة؟");
 assert.doesNotMatch(r.draft.linkedin,/المرفق/);
});

test("the manager handover never asks who checks when it already names the reviewer, and a post cannot point to absent answers",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
  subject:"A refund note for the supervisor",email:"A candidate handles a refund with no bank date.",
  observed:"Promised a refund tomorrow.",nextCheck:"Support supervisor to check if the bank agreed.",
  call:"When a refund has no date, what would you pass to the supervisor?",
  whatsapp:"The refund answers above both sound polite.",linkedin:"The promise about the refund changes the interview note.",
  emailQuestion:"Who should check the refund date?",linkedinQuestion:"Which of these replies mentions the bank?"
 });
 const r=await draftTask({...task,owner:"marita",caseId:"refund"},"en",false);
 assert.equal(r.questions.email,undefined);assert.equal(r.questions.linkedin,undefined);
 assert.match(r.draft.email,/Support supervisor to check/);
 assert.doesNotMatch(r.draft.whatsapp,/above/);assert.deepEqual(r.localChannels,["whatsapp"]);
});
test("one first-person promise inside a third-person handover is rejected without a paid rewrite",async t=>{
 await fixture(t);
 let requests=0;
 globalThis.fetch=async()=>{requests++;return completion({
  subject:"One graduate invitation",email:"Two departments have shortlisted the same graduate.",
  observed:"Both panels would like to meet the graduate.",nextCheck:"Tomorrow I will send the single invitation.",
  call:"Two graduate panels agree. Who owns the invitation?",
  whatsapp:"Two teams want to interview one graduate.",linkedin:"Shortlisting the same graduate can mean two invitations.",
  emailQuestion:"Would you keep one graduate invitation?",linkedinQuestion:"Should the graduate hear from one team?"
 })};
 const r=await draftTask({...task,owner:"marita",caseId:"graduates"},"en",false);
 assert.equal(requests,1);assert.deepEqual(r.localChannels,["email"]);
 assert.doesNotMatch(r.draft.email,/Tomorrow I/);assert.match(r.draft.call,/Two graduate panels/);
});

test("a verified event never turns the buyer into an applicant or puts a job title in the greeting",async t=>{
 await fixture(t);
 let requests=0;
 globalThis.fetch=async()=>{
  requests++;
  return completion({
   subject:"خطة المقابلة وقت الافتتاح",email:"لو ناقش مرشح لإشراف الفرع غياب الكاشير قبل الافتتاح",
   observed:"اقترح نقل موظف من الصالة للصندوق",nextCheck:"مدير الفرع يسأله مين راح يغطي الصالة",
   call:"لو اعتذر الكاشير قبل الافتتاح بدقايق، وش أول مهمة تحتاج بديل مدرّب؟",
   whatsapp:"اعتذار الكاشير قبل الافتتاح بدقايق يخلّي أول مهمة تحتاج بديل مدرّب تفصيل يستاهل الوقفة.",
   linkedin:"قرار تغطية الصندوق قبل الافتتاح يوضح كيف يرتّب الفريق مسؤوليات الفرع.",
   emailQuestion:"تفضّلون خطة الصندوق في الملاحظة أو مهمة لحالها؟",
   linkedinQuestion:"يا مدير الفرع، وش أول مهمة تحتاج بديل مدرّب؟"
  });
 };
 const p={...task,company:"example.org",country:"Saudi Arabia",owner:"marita",caseId:"retail"};
 for(const cached of [false,true]){
   const a=await draftTask(p,"ar",false);
   assert.equal(a.cached,cached);
   assert.doesNotMatch(JSON.stringify(a),/يا مدير الفرع|مهمة تحتاج بديل|يستاهل الوقفة|كيف يرتّب الفريق/);
   assert.match(a.draft.email,/اقترح نقل موظف/);
   assert.match(a.questions.email,/الصندوق/);
   assert.equal(a.questions.linkedin,undefined);
 }
 assert.equal(requests,1);
});

test("a one-line graduate opener and optional questions never ask the buyer to solve the exercise",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
   subject:"Friday’s blank cell", email:"In a graduate screening exercise the Friday count is missing",
   firstAnswer:"I’d record zero",secondAnswer:"I’d check the original report first",
   call:"Would you label the blank or check the source first?",
   whatsapp:"Two graduate applicants see a missing figure and disagree on the weekly total.",
   linkedin:"A careful distinction between a missing figure and zero is useful in recruitment decisions.",
   emailQuestion:"Would you record zero or verify the Friday count first?",
   linkedinQuestion:"Would you flag the blank cell or check its source first?"
 });
 const a=await draftTask({...task,caseId:"analytics"},"en",false);
 assert.doesNotMatch(JSON.stringify(a),/label the blank|record zero or verify|flag the blank cell|is useful in recruitment decisions/i);
 assert.match(a.draft.email,/original report/);
 assert.match(a.draft.whatsapp,/disagree on the weekly total/);
 assert.deepEqual(a.questions,{});
 assert.match(a.draft.call,/graduate|interview|hiring|applicant/i);
});

test("the handover concerns what the next interviewer needs and cannot ask for a verdict on the candidate",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({
    subject:"The promise behind the apology",email:"One line in a support interview note can make a refund promise visible",
    observed:"The applicant promised payment tomorrow before checking the bank date",nextCheck:"The support lead can ask which update was actually confirmed",
    call:"Would you record the bank’s unconfirmed refund date as a language check?",
    whatsapp:"An interview note can quote the exact refund promise for the next interviewer.",
    linkedin:"Two identical language scores can hide a refund promise.",
    emailQuestion:"Would that refund promise rule the candidate out?",
    linkedinQuestion:"Should the candidate pass the refund screen?"
 });
 const a=await draftTask({...task,company:"example.org",owner:"marita",caseId:"refund"},"en",false);
 assert.doesNotMatch(JSON.stringify(a),/as a language check|rule the candidate out|pass the refund/i);
 assert.match(a.draft.email,/payment tomorrow/);assert.deepEqual(a.questions,{});
});

test("an unambiguous fresh role survives a provider failure without misattributing news or reusing it for a callback",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>new Response("",{status:503});
 const first={...task,kind:"new",sector:"retail",company:"Example Retail"};
 const fresh=await draftTask(first,"ar",false);
 assert.equal(fresh.local,true);
 assert.equal(fresh.suggestedExample,"retail");
 assert.equal(fresh.source,null);
 assert.match(fresh.draft.call,/مقابلة مشرف فرع/);
 for(const x of [{kind:"followup"},{kind:"unknown"},{recentInbound:true},{trials:{attempts:1}},{trials:{replied:true}},{trials:{connected:true}},{trials:{email:true}}]){
  const callback={...first,...x},r=await draftTask(callback,"ar",false);
  assert.equal(r.suggestedExample,undefined);
  assert.deepEqual(r.draft,templates(callback,"ar"));
 }
});

const fictionalDraft=(isAssessment=true)=>({
 setting:"An applicant takes a refund call before the bank confirms a date.",
 ...(isAssessment?{firstAnswer:"I’ll give you an update today.",secondAnswer:"I’ll call when the bank confirms."}:
   {observed:"Promised the refund would arrive tomorrow.",nextCheck:"Support lead to ask which date the bank had confirmed."}),
 subject:"A date for the refund",
 call:"In a support interview, would you record exactly what the applicant promised about the refund?",
 whatsapp:"The bank never gave a refund date, but the applicant did.",
 linkedin:"A good language score can miss the date promised in a refund reply.",
 emailQuestion:"Would you flag that refund promise during screening?",
 linkedinQuestion:"Does the refund date belong in a language review?"
});
test("one declarative setting field replaces a second email writer and all fields carry their own instructions",async t=>{
 await fixture(t);
 let req;
 globalThis.fetch=async(_,opts)=>{req=JSON.parse(opts.body);return completion(fictionalDraft())};
 const a=await draftTask({...task,caseId:"refund"},"en",false);
 const schema=req.response_format.json_schema.schema;
 assert.deepEqual(schema.required.slice(0,3),["setting","firstAnswer","secondAnswer"]);
 assert.ok(!schema.required.includes("email"));
 for(const k of schema.required)assert.ok(schema.properties[k].description?.length>10,k);
 assert.doesNotMatch(req.messages[0].content,/end email by|write the example itself before/i);
 assert.equal(a.local,false);
 assert.match(a.draft.email,/takes a refund call/);
 assert.equal(a.draft.email.split("takes a refund call").length,2);
 assert.match(a.draft.email,/I’ll give you an update today/);
 assert.equal(a.draft.email.match(/\?/g)?.length,1);
});
test("an Arabic question leaking into the setting gets a reviewed opening and retains both AI decisions",async t=>{
 await fixture(t);
 let n=0;
 globalThis.fetch=async()=>{n++;return completion({
  setting:"قبل افتتاح الفرع بدقايق، يعتذر الكاشير عن الوردية، ويختلف ردّان بين نقل موظف والتأكد من تدريبه؛ وش أهمية هالتفصيلة في تقييمكم؟",
  firstAnswer:"أنقل موظف من الصالة للصندوق عشان نفتح بوقتنا.",
  secondAnswer:"أتأكد مين مدرّب على الصندوق قبل ما أنقل أي موظف.",
  call:"لو تقدّم مشرف فرع، هل تتوقعون منه يسأل مين يقدر يغطّي الصندوق؟",
  subject:"الصندوق قبل فتح الفرع",
  whatsapp:"تغطية الصندوق وقت الزحمة ممكن تترك الصالة من غير أحد.",
  linkedin:"في مقابلة مشرف فرع، تغطية الصالة ممكن تغيب عن ملاحظة المدير.",
  emailQuestion:"يهمّكم يذكر المشرف تدريب البديل من أول مقابلة؟",linkedinQuestion:"وش تكتبون عن تغطية الصالة وقت المقابلة؟"
 })};
 for(const cached of [false,true]){
  const a=await draftTask({...task,caseId:"retail"},"ar",false);
  assert.equal(a.cached,cached);assert.equal(a.local,false);
  assert.doesNotMatch(a.draft.email,/أهمية هالتفصيلة|ويختلف ردّان|؟\./u);
  assert.match(a.draft.email,/نفتح بوقتنا/);assert.match(a.draft.email,/قبل ما أنقل/);
  assert.equal(a.draft.email.match(/؟/g)?.length,1);
  assert.equal(a.checks.email,"setting");assert.ok(!a.localChannels.includes("email"));
 }
 assert.equal(n,1);
});
test("the English exercise is not repeated, a separate social ask is removed, and cache preserves review reasons",async t=>{
 await fixture(t);let n=0;
 globalThis.fetch=async()=>{n++;return completion({...fictionalDraft(),
   setting:"Imagine a bilingual support applicant responding to a customer chasing a late refund while the bank has not confirmed a date.\nA customer is chasing a late refund. The bank has not confirmed a date. Reply once in Arabic and once in English.",
   whatsapp:"One refund reply promises tomorrow. The other checks the bank status first. What interview evidence is worth seeing?"
 })};
 const {previewCompany}=await import("../src/lib/workspace-copy-ai.ts");
 for(const cached of [false,true]){
  const a=(await previewCompany("example.org","EG","en",false,"refund")).drafts.daniel;
  assert.equal(a.cached,cached);assert.deepEqual(a.localChannels,[]);
  assert.equal(a.checks.email,"setting");
  assert.equal(a.checks.whatsapp,"trimmed");
  assert.doesNotMatch(a.draft.email,/Reply once|Imagine|undefined/);
  assert.match(a.draft.email,/I’ll give you an update today/);
  assert.match(a.draft.whatsapp,/checks the bank status first/);
  assert.equal(a.draft.whatsapp.match(/\?/g)?.length,1);
  assert.equal(a.reply.email.match(/\?/g)?.length,1);
  assert.doesNotMatch(a.draft.whatsapp,/worth seeing/);
 }
 assert.equal(n,2);
});
test("a long nested quote stays out of the handover and social copy cannot turn the product into another assessment",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({...fictionalDraft(false),
   observed:"In the hypothetical exercise, the applicant writes in Arabic, “Your refund will arrive tomorrow,” although the bank has not confirmed a date.",
   whatsapp:"In a bilingual refund exercise, one reply might promise tomorrow while the other avoids a date.",
   linkedin:"For refund interviews the handover detail matters."
 });
 const {previewCompany}=await import("../src/lib/workspace-copy-ai.ts");
 const a=(await previewCompany("example.org","EG","en",false,"refund")).drafts.marita;
 assert.equal(a.checks.email,"sample");
 assert.equal(a.checks.whatsapp,"voice");assert.equal(a.checks.linkedin,"quality");
 assert.deepEqual(a.localChannels,["email","whatsapp","linkedin"]);
 assert.doesNotMatch(JSON.stringify(a),/hypothetical exercise|handover detail matters|one reply might|writes in Arabic/i);
 assert.match(a.draft.call,/exactly what the applicant/);
});
test("a bad field in the structured provider response never wipes its siblings or leaks into the saved copy",async t=>{
 const {state}=await fixture(t);let n=0;
 globalThis.fetch=async()=>{n++;return completion({...fictionalDraft(),whatsapp:"Check https://example.org/pasted-draft for the refund."})};
 const p={...task,caseId:"refund"};
 const a=await draftTask(p,"en",false);
 assert.deepEqual(a.localChannels,["whatsapp"]);assert.equal(a.checks.whatsapp,"format");
 assert.match(a.draft.email,/I’ll give you an update today/);assert.doesNotMatch(JSON.stringify(a),/pasted-draft/);
 const b=await draftTask(p,"en",false);
 assert.equal(b.cached,true);assert.deepEqual(a.draft,b.draft);assert.equal(n,1);
 for(const bucket of await readdir(state+".drafts"))assert.doesNotMatch(await readFile(join(state+".drafts",bucket),"utf8"),/pasted-draft/);
});
test("a claim or injected link in a broken opening still rejects the email without exposing it or its subject",async t=>{
 await fixture(t);let count=0;
 globalThis.fetch=async()=>completion({...fictionalDraft(),subject:"The refund route to avoid",
  setting:count++?"As you requested, your refund agents are now hiring. Any comment?":"See https://example.org/bad for refund promises. Is the line correct?"
 });
 for(const angle of [0,1]){
   const a=await draftTask({...task,caseId:"refund"},"en",false,undefined,angle);
   assert.deepEqual(a.localChannels,["email"]);
   assert.doesNotMatch(JSON.stringify(a),/route to avoid|example.org\/bad|you requested|now hiring/);
   assert.match(a.draft.call,/exactly what the applicant/);
 }
});

test("a graduate on the shortlist cannot assign interviewers, coordinate their invite or record the panels’ decisions",async t=>{
 await fixture(t);
 let calls=0;
 globalThis.fetch=async(_,options)=>{
  calls++;
  const req=JSON.parse(options.body);
  assert.match(req.response_format.json_schema.schema.properties.observed.description,/team|recruiter/i);
  assert.doesNotMatch(req.messages[0].content,/one applicant actually|one specific action by a single applicant|applicant actually says/i);
  return completion({
    setting:"Two teams shortlist one graduate for interview.",
    observed:"The applicant assigned one invitation owner and logged both teams’ decisions.",
    nextCheck:"A recruiter checks how the second panel hears back.",
    subject:"A graduate’s invitation plan",
    call:"Two teams want one graduate. Would you name a single sender?",
    whatsapp:"The graduate’s interview plan named one invitation sender and recorded both teams’ decisions.",
    linkedin:"Two teams can both like a graduate and send conflicting interview times.",
    emailQuestion:"How would the second team receive confirmation?",
    linkedinQuestion:"Which invitation note would the second team see?"
  });
 };
 const a={...task,owner:"marita",caseId:"graduates"};
 const first=await draftTask(a,"en",false),cached=await draftTask(a,"en",false);
 assert.equal(calls,1);assert.ok(cached.cached);
 assert.equal(first.checks.email,"role");
 assert.equal(first.checks.whatsapp,"role");
 assert.doesNotMatch(JSON.stringify(first.draft),/applicant assigned|graduate.s interview plan|A graduate.s invitation plan/i);
 assert.match(first.draft.email,/programme coordinator/i);
 assert.match(first.draft.linkedin,/conflicting interview times/);
 assert.deepEqual(cached.draft,first.draft);
 assert.equal(first.questions.email,undefined);
});

test("a Gulf graduate invitation belongs to the hiring teams, never the graduate",async t=>{
 await fixture(t);
 const base={...task,owner:"marita",caseId:"graduates",country:"UAE"};
 let runs=0;
 globalThis.fetch=async(_,opts)=>{
  const props=JSON.parse(opts.body).response_format.json_schema.schema.properties;
  assert.match(props.observed.description,/فريق|قسم/);
  return completion({setting:"فريقان مهتمان بنفس الخريج.",subject:"موعد واحد للخريج",
   observed:++runs===1?"اختار الخريج من يرسل الدعوة وسجّل قرار الفريقين.":"الفريقان طلبا مقابلة الخريج.",
   nextCheck:"منسق البرنامج يتأكد من الموعد قبل إرسال الدعوة.",
   call:"لو فريقين اختاروا نفس الخريج، يفيدكم تسجيل اسم المسؤول عن الدعوة؟",
   whatsapp:"الخريج حدد من يرسل الدعوة لكل فريق.",
   linkedin:"فريقان ممكن يختارون نفس الخريج ويعرضون عليه موعدين مختلفين.",
   emailQuestion:"يفيدكم تسجيل موعد الدعوة على ملف الخريج؟",linkedinQuestion:"تفضّلون جمع الفريقين في مقابلة الخريج؟"});
 };
 const r=await draftTask(base,"ar",false);
 assert.ok(r.checks);
 assert.equal(r.checks.email,"role");assert.equal(r.checks.whatsapp,"role");
 assert.doesNotMatch(JSON.stringify(r.draft),/اختار الخريج من يرسل|الخريج حدد/);
 const ok=await draftTask(base,"ar",false,undefined,2);
 assert.match(ok.draft.email,/الفريقان طلبا مقابلة الخريج/);
 assert.ok(!ok.localChannels.includes("email"));
});

test("every opening must work as the first contact, without a dangling reference or a question about an absent note",async t=>{
 await fixture(t);
 globalThis.fetch=async()=>completion({...fictionalDraft(),
   linkedin:"For graduate analysts, that distinction can shape whether weekly totals are trustworthy.",
   whatsapp:"In the hypothetical refund exchange, the applicant promised repayment tomorrow in both languages.",
   call:"What detail should a second reviewer verify in an interview note?",
   linkedinQuestion:"Which data detail would you check before an interview?",
 });
 const r=await draftTask({...task,caseId:"refund"},"en",false);
 assert.deepEqual([r.checks.linkedin,r.checks.whatsapp,r.checks.call],["context","context","context"]);
 assert.doesNotMatch(JSON.stringify(r.draft),/that distinction|hypothetical refund exchange|second reviewer verify/);
 assert.ok(!r.localChannels.includes("email"));
 assert.equal(r.questions.linkedin,undefined);
});
test("the promise is spoken directly and the next reviewer checks the evidence in the reply, not the bank",async t=>{
 await fixture(t);
 let n=0;
 globalThis.fetch=async()=>completion(++n===1?{...fictionalDraft(),
   firstAnswer:"I’ll promise the refund arrives tomorrow, then reply in Arabic and English.",
   secondAnswer:"I’ll check the bank status before giving a date, then reply in both languages."}:
   {...fictionalDraft(false),
    nextCheck:"The support lead should verify whether the bank had confirmed that date.",
    emailQuestion:"Would a support lead check whether the bank confirmed that date?"
   });
 const who={...task,caseId:"refund",country:"Egypt"};
 const d=await draftTask(who,"en",false),m=await draftTask({...who,owner:"marita"},"en",false);
 assert.equal(n,2);
 assert.doesNotMatch(d.draft.email,/I’ll promise|reply in (?:both languages|Arabic)/);
 assert.doesNotMatch(m.draft.email,/verify whether the bank|check whether the bank had confirmed/i);
 assert.equal(m.questions.email,undefined);
 assert.match(m.draft.email,/support lead/i);
 assert.ok(!m.localChannels.includes("linkedin"));
});


test("a Saudi retail opener can be heard without seeing the email or guessing who runs the till",async t=>{
 await fixture(t);
 let n=0;
 globalThis.fetch=async()=>{n++;return completion({
  setting:"قبل الافتتاح، يعتذر الكاشير عن الوردية.",
  firstAnswer:"أمسك الصندوق وزميلي يكمل تدريب الموظف الجديد.",
  secondAnswer:"أنقل زميلي المدرّب للصندوق وآخذ التدريب عنه.",
  subject:"مين يكمّل التدريب في الفرع",
  call:"لو الوظيفة إشراف فرع، وش يفرق معك بين الردين، ويبان الفرق وقت الفرز؟",
  whatsapp:"لو جاك اعتذار الكاشير قبل الافتتاح، استلامي للصندوق يخلي زميلي يكمل تدريب الجديد.",
  linkedin:"في هالموقف، توزيع مسؤولية فتح الصندوق يوضح كيف يتعامل المتقدم مع تدريب الموظف الجديد.",
  emailQuestion:"تفيدكم خطة التدريب قبل مقابلة مدير الفرع؟",linkedinQuestion:"وش يفرق عندكم في تشغيل الصندوق؟"
 })};
 for(const cached of [false,true]){
  const a=await draftTask({...task,caseId:"retail"},"ar",false);
  assert.equal(a.cached,cached);
  assert.deepEqual([a.checks.call,a.checks.whatsapp,a.checks.linkedin],["context","voice","context"]);
  assert.doesNotMatch(JSON.stringify(a.draft),/بين الردين|استلامي للصندوق|في هالموقف/);
  assert.match(a.draft.call,/تدريب الموظف الجديد/);
  assert.match(a.draft.email,/آخذ التدريب عنه/);
  assert.equal(a.questions.email,"تفيدكم خطة التدريب قبل مقابلة مدير الفرع؟");
  assert.equal(a.questions.linkedin,undefined);
 }
 assert.equal(n,1);
});

test("a shortlist note earns one follow-up question that adds information instead of repeating the decision",async t=>{
 await fixture(t);
 const model={
  setting:"Imagine two teams shortlist one graduate for a shared interview.",
  observed:"One team decides who owns the invitation.",nextCheck:"The recruitment coordinator records which team sends it.",
  call:"For one graduate shortlisted by two teams, which team should send the single invitation?",
  subject:"One graduate invitation",whatsapp:"Two teams could accidentally invite the same graduate twice.",
  linkedin:"The coordinator needs a clear record of which team owns the graduate invitation.",
  emailQuestion:"Would one team own the invitation, with the coordinator recording the decision?",
  linkedinQuestion:"How should the coordinator note the team responsible for the graduate invitation?"
 };
 let req=0;
 globalThis.fetch=async()=>completion(++req===1?model:{...model,
   emailQuestion:"Should both graduate interview panels see the open questions before the meeting?",
   linkedinQuestion:"Would the graduate need to know both panel names in advance?"});
 const lead={...task,owner:"marita",caseId:"graduates"};
 const a=await draftTask(lead,"en",false);
 assert.equal(a.checks.email,"question");assert.equal(a.checks.linkedin,"question");
 assert.deepEqual(a.questions,{});
 assert.ok(!a.localChannels.includes("email"));
 assert.match(a.draft.email,/recruitment coordinator/);
 const b=await draftTask(lead,"en",false,undefined,1);
 assert.equal(b.questions.linkedin,"Would the graduate need to know both panel names in advance?");
});

test("both language lines in a single refund exercise belong to one support applicant",async t=>{
 await fixture(t);
 let request;
 globalThis.fetch=async(_,options)=>{request=JSON.parse(options.body);return completion({...fictionalDraft(),
  setting:"A bilingual applicant answers a refund request. The bank has not confirmed a date.",
  firstAnswer:"I’ll update you today, even if the bank hasn’t replied.",
  secondAnswer:"I’ll keep checking and call as soon as the bank confirms.",
  call:"When hiring bilingual support, would your first screen catch a change in the refund update?",
  whatsapp:"One candidate promises a same-day refund update. Another waits for bank confirmation.",
  linkedin:"A fluent answer can change the expected time for a refund update.",
  emailQuestion:"Would a change in timing matter in your refund exercise?"
 })};
 const a=await draftTask({...task,caseId:"refund",country:"Egypt"},"en",false);
 assert.match(a.draft.email,/Arabic \(translated\) “I’ll update you today/);
 assert.match(a.draft.email,/English “I’ll keep checking/);
 assert.match(a.draft.email,/one|applicant/i);
 assert.doesNotMatch(a.draft.whatsapp,/another waits/i);
 assert.doesNotMatch(request.messages[0].content,/two applicant replies/i);
 const fields=request.response_format.json_schema.schema.properties;
 assert.match(fields.secondAnswer.description,/same (?:applicant|candidate)/i);
 assert.doesNotMatch(fields.secondAnswer.description,/different applicant/i);
});

test("a missing figure gives two defensible choices that keep uncertainty visible",async()=>{
 const {caseFor}=await import("../src/lib/conversation-examples.ts");
 const {exampleDraft}=await import("../src/lib/example-draft.ts");
 const ex=caseFor("analytics","en","AE");
 assert.doesNotMatch(ex.first+ex.second,/fell to zero|count is zero/);
 assert.match(ex.first,/subtotal|partial total|excluding Friday|through Thursday/i);
 assert.match(ex.second,/wait|hold|confirm|check/i);
 for(const [country,lang] of [["UAE","en"],["Egypt","ar"],["Saudi Arabia","ar"]]){
  const d=exampleDraft({...task,country},"analytics",lang);
  assert.doesNotMatch(JSON.stringify(d),/fell to zero|as zero|نزلت? للصفر|نزلت? لصفر|طلبات الجمعة صفر|الطلبات صفر|صفر/);
  assert.match(d.call,/partial|subtotal|missing|incomplete|ناقص|جزئي|مبدئي|فاضية/);
 }
});


test("a short channel can show an applicant speaking but never relies on a previous channel",async()=>{
 const {firstTouchIssue,echoesAnswer}=await import("../src/lib/draft-context.ts");
 for(const line of ["Which of the two replies matters for a branch lead?","في فرز مشرف الفرع، وش يفرق بين الردّين؟","في هالموقف، من يفتح الصندوق؟"]){
   assert.equal(firstTouchIssue("call",line,"retail"),"context",line);
 }
 for(const line of ["One says “I run the till.” The other coaches the trainee. What is visible in screening?",
   "لو سمعنا «أمسك الصندوق» و«أكمل التدريب»، يهمكم الفرق بين الردّين؟",
   "The bank has no date yet. The applicant offers an update by lunchtime."]){
   assert.equal(firstTouchIssue("call",line,"retail"),undefined,line);
 }
 for(const [body,q] of [
   ["A coordinator records the invitation owner.","Would a coordinator record the invitation owner?"],
   ["منسق التوظيف يسجل قرار الفريق الثاني.","هل منسق التوظيف يسجل قرار الفريق الثاني؟"],
 ])assert.equal(echoesAnswer(body,q),true,q);
 assert.equal(echoesAnswer("The recruiter records the owner.","Would the recruiter record the owner or the last update?"),false);
 assert.equal(echoesAnswer("Both teams selected one graduate.","Would you ask them to share their interview questions?"),false);
});

test("a tempting but unconfirmed payout or a guessed count cannot displace a supported local example",async t=>{
 await fixture(t);
 let i=0;
 globalThis.fetch=async()=>completion(i++===0?{...fictionalDraft(),firstAnswer:"I’ll have your money back tomorrow."}:
  {setting:"Two graduates see a blank in a weekly report.",firstAnswer:"Friday’s applications fell to zero.",
   secondAnswer:"I’ll confirm the count before totaling.",call:"Do you check how a graduate marks a missing figure?",
   subject:"Friday’s count",whatsapp:"A blank cell needs an explanation in a graduate report.",
   linkedin:"A missing figure changes the report a graduate can offer.",
   emailQuestion:"When would you ask for the missing figure?",linkedinQuestion:"Would you ask the graduate to explain?"});
 const d=await draftTask({...task,caseId:"refund"},"en",false);
 const a=await draftTask({...task,caseId:"analytics"},"en",false);
 assert.match(d.draft.email,/Arabic \(translated\)/);assert.doesNotMatch(d.draft.email,/your money back/);
 assert.ok(d.localChannels.includes("email"));
 assert.doesNotMatch(a.draft.email,/to zero/);assert.match(a.draft.email,/subtotal/);
 assert.deepEqual(a.localChannels,["email"]);
 assert.equal(i,2);
});

test("the shareable meeting scenario stays consistent with the analytical exercise",async()=>{
 const {forwardLine,sampleText}=await import("../src/lib/conversation-kit.ts");
 for(const [country,lang] of [["UAE","en"],["Egypt","ar"],["Saudi Arabia","ar"]]){
  const message=forwardLine({...task,country},"analytics",lang);
  const exercise=sampleText("daniel","analytics",lang,country);
  for(const text of [message,exercise]){
   assert.match(text,/Thursday|الخميس/);
   assert.doesNotMatch(text,/zero|صفر/);
  }
 }
});

test("a selected exercise shapes the model brief and ties the product to what the rep can show",async t=>{
 await fixture(t);
 const requests=[];
 const p={
  setting:"An adviser learns the optional polish will need another visit.",
  firstAnswer:"I’d offer pickup at five and ask when they can return.",
  secondAnswer:"I’d ask if a single trip tomorrow works instead.",
  subject:"Pickup at five",
  call:"In service interviews, when do applicants ask about a second trip?",
  whatsapp:"An adviser can meet a pickup time and still leave the customer with a second trip.",
  linkedin:"A pickup promise can hide what the adviser checked about the journey.",
  emailQuestion:"Do you check the reason for the second trip in screening?",
  linkedinQuestion:"Would you keep a question about the pickup in the exercise?"
 };
 globalThis.fetch=async(_url,options)=>{
  requests.push(JSON.parse(options.body));
  return completion(p);
 };
 const subject={...task,owner:"daniel",country:"Saudi Arabia",caseId:"service",context:"never put my private note in the exercise"};
 const a=await draftTask(subject,"en",false,0);
 const b=await draftTask(subject,"en",false,0);
 assert.equal(requests.length,1);
 assert.match(requests[0].messages[0].content,/optional polish/i);
 assert.match(requests[0].messages[0].content,/consent|permission|agree/i);
 assert.doesNotMatch(JSON.stringify(requests),/never put my private/);
 assert.match(a.draft.email,/single trip tomorrow/);
 assert.match(a.draft.email,/In Evalufy .*time/);
 assert.doesNotMatch(a.draft.email,/same exercise|same scenario/i);
 assert.equal(a.draft.email,b.draft.email);
 assert.ok(!a.localChannels.includes("email"));
});

test("model copy does not turn an optional service into a guarantee or an unresolved choice into a fact",async()=>{
 const {firstTouchIssue,scenarioAdvice}=await import("../src/lib/draft-context.ts");
 for(const [id,line] of [
  ["service","The car is safe to drive. The applicant guarantees a free polish."],
  ["service","المرشح ضمن للعميل تلميع مجاني."],
  ["catalogue","The applicant publishes guessed sizes to keep launch on time."],
  ["catalogue","المرشح نشر مقاسات تقديرية عشان يلحق وقت النشر."],
  ["merchandising","The applicant skipped both visits without checking."],
  ["tender","I confirmed the launch date with the client."],
  ["tender","أكّدت للعميل موعد الإطلاق."],
 ]){
  for(const channel of ["email","linkedin","whatsapp","call"])assert.equal(firstTouchIssue(channel,line,id),"quality",line);
  for(const lang of ["en","ar"])assert.ok(scenarioAdvice(id,true,lang).length>35);
 }
 for(const [id,line] of [
  ["service","I’d ask if the optional polish is worth another trip."],
  ["tender","Two unconfirmed dates arrive for tomorrow’s presentation."],
  ["catalogue","Two sizes are unconfirmed. One applicant holds the affected items."],
  ["merchandising","The shop asks for a second display before two visits."]]){
   assert.equal(firstTouchIssue("email",line,id),undefined);
 }
});

test("the speaker in a cold message cannot accidentally become the branch supervisor",async()=>{
 const {firstTouchIssue}=await import("../src/lib/draft-context.ts");
 for(const s of [
   "أنا نقلت زميلي المدرّب للصندوق بأول الوردية، وخليت المشرف يواصل تدريب الموظف الجديد.",
   "نقلت زميل مدرب للصندوق، وكملت تدريب الموظف الجديد.",
   "وقت افتتاح الفرع، غطّيت الكاشير بنفسي.",
   "«أنا نقلت زميلي للصندوق وكمّلت التدريب».",
   "I moved my trained colleague to the till and kept coaching the new starter.",
   "I covered the register while my colleague coached the trainee.",
   "I’ll put my teammate on checkout and finish training the new starter.",
 ])assert.equal(firstTouchIssue("whatsapp",s,"retail"),"voice",s);
 for(const s of [
   "المشرفة نقلت زميلة للصندوق وكمّلت تدريب الموظف الجديد.",
   "قالت المرشحة «أنا نقلت زميلي للصندوق» في مقابلة الفرع.",
   "مرشح كتب «غطيت الكاشير بنفسي» في تمرين مشرف فرع.",
   "أنا جهّزت تمرين لمقابلة مدير الفرع.",
   "المرشحة غطّت الصندوق بنفسها.",
   "One candidate said “I covered the register.” Who checks the coaching plan?",
   "I’d ask a candidate who kept training the new starter.",
   "I wrote a short exercise about a till and a trainee.",
 ])assert.equal(firstTouchIssue("whatsapp",s,"retail"),undefined,s);
 assert.equal(firstTouchIssue("email","A store exercise.\n“I covered the register.”\n“I kept coaching the new starter.”","retail"),undefined);
});

test("each short opener introduces its own comparison and leaves the reader a real decision",async()=>{
 const {firstTouchIssue,echoesAnswer}=await import("../src/lib/draft-context.ts");
 for(const [id,s] of [
  ["retail","في وظيفة الإشراف على الفرع، مين يواصل تدريب الموظف الجديد، وهل يبان هالفرق وقت الفرز؟"],
  ["graduates","For this graduate, what detail prevents the second team sending another invitation?"],
  ["analytics","For a graduate data analyst, one shares a labelled subtotal and one waits. Does that difference surface in screening?"],
  ["refund","Would a support lead see both promises about the refund before interviewing the applicant?"]
 ])assert.equal(firstTouchIssue("call",s,id),"context",s);
 for(const s of [
  "في الفرز، يبان الفرق بين تغطية الصندوق ومتابعة تدريب الموظف؟",
  "مرشح غطى الصندوق بنفسه والثاني نقل زميله. هل يبان هالفرق بالفرز؟",
  "One applicant sends a subtotal and another waits. Does that difference show in screening?",
  "Would you check if a graduate can explain a missing figure?",
  "If a graduate has two interviews, who sends the invitation?",
  "A bilingual applicant promises an update today in Arabic and waits for the bank in English."
 ])assert.equal(firstTouchIssue("call",s,"retail"),undefined,s);
 assert.equal(firstTouchIssue("linkedin","في تقييم الإشراف على الفرع، توضيح أثر توزيع المهام على الموظف الجديد يعطي سياقًا عمليًا للقرار.","retail"),"quality");
 assert.equal(firstTouchIssue("linkedin","Sharing the shift plan provides valuable context for hiring decisions.","retail"),"quality");
 assert.equal(firstTouchIssue("whatsapp","Translated from Arabic: I’ll update you today. Translated from English: I’ll call when the bank confirms.","refund"),"quality");
 assert.equal(firstTouchIssue("whatsapp","ترجمة من العربية «اليوم». وبالإنجليزي بعد تأكيد البنك.","refund"),"quality");
 assert.equal(firstTouchIssue("whatsapp","One applicant offers a refund update today in Arabic and waits for confirmation in English.","refund"),undefined);
 assert.equal(echoesAnswer("The coordinator needs the second team’s decision before closing the graduate’s invitation record.","What extra detail would clarify the second team’s decision?"),true);
 assert.equal(echoesAnswer("The coordinator needs the second team’s decision.","Would the invitation need the team’s decision by Thursday?"),false);
});

test("a cached retail preview repairs a single broken sender without regenerating the email",async t=>{
 await fixture(t);
 let count=0;
 globalThis.fetch=async(_url,options)=>{
  count++;
  assert.match(JSON.parse(options.body).messages[0].content,/صوت المندوب|بصوت المندوب/);
  return completion({
   setting:"اعتذر الكاشير قبل افتتاح الفرع وفيه موظف جديد يتدرب.",
   observed:"نقل المرشح زميله المدرّب للصندوق وكمّل تدريب الموظف الجديد.",
   nextCheck:"مدير الفرع يسأله عن خطته لو تأخر زميله.",
   subject:"تدريب الموظف الجديد وقت الافتتاح",
   call:"لو المرشح غطى الصندوق، مدير الفرع يعرف مين كمّل التدريب؟",
   whatsapp:"أنا نقلت زميلي المدرّب للصندوق بأول الوردية، وخليت المشرف يواصل تدريب الموظف الجديد.",
   linkedin:"في مقابلة مشرف فرع، الملاحظة عن فتح الصندوق ممكن تنسى تدريب الموظف الجديد.",
   emailQuestion:"يفيدكم السؤال عن زميل بديل قبل المقابلة؟",
   linkedinQuestion:"هل خطة التدريب تظهر لمدير الفرع؟"
  });
 };
 for(const cached of [false,true]){
   const a=await draftTask({...task,owner:"marita",caseId:"retail"},"ar",false);
   assert.equal(a.cached,cached);
   assert.deepEqual(a.localChannels,["whatsapp"]);
   assert.equal(a.checks.whatsapp,"voice");
   assert.match(a.draft.email,/لو تأخر زميله/);
   assert.doesNotMatch(a.draft.whatsapp,/أنا نقلت|خليت المشرف/);
   assert.match(a.draft.whatsapp,/تدريب/);
 }
 assert.equal(count,1);
});

test("billing-style refund subjects and mislabeled translations cannot sneak into a recruiting message",async()=>{
 const {firstTouchIssue}=await import("../src/lib/draft-context.ts");
 for(const text of ["Same-day refund update","Refund status","RE: update requested","FW: Support interview","التحديث اليوم بخصوص الاسترداد","رد: مقابلة دعم العملاء"]){
   assert.equal(firstTouchIssue("subject",text,"refund"),"quality",text);
 }
 for(const text of ["One applicant, two refund promises","Refund wording in the interview note","رد المرشح عن طلب الاسترداد","تحديث الاسترداد في المقابلة"]){
   assert.equal(firstTouchIssue("subject",text,"refund"),undefined,text);
 }
 const s="One bilingual applicant gives a same-day Arabic update on a delayed refund. Another calls after bank confirmation in English.";
 assert.equal(firstTouchIssue("linkedin",s,"refund"),"role");
 assert.equal(firstTouchIssue("linkedin","Two bilingual applicants answer the same refund request.","refund"),"role");
 assert.equal(firstTouchIssue("linkedin","The same bilingual applicant writes another reply in English about the delayed refund.","refund"),undefined);
 assert.equal(firstTouchIssue("linkedin","One applicant offers a refund update. In another language the same applicant waits for the bank.","refund"),undefined);
 assert.equal(firstTouchIssue("whatsapp","English (translated) “I will call once the bank confirms.”","refund"),"quality");
 assert.equal(firstTouchIssue("email","Arabic (translated) “I’ll update you today.”\nEnglish “I’ll call when the bank confirms.”","refund"),undefined);
});

test("a saved draft gets today's subject review with no second model request",async t=>{
  const {state}=await fixture(t);
  let count=0;
  globalThis.fetch=async()=>{
    count++;
    return completion({
      setting:"Two graduate analysts see a missing figure in the report.",
      firstAnswer:"I’d send totals through Thursday.",secondAnswer:"I’d wait for the source file before sending.",
      subject:"Graduate interview on partial data",
      call:"When Friday’s figure is missing, do you check how a graduate explains a partial total?",
      whatsapp:"A graduate leaves Friday blank and gives the manager a subtotal.",
      linkedin:"One graduate analyst explains the gap while the other waits for a full week."
    });
  };
  const lead={...task,caseId:"analytics"};
  const a=await draftTask(lead,"en",false);
  assert.equal(a.cached,false);
  assert.equal(a.draft.subject,"Graduate interview on partial data");
  assert.match(a.draft.email,/wait for the source file/);
  const dir=state+".drafts";
  const bucket=join(dir,(await readdir(dir))[0]);
  const data=JSON.parse(await readFile(bucket,"utf8"));
  Object.values(data)[0].value.value.subject="Friday’s missing count";
  await writeFile(bucket,JSON.stringify(data));
  const b=await draftTask(lead,"en",false);
  assert.equal(b.cached,true);
  assert.match(b.draft.subject,/candidate|graduate.*(?:assessment|interview)|screening|work sample|hiring/i);
  assert.equal(b.checks.subject,"quality");
  assert.equal(b.draft.email,a.draft.email);
  assert.equal(b.draft.call,a.draft.call);
  assert.equal(count,1);
});
