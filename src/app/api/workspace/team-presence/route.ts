import type {NextRequest} from "next/server";
import {SESSION,workspaceActor,workspaceManagerName} from "@/lib/workspace-auth";
import {guestFromRequest} from "@/lib/workspace-guest";
import {SDR_OWNERS} from "@/lib/sdr-owners";
import {areas,recordPresence,teamSnapshot} from "@/lib/team-presence";

export const runtime="nodejs";
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const denied=()=>reply({error:"forbidden"},403);
export function GET(req:NextRequest){
  if(guestFromRequest(req)||workspaceManagerName(req)!=="Abdullah"||req.headers.has("x-workspace-owner")||req.headers.has("x-workspace-mode"))return denied();
  try{return reply(teamSnapshot())}catch{return reply({error:"unavailable"},503)}
}
export async function POST(req:NextRequest){
  if(req.headers.get("sec-fetch-site")!=="same-origin"||!req.headers.get("content-type")?.startsWith("application/json"))return denied();
  if(Number(req.headers.get("content-length"))>180)return reply({error:"size"},413);
  const guest=guestFromRequest(req),manager=workspaceManagerName(req),actor=workspaceActor(req);
  if(!guest&&!manager&&!actor)return denied();
  const data=await req.json().catch(()=>null);
  if(!data||Object.keys(data).some(key=>key!=="area"&&key!=="elapsedMs")||!areas.includes(data.area)
    ||!Number.isInteger(data.elapsedMs)||data.elapsedMs<0||data.elapsedMs>32000)return reply({error:"invalid"},400);
  const sessionId=req.cookies.get(SESSION)?.value||"";
  try{
    if(guest)recordPresence({label:guest.email,role:"Guest",sessionId:guest.sessionId},"Simulation",data.elapsedMs);
    else if(manager)recordPresence({label:manager,role:manager==="Bassam"?"Viewer":"Manager",sessionId},manager==="Bassam"&&data.area!=="Simulation"?"Performance":data.area,data.elapsedMs);
    else if(actor&&actor!=="manager")recordPresence({label:SDR_OWNERS[actor].name,role:"SDR",sessionId},data.area,data.elapsedMs);
    else return denied();
    return reply({ok:true});
  }catch{return reply({error:"unavailable"},503)}
}
