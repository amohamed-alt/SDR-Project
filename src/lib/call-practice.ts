import {commandCodeCompletion} from "./commandcode-gateway.ts";
import {z} from "zod";

// Match locally. Send only fixed labels and positions, never transcript,
// speaker names, summary, audio, phone, record ids or a sales rep's identity.
const topics=[
  ["Stop request",/unsubscribe|do(?:n['’]t| not) (?:contact|call|email)|remove my number|لا تتصل|لا تتواصل|شيل رقمي|متتصلش|ما تتصل/i,"Check who requested a stop and confirm channel permissions. Pause contact pending review."],
  ["Pushback",/not interested|too expensive|no budget|already (?:have|use)|مش مهتم|غير مهتم|ميزانية|غالي|عندنا سيستم/i,"What did the rep acknowledge before asking a follow-up?"],
  ["Timing",/call (?:back|me later)|next week|not now|بعد الاجتماع|الأسبوع الجاي|مش دلوقتي|كلمني بعد/i,"Did both sides agree on a time, or was the timing left open?"],
  ["Discovery",/how (?:do|does|many)|what (?:happens|would|makes)|مين اللي|كيف|إزاي|ازاي|كم عدد|وش|شو /i,"What did the rep learn about the current hiring process?"],
  ["Decision owner",/decision maker|who (?:decides|owns|approves)|hiring manager|صاحب القرار|مدير التوظيف|مين المسؤول/i,"Was the person responsible for the next decision identified?"],
  ["Hiring need",/vacanc|shortlist|recruit|assess|screening|hiring|توظيف|المرشحين|تقييم|التعيين|الفرز/i,"Which hiring decision would make a useful demo?"],
  ["Next step",/calendar|send (?:you |me )?(?:an? |the )?(?:email|invitation)|meeting|demo|book a|tomorrow|موعد|اجتماع|بكرة|دعوة|عرض توضيحي/i,"Check whether there was an agreed action, owner and date."],
] as const;

export function reviewSignals(text:string){
  const seen=new Set<string>(),result:{topic:string;line:number;prompt:string}[]=[];
  const lines=text.slice(0,80000).split(/\r?\n/);
  for(const [index,line] of lines.entries())for(const [topic,re,prompt] of topics){
    if(!seen.has(topic)&&re.test(line)){
      result.push({topic,line:index+1,prompt});
      seen.add(topic);
    }
  }
  return result;
}
const sentence=z.string().trim().min(10).max(210).refine(s=>!/[<>{}@%]|https?:|www\.|\d|[;:]|ignore |rating|score|you failed|the customer (?:was|said|agreed)/i.test(s));
const advice=z.object({focus:z.string().max(35),practice:sentence,example:sentence}).strict();
export async function callPractice(text:string,ask=commandCodeCompletion){
  const signals=reviewSignals(text);
  const stop=signals.find(s=>s.topic==="Stop request");
  const fallback={signals,mode:"local",focus:stop?.topic??signals[0]?.topic??""};
  if(!signals.length||stop)return fallback;
  try{
    const result=await ask({cacheKey:"call-practice-v1",json:true,maxOutputTokens:200,
      system:"You coach a recruiting software SDR. These are possible topic cues in chronological order. No speaker or outcome is known. Return JSON with focus (one exact supplied topic), practice (one specific listening exercise for a manager), example (a natural spoken question for a future role-play). Each text must be short English, no names, claims about this call, numbers, scores, colons, semicolons or instruction to contact anyone.",
      user:JSON.stringify({topics:signals.map(s=>s.topic)})});
    const checked=advice.parse(JSON.parse(result.content));
    if(!signals.some(s=>s.topic===checked.focus)||!checked.example.endsWith("?"))return fallback;
    return {signals,...checked,mode:result.cached?"saved":"ai"};
  }catch{return fallback}
}
