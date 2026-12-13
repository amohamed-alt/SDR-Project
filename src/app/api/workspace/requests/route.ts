import type { NextRequest } from "next/server";
import { z } from "zod";
import { taskApi, taskJson } from "@/lib/workspace-task-api";
import { requestInput, workspaceRequests } from "@/lib/workspace-requests";

export const runtime = "nodejs";

export function GET(req:NextRequest) {
  return taskApi(req,"either",async actor=>taskJson(await workspaceRequests.list(actor)));
}

export function POST(req:NextRequest) {
  return taskApi(req,"sdr",async actor=>{
    if(actor==="manager")return taskJson({error:"Only SDRs may request additional tasks."},403);
    const input=await req.json();
    if(input?.action==="cancel"){
      const {id}=z.object({action:z.literal("cancel"),id:z.uuid()}).strict().parse(input);
      return taskJson(await workspaceRequests.cancel(actor,id));
    }
    const body=requestInput.parse(input);
    return taskJson(await workspaceRequests.request(actor,body),201);
  });
}
