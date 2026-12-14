import type { NextRequest } from "next/server";
import { z } from "zod";
import { taskApi, taskJson } from "@/lib/workspace-task-api";
import { hasRepHeaders, repApi } from "@/lib/workspace-delegation";
import { requestInput, workspaceRequests } from "@/lib/workspace-requests";

export const runtime = "nodejs";

export function GET(req:NextRequest) {
  if(hasRepHeaders(req))return repApi(req,"requests",async ({owner})=>taskJson(await workspaceRequests.list(owner)));
  return taskApi(req,"either",async actor=>taskJson(await workspaceRequests.list(actor)));
}

export function POST(req:NextRequest) {
  return repApi(req,"request",async ({owner})=>{
    const input=await req.json();
    if(input?.action==="cancel"){
      const {id}=z.object({action:z.literal("cancel"),id:z.uuid()}).strict().parse(input);
      return taskJson(await workspaceRequests.cancel(owner,id));
    }
    const body=requestInput.parse(input);
    return taskJson(await workspaceRequests.request(owner,body),201);
  });
}
