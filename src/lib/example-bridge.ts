import type {ExampleId} from "./conversation-examples.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";

type Bridge=[assessment:string,hiring:string];
const bridges:Partial<Record<ExampleId,Record<"en"|"ar"|"eg",Bridge>>>={
 retail:{
  en:["In Evalufy I’d check who keeps coaching during the shift.","In Talentera I’d leave the branch manager this interview note."],
  ar:["في إيفاليوفاي نقارن كيف وزّع كل مرشح التدريب وتغطية الصندوق.","في تالنتيرا أترك لمدير الفرع ملاحظة على ملف المرشح."],
  eg:["في إيفاليوفاي أبص على مين هيكمّل التدريب أول الوردية.","في تالنتيرا أسيب لمدير الفرع ملاحظة على ملف المرشح."],
 },
 refund:{
  en:["In Evalufy I’d compare the timing in Arabic and English.","I’d leave the support lead the applicant’s wording in Talentera."],
  ar:["في إيفاليوفاي أقارن وقت التحديث بالعربي والإنجليزي.","في تالنتيرا أترك لمشرف الدعم كلام المرشح بنصّه."],
  eg:["في إيفاليوفاي بقارن ميعاد الرد بالعربي والإنجليزي.","في تالنتيرا أسيب لمشرف الدعم كلام المرشح زي ما قاله."],
 },
 graduates:{
  en:["In Evalufy I’d check how each coordinator confirms one invitation.","I’d name the invitation owner on the graduate’s Talentera profile."],
  ar:["في إيفاليوفاي أراجع كيف ينسّق المرشح دعوة واحدة.","في تالنتيرا أسجّل مسؤول الدعوة في ملف الخريج."],
  eg:["في إيفاليوفاي أشوف إزاي المرشح بينسّق دعوة واحدة.","في تالنتيرا أكتب مين هيبعت الدعوة في ملف الخريج."],
 },
 analytics:{
  en:["In Evalufy I’d compare how graduates explain a missing figure.","I’d leave the data lead this Talentera note about Friday."],
  ar:["في إيفاليوفاي أقارن شرح الخريجين للرقم الناقص.","في تالنتيرا أكتب لمسؤول التحليل ملاحظة عن رقم الجمعة."],
  eg:["في إيفاليوفاي أقارن إزاي الخريجين شرحوا الرقم الناقص.","في تالنتيرا أسيب لمسؤول التحليل ملاحظة عن رقم الجمعة."],
 },
 service:{
  en:["In Evalufy I’d compare who checks before committing to a time.","I’d keep the pickup decision on the candidate’s Talentera profile."],
  ar:["في إيفاليوفاي أقارن متى يتأكد كل مرشح من رغبة العميل.","في تالنتيرا أكتب قرار التسليم في ملف المرشح."],
  eg:["في إيفاليوفاي أقارن إمتى كل مرشح سأل العميل عن اللي يناسبه.","في تالنتيرا أسيب قرار التسليم على ملف المرشح."],
 },
 merchandising:{
  en:["In Evalufy I’d compare when each applicant checks for cover.","I’d keep the shop’s request in the Talentera interview note."],
  ar:["في إيفاليوفاي أقارن متى يطلب كل مرشح تغطية الزيارة.","في تالنتيرا أخلّي طلب المحل واضح في ملاحظة المقابلة."],
  eg:["في إيفاليوفاي أقارن إمتى كل مرشح هيطلب حد يغطّي الزيارة.","في تالنتيرا أسيب طلب المحل واضح في ملاحظة المقابلة."],
 },
 tender:{
  en:["In Evalufy I’d compare how each applicant flags the uncertainty.","I’d leave the next interviewer a Talentera note about that date."],
  ar:["في إيفاليوفاي أقارن كيف يبيّن المرشح إن الموعد مبدئي.","في تالنتيرا أترك ملاحظة عن التاريخ للي بيكمّل المقابلة."],
  eg:["في إيفاليوفاي أقارن إزاي كل مرشح يوضّح إن المعاد لسه مبدئي.","في تالنتيرا أسيب ملاحظة عن التاريخ للي هيكمّل المقابلة."],
 },
 catalogue:{
  en:["In Evalufy I’d compare the reasons for waiting or publishing.","I’d keep those two items in the Talentera interview note."],
  ar:["في إيفاليوفاي أقارن مبرر الانتظار بمبرر النشر الجزئي.","في تالنتيرا أسجّل موضوع القطعتين في ملاحظة المقابلة."],
  eg:["في إيفاليوفاي أقارن سبب الانتظار بسبب نشر جزء من المجموعة.","في تالنتيرا أكتب عن القطعتين في ملاحظة المقابلة."],
 },
};

export function exampleBridge(id:ExampleId|undefined,lang:OutreachLanguage,market:string,assessment:boolean){
 const variant=lang==="en"?"en":market==="EG"?"eg":"ar";
 return id?bridges[id]?.[variant][assessment?0:1]:undefined;
}
