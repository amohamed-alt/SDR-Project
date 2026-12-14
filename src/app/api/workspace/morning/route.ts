import type {NextRequest} from "next/server";
import {workspaceActor} from "@/lib/workspace-auth";
import {firstMorning,morningEnabled,morningActive,readMorningStatus} from "@/lib/morning-schedule";
import {morningReader} from "@/lib/morning-reader";
import {phoneCoverage} from "@/lib/workspace-numbers";
import {riyadhDay} from "@/lib/workspace-task-store";
import {workspaceTasks} from "@/lib/workspace-tasks";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(value:unknown,status=200)=>Response.json(value,{
  status,headers:{"Cache-Control":"private, no-store",Vary:"Cookie, Authorization"},
});

export async function GET(req:NextRequest) {
  const actor=workspaceActor(req);
  if(actor!=="manager" && !await morningReader(req.headers.get("authorization"))){
    return reply({error:"Manager access required."},actor?403:401);
  }
  const day=riyadhDay(),enabled=morningEnabled();
  const status={day,firstDay:firstMorning,enabled,active:morningActive(),report:await readMorningStatus(day)};
  // An on-demand read is separate from the persisted pre-shift result.
  // Return aggregate counts only. A failed read is never reported as zero.
  if(enabled && req.nextUrl.searchParams.get("inspect")==="1"){
    try{
      const {byOwner}=await phoneCoverage((owner,after)=>workspaceTasks.list(owner,"today",after));
      return reply({...status,observed:byOwner});
    }catch{return reply({...status,observed:null},503);}
  }
  return reply(status);
}
