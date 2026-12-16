import type {OutreachLanguage} from "./outreach-copy.ts";

// Only for text written in this library. Never rephrase customer notes,
// verified quotations, personal names, company labels or a rep's edits.
export function exampleWording(text:string,lang:OutreachLanguage,market:string){
 if(lang!=="ar"||market==="SA"||market==="OTHER"||!market)return text;
 const gulf=["QA","KW","BH"].includes(market);
 const what=market==="EG"?"إيه":market==="AE"||market==="JO"||market==="LB"?"شو":gulf?"شنو":"إيش";
 // Match the whole word. The end of an Egyptian verb can also read وش.
 return text.replace(/(^|[ «،."(])وش(?= )/gu,"$1"+what);
}
