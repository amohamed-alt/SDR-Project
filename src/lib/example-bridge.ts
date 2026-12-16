import type {ExampleId} from "./conversation-examples.ts";
import type {OutreachLanguage} from "./outreach-copy.ts";

type Bridge=[assessment:string,hiring:string];
const bridges:Partial<Record<ExampleId,Record<"en"|"ar"|"eg",Bridge>>>={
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
