import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { SESSION } from "@/lib/workspace-auth";
import { createTaskPlanner } from "@/lib/workspace-plan";
import * as hubspot from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;
const scope=z.enum(["overdue","all"]);
const list=z.object({owner:ownerKey,scope,after:cursor}).strict();
const selection=z.object({id:crmId,updated:z.iso.datetime(),due:z.union([z.iso.datetime(),z.literal("")]),country:z.string().max(100).optional()}).strict();
const plan=z.discriminatedUnion("action",[
  z.object({action:z.literal("preview"),owner:ownerKey,scope,items:z.array(selection).min(1).max(500),
    dates:z.array(z.iso.date()).min(1).max(31)}).strict(),
  z.object({action:z.literal("apply"),owner:ownerKey,confirm:z.literal(true),
    token:z.string().min(1).max(280000),offset:z.number().int().min(0).max(499)}).strict()
]);
const planner=()=>createTaskPlanner(hubspot,(process.env.SDR_ADMIN_PASSWORD||process.env.DASHBOARD_PASSWORD||"").trim());

export function GET(req:NextRequest) {
  return taskApi(req,"manager",async()=>{
    const query=list.parse(Object.fromEntries(req.nextUrl.searchParams));
    return taskJson(await planner().list(query.owner,query.scope,query.after));
  });
}

export function POST(req:NextRequest) {
  return taskApi(req,"manager",async()=>{
    const body=plan.parse(await req.json());
    const session=req.cookies.get(SESSION)?.value||"";
    return taskJson(body.action==="preview"
      ?await planner().preview(body.owner,body.scope,body.items,body.dates,session)
      :await planner().apply(body.owner,body.token,body.offset,session));
  });
}
