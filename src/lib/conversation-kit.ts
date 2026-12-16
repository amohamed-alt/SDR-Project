import {exampleWording} from "./example-wording.ts";
import { marketCode, type OutreachLanguage } from "./outreach-copy.ts";
import type { OutreachRecipient } from "./outreach-personal.ts";
import {forwardExamples} from "./forward-examples.ts";
import { answerPair, caseFor, type ExampleId } from "./conversation-examples.ts";
export { caseFor, caseOptions, chooseCase, type ExampleId } from "./conversation-examples.ts";

export function sampleText(owner:string,id:ExampleId,lang:OutreachLanguage,country?:string){
 const c=caseFor(id,lang,marketCode(country)),ar=lang==="ar";
 if(owner==="daniel"&&id==="refund")return [
  (ar?"تمرين قصير في ":"A short exercise in ")+c.role,c.problem,answerPair(id,lang,c),
  (ar?"نقطة المقارنة — ":"Compare ")+c.check+"."
 ].join("\n");
 if(owner==="daniel")return (ar?
   ["تمرين قصير في "+c.role,c.problem,"رد أول «"+c.first+"»","رد ثانٍ «"+c.second+"»","نقطة المقارنة — "+c.check+"."]:
   ["A short exercise in "+c.role,c.problem,"A — “"+c.first+"”","B — “"+c.second+"”","Compare "+c.check+"."]).join("\n");
 return (ar?
   ["مثال لملاحظة مقابلة في "+c.role,"الموقف — "+c.problem,"ملاحظة المدير — «"+c.note+"»","قبل المقابلة التالية — "+c.check+"."]:
   ["Example interview handover for "+c.role,"Situation — "+c.problem,"Manager’s note — “"+c.note+"”","Check "+c.check+"."]).join("\n");
}

// Entirely synthetic. A buyer's words, contact data and private notes never go into the agenda.
export function meetingAgenda(owner:string,id:ExampleId,lang:OutreachLanguage,country?:string){
 const {role,problem}=caseFor(id,lang,marketCode(country)),evaluation=owner==="daniel";
 if(lang==="ar")return [
  "دقيقتان · نختار مثالًا من "+role+".",problem,
  evaluation?"أربع دقائق · نقارن ردّين ونحدد ما يستحق السؤال عنه في المقابلة.":"أربع دقائق · نكتب ملاحظة مقابلة توضح ما تأكد وما يحتاج إلى مراجعة.",
  "أربع دقائق · نقرر معًا إن كان المثال مفيدًا وما الخطوة المناسبة."
 ].join("\n");
 return [
  "2 min · Pick a case from "+role+".",problem,
  evaluation?"4 min · Compare two responses and choose one point to explore at interview.":"4 min · Write one interview note showing what is known, what to check and who will check it.",
  "4 min · Decide whether the example fits and whether a next step makes sense."
 ].join("\n");
}

export const responses=[
 ["information","Send an example"],["incumbent","Already covered"],["timing","Call me later"],
 ["pricing","Pricing"],["integration","Integration"],["answered","Already replied"],
 ["referral","Wrong person"],["curious","Interesting idea"],["interested","Let’s meet"],
 ["process","Explained their process"],["exampleAnswer","Answered the exercise"],["need","Shared a problem"],
 ["declined","Not interested"],["stop","Do not contact"],
] as const;
export type BuyerReply=typeof responses[number][0];

// The rep asks for permission first. No recipient, introducer, contact
// details, private text or tracking link in the line someone might forward.
export function forwardLine(task:OutreachRecipient,id:ExampleId,lang:OutreachLanguage){
 const assessment=task.owner==="daniel",role=caseFor(id,lang,marketCode(task.country)).role;
 const brand=lang==="en"?(assessment?"Evalufy exercise":"Talentera sample note"):(assessment?"تمرين من إيفاليوفاي":"مثال من ملف مرشح في تالنتيرا");
 const locale=lang==="en"?"en":marketCode(task.country)==="EG"?"eg":"ar";
 return brand+" · "+role+"\n"+exampleWording(forwardExamples[id][assessment?"assessment":"hiring"][locale],lang,marketCode(task.country));
}

export function liveResponse(task:OutreachRecipient,lang:OutreachLanguage,id:ExampleId,reply:BuyerReply){
 const market=marketCode(task.country),ar=lang==="ar",eg=market==="EG",evaluation=task.owner==="daniel";
 const role=caseFor(id,lang,marketCode(task.country)).role;
 const advice=(line:string,next:string,canShare=false)=>({line:exampleWording(line,lang,market),next,canShare});
 switch(reply){
  case "pricing":return advice(ar?(evaluation?
     (eg?"هراجع السعر مع الفريق. تقريبًا كام مرشح عايزين تقيّموه في الدفعة؟":"أراجع السعر مع الفريق. تقريبًا كم مرشح تبون تقيّمون في الدفعة؟"):
     (eg?"هراجع السعر مع الفريق. محتاجين العرض لفرع واحد ولا لأكتر من فرع؟":"أراجع السعر مع الفريق. العرض لجهة واحدة أو لأكثر من جهة؟")):
     evaluation?"I’ll check the price with our team. Roughly how many applicants would you assess in one round?":
     "I’ll check the price with our team. Should the quote cover one location or several?",
     "Confirm the scope with sales before quoting. Scope does not establish a billing unit. Agree how to return the answer.");
  case "integration":return advice(ar?(eg?
     "خلّيني أتأكد من الفريق التقني الأول. إيه اللي محتاجين تنقلوه بين النظامين وفي أي اتجاه؟":
     "خلّيني أتأكد من الفريق التقني. وش البيانات اللي تحتاجون تنقلونها ومن أي نظام لأي نظام؟"):
     "Let me check with our technical team. Which information needs to move, and in what direction?",
     "Check the system name and version if needed. Get a technical answer before promising compatibility. Never ask for credentials or real records.");
  case "answered":return advice(ar?(eg?"شكرًا للتنبيه، هراجع الرد الأول.":"شكرًا للتنبيه، أراجع ردّكم أول."):"Thanks for letting me know. I’ll check your reply first.",
     "Pause this contact and check the inbox or original conversation. Gmail here is send-only. Continue only with what the buyer asked for.");
  case "stop":return advice("","Stop outreach. Record the request in HubSpot and alert your manager. The workspace block does not update HubSpot preferences. For a channel-specific request, update that channel only.");
  case "declined":return advice("","Pause outreach. Record what they said. Don’t switch channels, schedule another pitch or look for a workaround.");
  case "referral":return advice(ar?(eg?"ينفع أسيب مع حضرتك سطر تبعته للشخص المناسب؟":"ممكن أرسل لك سطر تحوّله للشخص المعني؟"):
    "Would it help if I left you one line to forward to the right person?",
    "Don’t add a new contact or imply an introduction. Wait for permission.");
  case "timing":return advice(ar?(eg?"أنهي يوم وساعة يناسبوا حضرتك؟":"أي يوم ووقت يناسبكم؟"):
    "What day and time would work for you?",
    "Confirm their time zone. Use Reschedule only for a time they asked for. Leave a vague ‘later’ paused.");
  case "information":return advice(ar?(eg?"أكيد، ده المثال لوحده زي ما طلبتم.":"أكيد، هذا المثال مثل ما طلبتم."):"Of course. Here’s just the example you asked for.",
    "Share only the requested example on the agreed channel. Check it matches the one you discussed. Skip any extra question or invitation.",true);
  case "process":return advice(ar?(eg?"كده فهمت الخطوة دي، شكرًا على التوضيح.":"وضحت لي الطريقة، شكرًا على التوضيح."):
    "Thanks, that helps me understand how that step works.",
    "A process description alone gives no reason to pitch. Listen for what they would change, if anything.");
  case "exampleAnswer":return advice(ar?(evaluation?
    (eg?"خلّيني أوضّح قصدي. كنت بسأل عن اللي يبان للمقيّم في رد المرشّح.":"يمكن سؤالي ما كان واضح. أقصد وش يبان لكم من رد المرشّح على هالمثال."):
    (eg?"خلّيني أوضّح قصدي. كنت بتكلم عن المعلومة اللي توصل للي هيكمّل المقابلة.":"يمكن سؤالي ما كان واضح. أقصد المعلومة اللي يحتاجها الشخص اللي بيكمّل المقابلة.")):
    evaluation?"I phrased that badly. I meant what the answer tells a reviewer about a candidate.":
    "I phrased that badly. I meant the detail the next interviewer would need to see.",
    "Thank them and give them room to respond. An answer to the exercise tells you nothing about their hiring plans.");
  case "incumbent":return advice(ar?(evaluation?
    (eg?"تمام، كده مش هطوّل عليكم في مثال المقابلة. شكرًا للتوضيح.":"واضح إنكم مغطّين النقطة هذي، ما راح أطوّل عليكم في مثال المقابلة."):
    (eg?"تمام، شكرًا للتوضيح. نكتفي بكده بخصوص النظام.":"شكرًا على التوضيح، ما راح أطوّل عليكم في موضوع النظام.")):
    "Good to hear you have that covered. Thanks for letting me know.",
    "If they are satisfied, leave it there. Don’t challenge their current system or assume a need to switch.");
  case "need":return advice(ar?(evaluation?
    (eg?"ينفع ناخد عشر دقايق على موقف من "+role+" ونطلع بسؤال واحد يبيّن الفرق اللي يهمكم؟":"يناسبكم نأخذ عشر دقايق على موقف من "+role+" ونطلع بسؤال يوضح الفرق اللي يهمكم؟"):
    (eg?"ينفع ناخد عشر دقايق نكتب سوا ملاحظة عن "+role+" توضح للي هيكمّل إيه اللي ناقص؟":"يناسبكم نأخذ عشر دقايق نكتب فيها ملاحظة تخص "+role+" توضح للي بيكمّل وش باقي عليه؟")):
    evaluation?"Could we take ten minutes to write one question for "+role+" that tests the difference you mentioned?":
    "Could we take ten minutes to write one note on "+role+" that covers the handover gap you mentioned?",
    "Use their exact concern and a matching example. Offer this only when it fits. Wait for agreement before discussing times or guests.");
  case "curious":{
   const levant=market==="JO"||market==="LB",gulf=["SA","AE","QA","KW","BH","OM"].includes(market);
   const line=evaluation?
     (eg?"في شغلكم، إيه القرار اللي تحبوا تسمعوا المرشح بيفكر فيه إزاي؟":
      levant?"بشغلكم، شو القرار اللي بتحبّوا تسمعوا كيف أخده المرشّح؟":
      gulf?"في شغلكم، أي قرار يهمّكم تسمعون كيف أخذه المرشح؟":"أي قرار من واقع العمل يهمّكم أن يشرحه المرشح؟"):
     (eg?"لو حد تاني هيكمّل المقابلة، إيه أهم حاجة توصله منكم؟":
      levant?"لو حدا تاني رح يكمّل المقابلة، شو أهم ملاحظة لازم توصله؟":
      gulf?"لو شخص ثاني بيكمّل المقابلة، أي ملاحظة يهمّكم توصله؟":"ما أهم ملاحظة يحتاجها من يتولّى المقابلة التالية؟");
   return advice(ar?line:evaluation?"Which decision from the actual job would you want a candidate to talk through?":
     "If someone else took the next interview, what would you want them to know?",
     "A compliment alone doesn’t confirm buying interest. Let them name a real need. If they don’t have one, leave it there.");
  }
  case "interested":return advice(ar?(eg?
    "تمام، أنهي يوم ووقت يناسبكم عشان نراجع مثال "+role+" سوا؟":
    "أكيد، أي يوم ووقت يناسبكم نراجع فيه مثال عن "+role+"؟"):
    "Of course. What time would suit you to look at the example on "+role+" together?",
    "Skip this question if they gave a time. Check both sales calendars, the buyer’s local time and guests. Propose a checked slot. Invite only after agreement.");
 }
}
