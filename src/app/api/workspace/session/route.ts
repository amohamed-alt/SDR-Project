import { NextRequest, NextResponse } from "next/server";
import { validActor, issueSession, rotateCode, SESSION, workspaceActor } from "@/lib/workspace-auth";
import { commandCodeConfig } from "@/lib/commandcode-outreach";

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fails=new Map<string, number[]>();
const flags=()=>({ai:!!commandCodeConfig().apiKey&&process.env.DEMO_MODE!=="true",demo:process.env.DEMO_MODE==="true"});
export function GET(req:NextRequest) {
  return reply({actor:workspaceActor(req),...flags()});
}
export async function POST(req:NextRequest) {
  const body=await req.json().catch(()=>null);
  if(body?.action==="logout"){
    const out=reply({actor:null});
    out.cookies.delete(SESSION);
    return out;
  }
  const actor=body?.actor;
  if(!validActor(actor)||process.env.DEMO_MODE==="true")return reply({error:"unavailable"},403);
  if(body.action==="rotate" && body.confirm===true && actor!=="manager" && workspaceActor(req)==="manager"){
    try { return reply({code:rotateCode(actor)}); } catch {return reply({error:"storage"},503)}
  }
  if(body.action!=="login"||typeof body.code!=="string"||!body.code||body.code.length>500)return reply({error:"invalid"},400);
  const recent=(fails.get(actor)||[]).filter(time=>time>Date.now()-60_000);
  if(recent.length>=12)return reply({error:"slow"},429);
  const session=issueSession(actor,body.code.trim());
  if(!session){fails.set(actor,[...recent,Date.now()]);return reply({error:"login"},401)}
  fails.delete(actor);
  const out=reply({actor,...flags()});
  out.cookies.set(SESSION,session,{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production"||req.nextUrl.protocol==="https:",path:"/",maxAge:28800});
  return out;
}
