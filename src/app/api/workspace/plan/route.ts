import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, cursor, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { SESSION } from "@/lib/workspace-auth";
import { createTaskPlanner } from "@/lib/workspace-plan";
import { canonicalCountry } from "@/lib/workspace-country";
import * as hubspot from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=60;
const scope=z.enum(["overdue","all"]);
const list=z.object({owner:ownerKey,scope,after:cursor}).strict();
const selection=z.object({id:crmId,updated:z.iso.datetime(),due:z.union([z.iso.datetime(),z.literal("")]),country:z.string().max(100).optional()}).strict();
const country=z.string().min(1).max(80).refine(c=>canonicalCountry(c)===c);
const rule=z.object({mode:z.enum(["single","mix","all"]),primary:country,secondary:country,
  percentage:z.number().int().min(1).max(99),count:z.number().int().min(1).max(500)
}).strict().refine(r=>r.mode!=="mix"||r.primary!==r.secondary);
const plan=z.discriminatedUnion("action",[
  z.object({action:z.literal("fill"),owner:ownerKey,rule:rule.optional(),requestId:z.uuid().optional()}).strict(),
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
    if(body.action==="fill")return taskJson(await planner().fill(body.owner,session,body.rule,body.requestId));
    return taskJson(body.action==="preview"
      ?await planner().preview(body.owner,body.scope,body.items,body.dates,session)
      :await planner().apply(body.owner,body.token,body.offset,session));
  });
}
