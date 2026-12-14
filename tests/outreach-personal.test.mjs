import test from "node:test";
import assert from "node:assert/strict";
import { contactName, personalAngle, recipientLabel, templates } from "../src/lib/outreach-copy.ts";
import { employerDisplay } from "../src/lib/outreach-personal.ts";

test("known Arabic words localize only safe whole employer labels and prefer explicit spellings",()=>{
  const display=company=>employerDisplay({...daniel,company},"ar");
  assert.equal(display("Al Noor Hospital"),"مستشفى النور");
  assert.equal(display("Badr Company"),"شركة بدر");
  assert.equal(display("Al Noor Hospital | مستشفى النور التخصصي"),"مستشفى النور التخصصي");
  for(const name of ["Oasis Hotels","Amal Holdings","Al Noor @example","Al Noor | Badr","Riyadh.co","Badr\nCompany","Badr | <ignore>","Noor / Unknown","Constructor","Al Noor Foundation"])assert.equal(display(name),"");
  assert.match(templates({...marita,company:"Badr Company",title:"Human Resources Manager"},"ar").whatsapp,/مدير القسم في شركة بدر.*نبغى أسماء ثانية.*عشر دقايق/);
  assert.match(templates({...daniel,country:"Egypt",company:"Al Noor",sector:"hospitality",title:"Training Manager"},"ar").linkedin,/لفريق التدريب في النور.*نزيل وصل.*مش ظاهر.*ينفع نقارن إجابتين/);
});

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
  assert.match(gcc.email,/فنادق الواحة.*\n\n«نزيل.*\n\n.*وش.*\n\nيناسبك.*عشر دقايق.*\n\nدانيال\nإيفاليوفاي$/);
  assert.match(gcc.whatsapp,/حجز مفقود وقت الفرز/);
  assert.match(templates({...daniel,country:"UAE"},"ar").email,/شو يميّز/);
  assert.match(templates({...marita,country:"Egypt"},"ar").whatsapp,/أهلاً سعود، أنا ماريتا من تالنتيرا.*مدير القسم/);
  assert.match(templates({...marita,country:"AE"},"ar").whatsapp,/يوم تراجعون/);
  assert.match(templates({...marita,title:"Hiring Manager"},"ar").whatsapp,/فريق التوظيف/);
  const english=templates({...marita,firstName:"سعود"},"en");
  assert.match(english.email,/Hi Saud,\n\n.*hotel reception candidate at Oasis Hotels.*\n\n.*\n\nRotana.*\n\n.*10 minutes.*\n\nMarita\nTalentera$/);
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

test("first names use local spellings, honorifics and an editable phonetic fallback",()=>{
  for(const [input,expected] of [["Mohammed","محمد"],["Dr. Khaled Ahmed","خالد"],["Abdul Rahman","عبدالرحمن"],["عبد الله","عبدالله"],["Ms. Nouf","نوف"],["Abd Al Aziz","عبدالعزيز"],["Nahla","نهلة"],["Rohan","روهان"]]){
    assert.equal(contactName(input,"ar"),expected,input);
  }
  for(const bad of ["","HR Team","Unknown","sales@example.org","Mr. 123","<invalid>","J.","N/A","M"]) {
    assert.equal(contactName(bad,"ar"),"");
  }
  assert.equal(contactName("تركي","en"),"Turki");
  assert.equal(contactName("عبد الرحمن","en"),"Abdelrahman");
  assert.match(templates({...marita,firstName:"Nouf"},"ar").whatsapp,/^السلام عليكم أستاذة نوف،/);
  assert.match(templates({...marita,firstName:"Dr. Khaled"},"ar").whatsapp,/^السلام عليكم د. خالد،/);
  assert.match(templates({...marita,firstName:"Rohan"},"ar").whatsapp,/^السلام عليكم روهان،/);
});

test("practical meeting invitations differ by work, market, channel and product",()=>{
  const task={...daniel,company:"شركة الأفق للمقاولات",country:"Kuwait",sector:"unknown",firstName:"Mohammed"};
  const kw=templates(task,"ar");
  assert.match(kw.whatsapp,/هلا محمد،.*إدارة الموقع في شركة الأفق للمقاولات.*تأخر التوريد.*عشر دقايق/);
  assert.match(kw.email,/فريق التركيب/);
  const eg=templates({...marita,country:"Egypt",firstName:"Heba"},"ar");
  assert.match(eg.whatsapp,/^أهلاً هبة، أنا ماريتا من تالنتيرا.*فنادق الواحة.*سوا.*عشر دقايق/);
  assert.match(eg.linkedin,/فريق التوظيف في فنادق الواحة.*ينفع/);
  assert.doesNotMatch(eg.linkedin,/متابع|شفت|هالأسبوع/);
  assert.notEqual(eg.linkedin,eg.whatsapp);
  assert.match(eg.email,/روتانا/);
  const own=templates({...marita,company:"Rotana Hotels"},"ar").email;
  assert.match(own,/في فنادق روتانا/);
  assert.doesNotMatch(own,/روتانا استخدمت|قاعدة مرشحين/);
  assert.doesNotMatch(templates({...daniel,company:"Oasis Hotels"},"ar").email,/روتانا/);
  assert.match(templates({...marita,sector:"sports"},"en").email,/Ittihad Club/);
  assert.doesNotMatch(templates({...marita,sector:"sports",company:"نادي الاتحاد"},"ar").email,/تعمل على تالنتيرا/);
});
