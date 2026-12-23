import { NextRequest, NextResponse } from "next/server";
import { validActor, issueSession, rotateCode, SESSION, workspaceActor, workspaceAccess, type WorkspaceActor } from "@/lib/workspace-auth";
import { openAIConfig } from "@/lib/openai-provider";
import { googleActor, outreachActor, pinsPaused, setPinsPaused, workspaceManagerName } from "@/lib/workspace-auth";
import { pinnedGoogleEmail } from "@/lib/workspace-identities";
import { googleSignInConfigured, evalufySignInConfigured, talenteraSignInConfigured, guestSignInOptions } from "@/lib/workspace-google";
import { guestFromRequest } from "@/lib/workspace-guest";
import { avatarCookie, avatarOptions, sessionPicture } from "@/lib/workspace-avatar";

const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fails=new Map<string, number[]>();
const failureLimit=5;
const cooldown=5*60_000;
function sessionInfo(actor:WorkspaceActor|null,managerName:"Abdullah"|"Bassam"|null="Abdullah") {
  const demo=process.env.DEMO_MODE==="true";
  return {actor,ai:!demo&&!!openAIConfig().apiKey,demo,pinsPaused:!demo&&pinsPaused(),
    ...(actor && !demo ? {teamPulse:true,autoPrep:!!openAIConfig().apiKey &&
      (actor==="daniel"||actor==="marita"||managerName==="Abdullah"&&actor==="manager") &&
      process.env.SDR_AUTO_PREP!=="false"} : {}),
    googleEvalufy:!demo&&pinsPaused()&&evalufySignInConfigured(),
    googleTalentera:!demo&&pinsPaused()&&talenteraSignInConfigured(),
    googleExtra:!demo&&pinsPaused()&&!!pinnedGoogleEmail("zein")&&!!pinnedGoogleEmail("ursula"),
    googleViewer:!demo&&pinsPaused()&&!!pinnedGoogleEmail("bassam")&&googleSignInConfigured(),
    ...(actor==="manager"&&!demo?{managerName,...(managerName==="Abdullah"?{access:workspaceAccess(),googleReady:googleSignInConfigured()}:{})}:{})};
}
function signedIn(req:NextRequest,session:string,body:unknown) {
  const out=reply(body);
  out.cookies.set(avatarCookie, "", {...avatarOptions,maxAge:0});
  out.cookies.set(SESSION,session,{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production"||req.nextUrl.protocol==="https:",path:"/",maxAge:28800});
  return out;
}
export function GET(req:NextRequest) {
  const guest=guestFromRequest(req);
  if(guest)return reply({actor:null,ai:false,demo:false,guestExpiresAt:guest.expiresAt});
  const name=workspaceManagerName(req);
  if(name==="Bassam")return reply({actor:"manager",managerName:name,performanceOnly:true,ai:false,demo:false,pinsPaused:true,teamPulse:true});
  const actor=outreachActor(req);
  const picture = actor ? sessionPicture(req.cookies.get(SESSION)?.value, req.cookies.get(avatarCookie)?.value) : undefined;
  const guestDomains = !actor ? guestSignInOptions() : [];
  return reply({...sessionInfo(actor,name), ...(picture ? {picture} : {}), ...(guestDomains.length ? {guestDomains} : {})});
}
export async function POST(req:NextRequest) {
  const body=await req.json().catch(()=>null);
  if(body?.action==="logout"){
    const out=reply(sessionInfo(null));
    out.cookies.delete(SESSION);
    out.cookies.set(avatarCookie, "", {...avatarOptions,maxAge:0});
    return out;
  }
  const actor=body?.actor;
  if(!validActor(actor)||process.env.DEMO_MODE==="true")return reply({error:"unavailable"},403);
  if(body.action==="pause-pins"){
    if(actor!=="manager"||workspaceActor(req)!=="manager")return reply({error:"forbidden"},403);
    if(body.confirm!==true||typeof body.paused!=="boolean")return reply({error:"confirm"},400);
    const access=workspaceAccess();
    if(body.paused&&(!googleSignInConfigured()||!access.daniel||!access.marita))return reply({error:"configuration"},409);
    try{
      setPinsPaused(body.paused);
      for(const who of ["manager","marita","daniel"])fails.delete(who);
      return reply(sessionInfo("manager"));
    }catch{return reply({error:"storage"},503)}
  }
  if(body.action==="rotate"){
    if(workspaceActor(req)!=="manager")return reply({error:"forbidden"},403);
    if(googleActor(actor)&&pinsPaused())return reply({error:"paused"},409);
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
  // Count per account, regardless of the client IP. Requests during a
  // cooldown neither check credentials nor extend the wait.
  const now=Date.now();
  const attempts=fails.get(actor)||[];
  if(attempts.length>=failureLimit){
    const remaining=attempts[attempts.length-1]+cooldown-now;
    if(remaining>0){
      const out=reply({error:"slow"},429);
      out.headers.set("Retry-After",String(Math.ceil(remaining/1000)));
      return out;
    }
  }
  const session=issueSession(actor,body.code.trim());
  if(!session){
    fails.set(actor,[...attempts.filter(time=>time>now-cooldown),now]);
    return reply({error:"login"},401);
  }
  fails.delete(actor);
  return signedIn(req,session,sessionInfo(actor));
}
