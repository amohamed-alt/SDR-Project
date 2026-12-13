import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, taskApi, taskJson } from "@/lib/workspace-task-api";
import { SESSION } from "@/lib/workspace-auth";
import { createAccountTransfer } from "@/lib/workspace-transfer";
import * as hubspot from "@/lib/hubspot";

export const runtime="nodejs";
export const maxDuration=300;
const rep=z.enum(["marita","daniel"]);
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("preview"),from:rep,to:rep,seeds:z.array(crmId).min(1).max(25)}).strict(),
  z.object({action:z.literal("apply"),token:z.string().min(10).max(2048),confirm:z.literal(true)}).strict()
]);

export function POST(req:NextRequest){
  return taskApi(req,"manager",async()=>{
    const body=schema.parse(await req.json());
    const session=req.cookies.get(SESSION)?.value||"";
    const transfer=createAccountTransfer(hubspot,(process.env.SDR_ADMIN_PASSWORD||process.env.DASHBOARD_PASSWORD||"").trim());
    return taskJson(body.action==="preview"
      ? await transfer.preview(body.from,body.to,body.seeds,session)
      : await transfer.apply(body.token,session));
  });
}
