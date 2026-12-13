import {contactName,marketCode,recipientLabel,repBrand,repLabel,type OutreachLanguage,type DraftSet} from "./outreach-copy.ts";
import {inferSector,type OutreachRecipient} from "./outreach-personal.ts";
import type {WorkspaceSector} from "./workspace-task-types.ts";

const talentera="https://www.talentera.com/en/customers/";
const evalufy="https://www.evalufy.com/";
const club="https://careers.ittihadclub.sa/en/privacy-statement/";
type Proof={name:string;exclude:RegExp;url:string;kind:"Customer story"|"Testimonial"|"Careers site";en:string;ar:string};
type Angle={proof?:Proof;ar:[string,string];en:[string,string]};
type Catalog=Partial<Record<WorkspaceSector,Angle>>;

// Factual claims are closed, source-bound and product-specific. Questions are
// illustrative and never presented as the named customer's reported results.
const hiring:Catalog={
  sports:{
    proof:{name:"Ittihad Club",url:club,kind:"Careers site",exclude:/ittihad|الاتحاد/i,
      ar:"بوابة التوظيف في نادي الاتحاد تعمل على تالنتيرا.",en:"Ittihad Club runs its careers site on Talentera."},
    ar:["تجهيز طاقم يوم المباراة","لو احتجتوا طاقم إضافي قبل مباراة مهمة، تقدرون ترجعون للمرشحين اللي اجتازوا المقابلة الموسم الماضي، أو تبدأون الفرز من جديد؟"],
    en:["Bringing back matchday staff","If you needed more stewards for a derby, could you pull up last season’s shortlisted applicants or would you start over?"],
  },
  healthcare:{
    proof:{name:"Care Medical",url:talentera,kind:"Testimonial",exclude:/care medical|medical care|care\.com\.sa|رعاية الطبية/i,
      ar:"فريق التوظيف في رعاية الطبية ذكر إن تالنتيرا سهّلت عليهم متابعة مراحل التوظيف وإعداد التقارير.",
      en:"Care Medical’s recruiting team highlighted how Talentera helped them track hiring stages and produce detailed reports."},
    ar:["مرشحو التمريض بين الفروع","لو مرشحة تمريض اجتازت مقابلة فرع واكتمل العدد فيه، كيف يعرف الفرع الثاني إنها جاهزة من غير ما تعيد المقابلة؟"],
    en:["One nursing interview, two sites","If a nursing vacancy closes just after a strong interview, how would a second hospital find that nurse without asking her to interview again?"],
  },
  banking:{
    proof:{name:"Al Rajhi Bank",url:talentera,kind:"Customer story",exclude:/rajhi|الراجحي/i,
      ar:"نشرنا تجربة مصرف الراجحي مع تالنتيرا.",en:"We published Al Rajhi Bank’s experience with Talentera."},
    ar:["توظيف الفروع","لو رشّح مديرين من فرعين مختلفين نفس الشخص، مين يتولى التواصل معاه عشان ما توصله دعوتين؟"],
    en:["A shared shortlist for branches","When two branch managers shortlist the same person, who takes the lead so the candidate gets one invitation?"],
  },
  airline:{
    proof:{name:"Saudia Technic",url:talentera,kind:"Customer story",exclude:/saudia|السعودية لهندسة/i,
      ar:"نشرنا تجربة السعودية لهندسة الطيران مع تالنتيرا.",en:"We shared Saudia Technic’s recruitment story with Talentera."},
    ar:["الترشيحات الفنية","لو فني اجتاز التقييم وباقي له مستند واحد، كيف يعرف مسؤول التوظيف اللي يستلم الملف إيش ينقصه؟"],
    en:["One missing document","If a technician has passed the assessment but still owes one document, how does the next recruiter know exactly what to request?"],
  },
};
const assessment:Catalog={
  healthcare:{
    proof:{name:"Bupa Arabia",url:evalufy,kind:"Testimonial",exclude:/bupa|بوبا/i,
      ar:"فريق استقطاب المواهب في بوبا العربية شارك تجربته مع إيفاليوفاي في التوظيف بأعداد كبيرة.",
      en:"Bupa Arabia’s talent team shared how they used Evalufy for high-volume hiring."},
    ar:["تجربة قصيرة لموظف الاستقبال","لو مراجع وصل بعد ما تغيّر موعده من غير ما يعرف، إيش أول جملة تتمنى تسمعها من مرشح الاستقبال قبل ما تقرر تقابله؟"],
    en:["A one-minute reception exercise","A patient arrives after an appointment was moved without their knowledge. What would you listen for in a receptionist’s first reply?"],
  },
  education:{
    proof:{name:"Taaleem",url:evalufy,kind:"Testimonial",exclude:/taaleem|تعليم القابضة/i,
      ar:"فريق تعليم استخدم إيفاليوفاي لتقييم معلمين لأكثر من ٢٦ مدرسة.",en:"Taaleem used Evalufy to assess teachers across more than 26 schools."},
    ar:["دقيقة من شرح المعلم","لو كل معلم شرح نفس الفكرة في دقيقة لطالب ما فهمها أول مرة، كيف تقارنون الشرح بين المدارس قبل المقابلات؟"],
    en:["A one-minute teaching sample","If every teacher had a minute to explain a fraction a second way, what would each principal look for before inviting them in?"],
  },
  sports:{
    ar:["اختبار قصير لفريق يوم المباراة","قبل بداية المباراة بدقائق، مشجع تذكرته صالحة والبوابة ترفضها. لو المرشح سجّل ردّه في ٣٠ ثانية، إيش أول شيء يفرق معك في طريقة تصرفه؟"],
    en:["Thirty seconds at the turnstile","A valid ticket fails at the gate minutes before kick-off. If an applicant recorded a 30-second response, what would tell you they could handle a matchday crowd?"],
  },
};
export function sectorHook(task:OutreachRecipient,lang:OutreachLanguage,sector=inferSector(task)){
  const catalog=task.owner==="daniel"?assessment:hiring;
  const angle=catalog[sector];
  if(!angle)return null;
  const ar=lang==="ar",code=marketCode(task.country);
  const name=contactName(task.firstName||"",lang);
  const company=recipientLabel(task,lang);
  const at=company?(ar?" في ":" at ")+company:"";
  const sender=repLabel(task.owner,lang),brand=repBrand(task.owner,lang);
  const hi=(ar?(["SA","AE","KW","QA","BH","OM"].includes(code)?"هلا":"مرحباً"):"Hi")+(name?" "+name:"")+(ar?"،":",");
  const intro=hi+" "+(ar?"معك "+sender+" من "+brand+". ":sender+" here from "+brand+". ");
  const [subject,question]=angle[lang];
  const proof=angle.proof&&!angle.proof.exclude.test((task.company||"")+" "+(task.domain||""))?angle.proof:undefined;
  const prompt=ar?question.replace("إيش",code==="AE"?"شو":code==="SA"?"وش":"ما"):question;
  const line=proof?.[lang]||"";
  const body=[line,prompt].filter(Boolean);
  const draft:DraftSet={
    subject:subject+at,whatsapp:intro+body.join(" "),call:intro+body.join(" "),
    linkedin:intro+body.join(" "),email:[hi,...body,sender+"\n"+brand].join("\n\n"),
  };
  return {draft,proof,sector};
}
