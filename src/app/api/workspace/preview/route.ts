import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";
import { workspaceActor } from "@/lib/workspace-auth";
import { caseIds } from "@/lib/conversation-examples";
import { previewCompany } from "@/lib/workspace-copy-ai";
import { newsDomain } from "@/lib/workspace-news";

export const runtime = "nodejs";
const bodySchema = z.object({
  domain: z.string().trim().min(3).max(253).regex(/^[a-z0-9.-]+$/i).transform(newsDomain).refine(Boolean),
  country: z.enum(["AE","SA","EG","KW","QA","BH","OM","JO","LB"]),
  lang: z.enum(["ar","en"]),
  research: z.boolean().optional(),
  caseId: z.enum(caseIds).optional(),
}).strict().refine(v=>!v.caseId||v.research===false);
const reply = (data:unknown,status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(req:NextRequest) {
  if(workspaceActor(req)!=="manager" && !sdrAdminAuthorized(req)) return reply({error:"forbidden"},403);
  const parsed=bodySchema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return reply({error:"invalid"},400);
  try {
    const {domain,country,lang}=parsed.data;
    return reply(await previewCompany(domain,country,lang,parsed.data.research,parsed.data.caseId));
  } catch {
    return reply({error:"unavailable"},503);
  }
}
