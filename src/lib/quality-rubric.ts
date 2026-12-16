export const checks=["reason","listening","next","record"] as const;
export const grades=["unclear","na","met","coach"] as const;
export const flags=["none","preference","commitment","privacy"] as const;
export type Check=typeof checks[number];
export type Grade=typeof grades[number];
export type Concern=typeof flags[number];
export type Observed={kind:"observed";source:"recording"|"transcript";position:number;
 marks:Record<Check,Grade>;flag:Concern;heard?:true;checkedRecord:boolean};
export type Coaching=Observed|{kind:"sync"|"insufficient"};
export type ReviewEntry={revision:number;at:number;review:Coaching;changed?:false;unavailable?:false};
export type ReviewState=ReviewEntry|{revision:number;changed:true;unavailable?:false;review?:never}|
 {unavailable:true;revision?:never;review?:never;changed?:never};
export type CallScope={id:string;basis:string;answered:boolean;duration:number;lines:number};

export const gradeLabels={unclear:"Can't verify",na:"No opportunity",met:"Met",coach:"Coach"};
export const concernLabels={none:"No critical flag",preference:"Contact preference",commitment:"Unconfirmed commitment",privacy:"Private information"};
export const criteria:Record<Check,[string,string]>={
 reason:["Relevant reason","Was there a specific reason to speak to this buyer, without guessing about their business?"],
 listening:["Listening","Did the rep use the buyer’s own words to guide the conversation? Mark no opportunity if the buyer had to leave immediately."],
 next:["Next step","Did the rep respect the request, including stopping, or agree a useful next step without pushing?"],
 record:["Record accuracy","Compare the CRM with the buyer’s words. An internal reminder is not a confirmed time."],
};

export function points(review?:Coaching){
 if(review?.kind!=="observed")return null;
 const count=(value:Grade)=>checks.filter(k=>review.marks[k]===value).length;
 const met=count("met"),total=met+count("coach");
 return total?{met,count:total,na:count("na"),unclear:count("unclear")}:null;
}
export function basisLabel(review:Observed){
 const pos=review.position;
 return review.source==="transcript"?"Transcript · line "+pos:
   "Recording · "+Math.floor(pos/60)+":"+String(pos%60).padStart(2,"0");
}
export function allowedConcern(flag:Concern,marks:Observed["marks"]){
 if(flag==="none")return true;
 if(flag==="preference")return marks.next==="coach"||marks.listening==="coach";
 if(flag==="commitment")return marks.next==="coach"||marks.record==="coach"||marks.reason==="coach";
 return checks.some(k=>marks[k]==="coach");
}
export function practiceLine(key:Check,lang:"ar"|"en",rep:"daniel"|"marita"="marita"){
 const daniel=rep==="daniel";
 const examples:Record<Check,[string,string]>={
   reason:daniel?["Two candidates speak fluent English. One has to tell a customer the bank hasn’t replied yet. What would you listen for in that answer?",
     "اتنين متقدمين الإنجليزي بتاعهم كويس. لو واحد فيهم هيرد على عميل مستني فلوسه والبنك لسه ما ردش، حضرتك هتركز على إيه في رده؟"]:
    ["Say an interviewer writes ‘strong candidate’. What would help the next manager decide which question to skip?",
     "لو اللي عمل المقابلة كتب «مرشح قوي»، إيه اللي يساعد المدير اللي بعده يعرف أنهي سؤال خلاص اتسأل؟"],
   listening:daniel?["You said the role is mostly live chat. Could we try that example as a two-line chat instead?",
     "حضرتك قلت إن أغلب الشغل شات. نجرب نفس الموقف في رد من سطرين؟"]:
    ["You mentioned that the next interviewer only sees a score. What would they need to see beside it?",
     "حضرتك قلت إن اللي بيعمل المقابلة التانية بيشوف الدرجة بس. إيه اللي يحتاج يشوفه جنبها؟"],
   next:["Tomorrow morning works. Would you prefer a specific time or should I call during the morning?",
     "تمام، بكرة الصبح. تحب نحدد ساعة معينة ولا أكلمك في أي وقت الصبح؟"],
   record:["Internal note · They asked for tomorrow morning. Ten is my reminder. No exact time agreed.",
     "ملاحظة داخلية · طلبوا مكالمة بكرة الصبح. الساعة عشرة تذكير ليا. ما اتفقناش على ساعة محددة."],
 };
 return examples[key][lang==="ar"?1:0];
}
export function reviewSummary(rows:readonly {id:string;review?:ReviewState}[]){
 const result={observed:0,critical:0,unscored:0,unreviewed:0,changed:0,unavailable:0};
 for(const row of rows){
   const r=row.review;
   if(r?.unavailable)result.unavailable++;
   else if(r?.changed)result.changed++;
   else if(!r?.review)result.unreviewed++;
   else if(r.review.kind!=="observed")result.unscored++;
   else{
     result.observed++;
     if(r.review.flag!=="none")result.critical++;
   }
 }
 return result;
}
