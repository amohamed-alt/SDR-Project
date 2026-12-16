import {marketCode} from "./outreach-copy.ts";
import {localDateTimeToUtc} from "./meeting-time.ts";

// Country is a hint, never proof that someone is at work or at this location.
const places:Record<string,string>={
 AE:"Asia/Dubai",SA:"Asia/Riyadh",QA:"Asia/Qatar",KW:"Asia/Kuwait",EG:"Africa/Cairo",
 OM:"Asia/Muscat",BH:"Asia/Bahrain",JO:"Asia/Amman",LB:"Asia/Beirut"
};
export const marketZone=(country:string)=>places[marketCode(country)];
export function marketTime(country:string,utc:number){
 const zone=marketZone(country);
 if(!zone||!Number.isFinite(utc))return null;
 try{
   const label=new Intl.DateTimeFormat("en-GB",{timeZone:zone,weekday:"short",day:"numeric",month:"short",
    hourCycle:"h23",hour:"2-digit",minute:"2-digit"}).format(new Date(utc));
   return zone.split("/")[1]+" · "+label;
 }catch{return null}
}
export function slotTime(country:string,date:string,time:string,zone:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
 try{
  const parsed=Date.parse(date+"T00:00:00Z");
  if(new Date(parsed).toISOString().slice(0,10)!==date)return null;
  return marketTime(country,Date.parse(localDateTimeToUtc(date,time,zone)));
 }catch{return null}
}
