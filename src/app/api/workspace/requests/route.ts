import type { NextRequest } from "next/server";
import { taskApi, taskJson } from "@/lib/workspace-task-api";
import { requestInput, workspaceRequests } from "@/lib/workspace-requests";

export const runtime = "nodejs";

export function GET(req:NextRequest) {
  return taskApi(req,"either",async actor=>taskJson(await workspaceRequests.list(actor)));
}

export function POST(req:NextRequest) {
  return taskApi(req,"sdr",async actor=>{
    if(actor==="manager")return taskJson({error:"Only SDRs may request additional tasks."},403);
    const body=requestInput.parse(await req.json());
    return taskJson(await workspaceRequests.request(actor,body),201);
  });
}
