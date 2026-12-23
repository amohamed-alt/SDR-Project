import {safeLinkedInProfileUrl} from "./linkedin-profile.ts";
import type {NumberOwner} from "./workspace-numbers.ts";

export const phonePrice=20;
export const maxDailyCredits=100;
export type PhoneLimits=Record<NumberOwner,number>;
export const defaultLimits:PhoneLimits={marita:maxDailyCredits,daniel:maxDailyCredits};
export type PhoneBudget={enabled:boolean;limit:number;used:number;reserved:number;remaining:number};
export type PhoneSettings={connected:boolean;paused:boolean;balance?:number;usage:Record<NumberOwner,PhoneBudget>};
export type ProfileDetails={firstName:string;lastName:string;title:string};
export type ProfileOptions={
  apollo:{enabled:boolean;remaining:number;state?:"found"|"empty"|"review"|"busy";
    match?:{person:ProfileDetails;company:string;domain:string}};
  signalHire:{enabled:boolean;remaining:number;empty:boolean};
  lemlistEmpty:boolean;
};
export type PhoneAnswer={
  status:"ready"|"pending"|"empty"|"found"|"existing"|"created"|"updated"|"review";
  budget:PhoneBudget; profile:string; phone?:string; person?:ProfileDetails;
  options?:ProfileOptions;source?:"lemlist"|"SignalHire";
  contactUrl?:string; contactId?:string; cached?:boolean; canFill?:boolean; warning?:string; lookupId?:string;
};

// A public person profile is the only accepted lookup identifier. Country
// aliases, capitalization, language suffixes and trackers share one cache key.
export function personProfile(value:unknown){
  if(typeof value!=="string"||value.length>640||/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(value))return "";
  const clean=safeLinkedInProfileUrl(value);
  if(!clean.startsWith("https://www.linkedin.com/in/"))return "";
  try{
    const slug=decodeURIComponent(clean.slice(clean.lastIndexOf("/")+1)).normalize("NFC").toLowerCase();
    if(!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}._-]{1,129}$/u.test(slug))return "";
    return "https://www.linkedin.com/in/"+encodeURIComponent(slug);
  }catch{return "";}
}
