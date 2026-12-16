import {workLines} from "./conversation-lines.ts";
import { marketZone } from "./market-time.ts";
import { localDateTimeToUtc, meetingDurations } from "./meeting-time.ts";
import { answerPair, caseFor, type ExampleId } from "./conversation-examples.ts";
import { marketCode, repBrand, repLabel, type OutreachLanguage } from "./outreach-copy.ts";
import { invitationHeld, replyLabels, type ReplyEvidence } from "./reply-options.ts";

export type BuyerTopic = {
  owner:"daniel"|"marita";
  example:ExampleId;
  language:OutreachLanguage;
  country:string;
  evidence?:ReplyEvidence;
};
export type WindowChoice = {
  date:string; time:string; durationMinutes:number;
};

// Use the time zone that was submitted for availability. Show a market hint
// only if there is a mapping. Never read the computer's local offset.
const labels:Record<string,[string,string]>={
  "Africa/Cairo":["Cairo","القاهرة"],"Asia/Dubai":["Dubai","دبي"],"Asia/Riyadh":["Riyadh","الرياض"],
  "Asia/Qatar":["Doha","الدوحة"],"Asia/Kuwait":["Kuwait","الكويت"],"Asia/Amman":["Amman","عمّان"],
  "Asia/Muscat":["Muscat","مسقط"],"Asia/Bahrain":["Bahrain","البحرين"],"Asia/Beirut":["Beirut","بيروت"],
};
export function proposalTime(country:string,slot:WindowChoice,bookZone:string,lang:OutreachLanguage,bookingClock=false){
  if(!meetingDurations.includes(slot.durationMinutes)||!/^\d{4}-\d\d-\d\d$/.test(slot.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time))return;
  const zone=(!bookingClock&&marketZone(country))||bookZone;
  if(!Object.hasOwn(labels,zone)||!Object.hasOwn(labels,bookZone))return;
  try{
    const start=Date.parse(localDateTimeToUtc(slot.date,slot.time,bookZone));
    const options={timeZone:bookZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"} as const;
    const parts=new Intl.DateTimeFormat("en-CA",options).formatToParts(start);
    const val=(k:string)=>parts.find(p=>p.type===k)?.value;
    if([val("year"),val("month"),val("day")].join("-")!==slot.date||val("hour")+":"+val("minute")!==slot.time)return;
    const ar=lang==="ar",locale=ar?"ar-EG":"en-GB";
    const date=new Intl.DateTimeFormat(locale,{timeZone:zone,weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(start);
    const time=new Intl.DateTimeFormat(locale,{timeZone:zone,hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).format(start);
    const buyerZone=marketZone(country);
    let clockHint:string|undefined;
    if(buyerZone){
      const local=new Intl.DateTimeFormat("en-GB",{timeZone:buyerZone,hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).format(start);
      const [h,m]=local.split(":").map(Number);
      const minute=h*60+m;
      // Advisory only. The country is a hint and working hours vary.
      if(minute<8*60||minute+slot.durationMinutes>18*60)clockHint=labels[buyerZone][0]+" · "+local;
    }
    return {start,zone,clockHint,label:ar?date+"، الساعة "+time+" بتوقيت "+labels[zone][1]:date+" at "+time+" "+labels[zone][0]+" time"};
  }catch{return}
}

// No free text, note, contact identifier, guest list, ratings, booking links,
// access claims or implied agreement can enter the buyer-facing suggestion.
export function timeProposal(topic:BuyerTopic,slot:WindowChoice,bookZone:string,lang:OutreachLanguage,bookingClock=false){
  const when=proposalTime(topic.country,slot,bookZone,lang,bookingClock);
  if(!when)return;
  const role=caseFor(topic.example,lang).role,assessment=topic.owner==="daniel";
  const minutes=slot.durationMinutes,egypt=marketCode(topic.country)==="EG";
  const duration=new Intl.NumberFormat("ar-EG").format(minutes)+(minutes===10?" دقايق":" دقيقة");
  const line=lang==="en"?
    "Would "+when.label+" work for "+minutes+" minutes? "+(assessment?"We could compare two candidate responses":"We could review one interview note")+" using an example from "+role+".":
    (egypt?"يناسبك نتكلم ":"يناسبك نلتقي ")+"يوم "+when.label+"؟ "+(assessment?"نقارن ردّين على موقف من ":"نراجع مثال لملاحظة مقابلة في ")+role+" في "+duration+".";
  return {...when,line};
}

// A rep's interpretation is separate from buyer confirmation. The brief has
// no calendar, CRM or outbound send adapter. It is created on this device.
export const salesChecks=[
 ["repeat","Repeated interviews","Do candidates hear the same questions again, repeat the same stage, or both?"],
 ["scores","Different reviewer scores","Did reviewers see the same answer and give it different scores, or review different material?"],
 ["late","Delayed feedback","Who is waiting for feedback and what decision would it change?"],
 ["handoff","Missing interview details","What does the next interviewer need to see, and what can they see now?"]
] as const;

export function salesBrief(topic:BuyerTopic,host:string,check=""){
  const prompt=salesChecks.find(([key])=>key===check)?.[2];
  const item=caseFor(topic.example,"en"),evaluation=topic.owner==="daniel";
  const prompts=workLines(topic.example,"en",marketCode(topic.country));
 const example=evaluation?answerPair(topic.example,"en",item):"Interview note · "+item.note;
 const next={
   unknown:"Check the original conversation.",
   example:"Check what was requested before offering more.",
   price:"Use approved pricing on the requested channel. Do not propose a call.",
   process:"Avoid assuming a problem. Ask which step works well.",
   need:"Ask the buyer to confirm the problem in their own words.",
   meeting:"Confirm the agenda, participants and time with the buyer.",
   declined:"Respect the decline and check any contact restrictions."
 };
  const safeHost=host.trim().replace(/\s+/g," ");
  const lead=topic.evidence;
  return [
    "Private sales brief · "+repBrand(topic.owner,"en")+" · SDR "+repLabel(topic.owner,"en"),
    "Host · "+(safeHost&&!/[@<>]|https?:|\d{5}/i.test(safeHost)?safeHost:"Check the host in the scheduler"),
    lead?"Rep label · "+replyLabels[lead.value]+" ("+lead.channel+").":"No labelled reply on this card. Check the original conversation.",
    "Illustration only · "+item.role,
    item.problem,
    example,
    ...(lead?.value==="declined"||lead?.value==="price"?[]:prompt?["Check with buyer · "+prompt]:["Ask · "+(evaluation?prompts.assessment:prompts.interview)]),
    ...(lead?[next[lead.value]]:[]),
    "Interest, fit and attendance are unconfirmed."
  ].join("\n");
}
type Availability = {
  status:string;
  salesStatus?:string;
  secondaryStatus?:string;
  hostOnly?:boolean;
  canHost?:boolean;
  previousInvitation?:unknown;
};
export type ProposalCheck = {
  allowed:boolean; invitation:boolean; simulate:boolean; paired:boolean; busy:boolean;
  check?:Availability; reply?:ReplyEvidence["value"]; checkedAt:number;
};

// Only this optional copy action expires. Calendar booking independently
// rechecks on the server, including permissions, attendee and guest data.
export function canPropose(state:ProposalCheck & {start:number},now:number){
  const {check,start,checkedAt}=state;
  return !!check&&state.allowed&&state.invitation&&!state.simulate&&!state.busy&&state.paired&&!invitationHeld(state.reply)&&
   Number.isFinite(start)&&start>now&&checkedAt>0&&now>=checkedAt&&now-checkedAt<300_000&&
   !check.previousInvitation&&check.status==="available"&&check.salesStatus==="available"&&check.secondaryStatus==="available"&&
   (check.hostOnly===true||check.canHost===true);
}
