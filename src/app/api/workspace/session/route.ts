import { NextRequest, NextResponse } from "next/server";
import { validActor, issueSession, rotateCode, SESSION, workspaceActor, workspaceAccess, type WorkspaceActor } from "@/lib/workspace-auth";
import { openAIConfig } from "@/lib/openai-provider";

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fails=new Map<string, number[]>();
function sessionInfo(actor:WorkspaceActor|null) {
  const demo=process.env.DEMO_MODE==="true";
  return {actor,ai:!demo&&!!openAIConfig().apiKey,demo,...(actor==="manager"&&!demo?{access:workspaceAccess()}:{})};
}
function signedIn(req:NextRequest,session:string,body:unknown) {
  const out=reply(body);
  out.cookies.set(SESSION,session,{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production"||req.nextUrl.protocol==="https:",path:"/",maxAge:28800});
  return out;
}
export function GET(req:NextRequest) {
  return reply(sessionInfo(workspaceActor(req)));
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
  if(body.action==="rotate"){
    if(workspaceActor(req)!=="manager")return reply({error:"forbidden"},403);
    if(body.confirm!==true)return reply({error:"confirm"},400);
    try {
      const code=rotateCode(actor);
      fails.delete(actor);
      const data={code,access:workspaceAccess()};
      if(actor!=="manager")return reply(data);
      const session=issueSession(actor,code);
      return session?signedIn(req,session,data):reply({error:"storage"},503);
    } catch {return reply({error:"storage"},503)}
  }
  if(body.action!=="login"||typeof body.code!=="string"||!body.code||body.code.length>500)return reply({error:"invalid"},400);
  const recent=(fails.get(actor)||[]).filter(time=>time>Date.now()-60_000);
  if(recent.length>=12)return reply({error:"slow"},429);
  const session=issueSession(actor,body.code.trim());
  if(!session){fails.set(actor,[...recent,Date.now()]);return reply({error:"login"},401)}
  fails.delete(actor);
  return signedIn(req,session,sessionInfo(actor));
}
