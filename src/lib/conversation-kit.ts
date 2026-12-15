import { marketCode, type OutreachLanguage } from "./outreach-copy.ts";
import type { OutreachRecipient } from "./outreach-personal.ts";
import { caseFor, type ExampleId } from "./conversation-examples.ts";
export { caseFor, caseOptions, chooseCase, type ExampleId } from "./conversation-examples.ts";

export function sampleText(owner:string,id:ExampleId,lang:OutreachLanguage){
 const c=caseFor(id,lang),ar=lang==="ar";
 if(owner==="daniel")return (ar?
   ["تمرين قصير في "+c.role,c.problem,"رد أول «"+c.first+"»","رد ثانٍ «"+c.second+"»","نقطة المقارنة — "+c.check+"."]:
   ["A short exercise in "+c.role,c.problem,"A — “"+c.first+"”","B — “"+c.second+"”","Compare "+c.check+"."]).join("\n");
 return (ar?
   ["مثال لملاحظة مقابلة في "+c.role,"الموقف — "+c.problem,"ملاحظة المدير — «"+c.note+"»","قبل المقابلة التالية — "+c.check+"."]:
   ["Example interview handover for "+c.role,"Situation — "+c.problem,"Manager’s note — “"+c.note+"”","Check "+c.check+"."]).join("\n");
}

// Entirely synthetic. A buyer's words, contact data and private notes never go into the agenda.
export function meetingAgenda(owner:string,id:ExampleId,lang:OutreachLanguage){
 const {role,problem}=caseFor(id,lang),evaluation=owner==="daniel";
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
 ["referral","Wrong person"],["curious","Interesting idea"],["interested","Let’s meet"],["declined","Not interested"],["stop","Do not contact"],
] as const;
export type BuyerReply=typeof responses[number][0];

export function liveResponse(task:OutreachRecipient,lang:OutreachLanguage,id:ExampleId,reply:BuyerReply){
 const market=marketCode(task.country),ar=lang==="ar",eg=market==="EG",evaluation=task.owner==="daniel";
 const role=caseFor(id,lang).role;
 const advice=(line:string,next:string,canShare=false)=>({line,next,canShare});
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
  case "information":return advice(ar?(eg?"أبعت المثال على الإيميل ولا هنا؟":"تفضّلون المثال على البريد أو هنا؟"):
    "Where would you like the example?",
    "If they already chose a channel, skip the question. Share just the requested example. Check permission and the exact text first.",true);
  case "incumbent":return advice(evaluation?
   (ar?(eg?"في المقابلة، إيه اللي بتحبوا تكتشفوه في أول رد للمرشح؟":"في المقابلة، وش أهم شيء تلاحظونه في أول رد للمرشح؟"):
    "What do you listen for in the candidate’s first answer during the interview?"):
   (ar?(eg?"لما رأي المدير بيتسجل في النظام، بيبقى واضح مين عليه الخطوة الجاية؟":"لما تنسجل ملاحظة المدير في النظام، يبان مين عليه الخطوة الجاية؟"):
    "When a manager adds feedback to the system, can the next interviewer see what still needs checking?"),
    "Only ask if they want to discuss it. If their current process covers it, thank them and stop.");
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
  case "interested":return advice(ar?(evaluation?
     (eg?"ينفع ناخد عشر دقايق نقارن ردّين على موقف من "+role+" ونشوف إيه اللي يستاهل نسأل عنه في المقابلة؟":"يناسبكم نأخذ عشر دقايق نقارن ردّين على موقف من "+role+" ونحدد نقطة للمقابلة؟"):
     (eg?"ينفع ناخد عشر دقايق نجرب ملاحظة مقابلة تخص "+role+" ونحدد مين عليه الخطوة الجاية؟":"يناسبكم نشوف في عشر دقايق مثال لملاحظة مقابلة تخص "+role+" ومين يتابعها؟")):
    evaluation?"Could we take ten minutes to compare two answers on "+role+" and pick one point to test at interview?":
    "Could we take ten minutes to try a handover for "+role+" and agree who owns the next step?",
    "Confirm the goal and guests. Check both sales calendars, the buyer’s local time and the final invite. Interest alone is not a booking.");
 }
}
