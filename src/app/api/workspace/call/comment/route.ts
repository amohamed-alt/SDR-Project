import type { NextRequest } from "next/server";
import * as crm from "@/lib/hubspot";
import { saveCallComment } from "@/lib/workspace-call-comment";
import { repApi } from "@/lib/workspace-delegation";
import { taskJson } from "@/lib/workspace-task-api";
import { getWorkspaceTask } from "@/lib/workspace-tasks";

export const runtime="nodejs";
export const maxDuration=60;

export function POST(req:NextRequest){
  return repApi(req,"activity",async({owner})=>
    taskJson(await saveCallComment(owner,await req.json(),{crm,lookup:getWorkspaceTask})));
}
