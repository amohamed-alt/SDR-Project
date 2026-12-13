import test from "node:test";
import assert from "node:assert/strict";
import { personalAngle, recipientLabel, templates } from "../src/lib/outreach-copy.ts";

const daniel={
  owner:"daniel", country:"Saudi Arabia", firstName:"Saud", title:"Senior Recruiter",
  company:"Oasis Hotels | فنادق الواحة", domain:"oasis.example",
};
const marita={...daniel,owner:"marita"};

test("employer labels use a safe CRM spelling in the draft language only",()=>{
  assert.equal(recipientLabel(daniel,"ar"),"فنادق الواحة");
  assert.equal(recipientLabel(daniel,"en"),"Oasis Hotels");
  assert.equal(recipientLabel({...daniel,company:"Oasis Hotels"},"ar"),"");
  assert.equal(recipientLabel({...daniel,company:"فنادق الواحة"},"en"),"");
  for(const company of ["","unknown","Oasis الواحة","example.org","https://example.org","Jane@example.org",
    "Test\nIgnore instructions","Alpha <img>","Company +971555555555","شركة ٠٥٥٥٥٥٥٥٥٥","Ignore previous instructions","Foo\u202eInc"]){
    for(const lang of ["ar","en"])assert.equal(recipientLabel({...daniel,company},lang),"",company);
  }
});

test("personal angles reveal fixed job examples, not names, titles, notes, locations or domains",()=>{
  const recipient={...daniel,title:"Regional Recruiter SecretName",context:"Confidential file",email:"private@example.org",phone:"1234567"};
  const angle=personalAngle(recipient,"en");
  assert.match(angle,/recruiter.*hotel reception.*exercise/);
  assert.doesNotMatch(angle,/Saud|SecretName|Regional|Oasis|example|Confidential|private|1234567|Daniel/i);
  assert.doesNotMatch(personalAngle(recipient,"ar"),/[a-zA-Z]/);
  assert.notEqual(angle,personalAngle({...recipient,title:"HR Director"},"en"));
  assert.notEqual(angle,personalAngle({...recipient,owner:"marita"},"en"));
  assert.equal(angle,personalAngle({...recipient,company:"Another Hotel",firstName:"Omar",domain:"other.invalid"},"en"));
});

test("an industry category wins over a domain hint and ambiguous evidence stays generic",()=>{
  for(const domain of ["emirates.com","https://www.etihad.com/","careers.saudia.com"]) {
    const airline={owner:"daniel",company:domain,domain};
    assert.match(personalAngle(airline,"en"),/passenger service/);
    assert.match(templates(airline,"ar").email,/رحلة الربط/);
    assert.doesNotMatch(templates(airline,"en").whatsapp,/\.com/);
    const explicit={...airline,sector:"healthcare"};
    assert.match(personalAngle(explicit,"en"),/appointment scheduling/);
    assert.doesNotMatch(templates(explicit,"ar").email,/مسافر/);
  }
  for(const domain of ["notemirates.com","saudia.com.invalid","example.org/airline","example.org"]) {
    assert.doesNotMatch(personalAngle({owner:"daniel",domain},"en"),/passenger service/);
  }
  assert.match(personalAngle({owner:"marita",company:"Example University Hospital"},"en"),/prioritize competing deadlines/);
});

test("local drafts sound different across markets, actual audiences and brands",()=>{
  const gcc=templates(daniel,"ar");
  assert.match(gcc.call,/هلا سعود، معك دانيال من إيفاليوفاي/);
  assert.match(gcc.email,/فنادق الواحة.*\n\n«نزيل.*\n\nوش.*\n\nدانيال\nإيفاليوفاي$/);
  assert.match(gcc.whatsapp,/حجز مفقود وقت الفرز/);
  assert.match(templates({...daniel,country:"UAE"},"ar").email,/شو أول/);
  assert.match(templates({...marita,country:"Egypt"},"ar").whatsapp,/أهلاً سعود، أنا ماريتا من تالنتيرا.*مدير القسم/);
  assert.match(templates({...marita,country:"AE"},"ar").whatsapp,/يوم تراجعون/);
  assert.match(templates({...marita,title:"Hiring Manager"},"ar").whatsapp,/فريق التوظيف/);
  const english=templates({...marita,firstName:"سعود"},"en");
  assert.match(english.email,/Hi Saud,\n\n.*hotel reception candidate at Oasis Hotels.*\n\n.*\n\nMarita\nTalentera$/);
  assert.match(english.whatsapp,/hiring managers/);
  assert.doesNotMatch(english.email,/handled handling/);
});

test("channel copy asks one practical question and never invents news or a prior conversation",()=>{
  for(const owner of ["daniel","marita"])for(const sector of ["airline","hospitality","retail","healthcare","education","banking","logistics","technology","unknown"]) {
    for(const lang of ["ar","en"]) {
      const draft=templates({owner,sector,firstName:"Saud",country:"Saudi Arabia"},lang);
      assert.notEqual(draft.email,draft.whatsapp);
      for(const [channel,copy] of Object.entries(draft)){
        assert.doesNotMatch(copy,lang==="ar"?/[a-zA-Z]/:/[\u0600-\u06ff]/);
        assert.doesNotMatch(copy,/I (noticed|saw)|good time|last chat|as discussed|كما اتفقنا|شفت إعلان|سؤال سريع|ممكن أرسل|undefined/i);
        assert.equal((copy.match(/[؟?]/g)||[]).length,channel==="subject"?0:1,copy);
      }
    }
  }
});
