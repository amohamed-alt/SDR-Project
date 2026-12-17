import type {NextRequest} from "next/server";
import * as crm from "@/lib/hubspot";
import {outreachUsage} from "@/lib/commandcode-outreach";
import {listMaqsamCalls,maqsamHistoryStatus} from "@/lib/maqsam-calls";
import {briefDay,managerBrief,scheduledBrief} from "@/lib/manager-daily-brief";
import {morningReader} from "@/lib/morning-reader";
import {createPhoneLedger} from "@/lib/phone-ledger";
import {SESSION,workspaceManagerName} from "@/lib/workspace-auth";
import {hasRepHeaders} from "@/lib/workspace-delegation";
import {guestCookie} from "@/lib/workspace-guest";
import {hookReport} from "@/lib/workspace-hooks";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=75;

const reply=(data:unknown,status=200)=>Response.json(data,{
  status,headers:{"Cache-Control":"private, no-store",Vary:"Cookie, Authorization"},
});
let snapshot:{at:number;value:ReturnType<typeof managerBrief>}|undefined;

function read(now:number){
  // Coalesce the two CRM searches, local call history and tracked meeting checks.
  if(snapshot&&briefDay(snapshot.at)===briefDay(now)&&now>=snapshot.at&&now-snapshot.at<180_000)return snapshot.value;
  let monthly=null;
  try{
    const state=outreachUsage().monthly;
    if(state.status!=="storage")monthly=state;
  }catch{/* Unavailable spend is never zero spend. */}
  const value=managerBrief({
    crm,calls:listMaqsamCalls,status:maqsamHistoryStatus,
    phones:()=>createPhoneLedger().briefMatches(),hooks:()=>hookReport(undefined,crm),
  },monthly,now);
  snapshot={at:now,value};
  value.catch(()=>{if(snapshot?.value===value)snapshot=undefined});
  return value;
}

export async function GET(req:NextRequest){
  const auth=req.headers.get("authorization");
  const countsOnly=!!auth?.toLowerCase().startsWith("bearer ");
  if(req.cookies.has(guestCookie)||hasRepHeaders(req)||
      (countsOnly ? req.cookies.has(SESSION)||!await morningReader(auth) : workspaceManagerName(req)!=="Abdullah")){
    return reply({error:"Manager access required."},403);
  }
  if(req.nextUrl.search)return reply({error:"Unexpected options."},400);
  if(process.env.DEMO_MODE==="true")return reply({error:"Live brief unavailable."},503);
  try{
    const brief=await read(Date.now());
    // Check on every request, including a warmed cache initially loaded by Abdullah.
    return reply(countsOnly?scheduledBrief(brief):brief);
  }catch{return reply({error:"Daily brief unavailable."},503)}
}
