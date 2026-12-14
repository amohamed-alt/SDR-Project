import { NextRequest, NextResponse } from "next/server";
import { readerCookie, readerCookieOptions, startReader } from "@/lib/domain-freebusy";
import { hasRepHeaders } from "@/lib/workspace-delegation";
import { workspaceActor } from "@/lib/workspace-auth";
import { taskJson } from "@/lib/workspace-task-api";

export const runtime = "nodejs";

export function GET(req:NextRequest) {
  const query=req.nextUrl.searchParams, domain=query.get("domain");
  if (workspaceActor(req)!=="manager" || hasRepHeaders(req) || process.env.DEMO_MODE==="true" ||
      req.headers.get("sec-fetch-site")!=="same-origin" || query.getAll("share").length!==1 ||
      query.get("share")!=="1" || query.getAll("domain").length!==1 || (domain!=="bayt" && domain!=="talentera"))
    return taskJson({error:"Confirm team availability sharing from your own Scheduler settings."},403);
  const flow=startReader(domain);
  if (!flow) return taskJson({error:"This domain is not configured."},503);
  const res=NextResponse.redirect(flow.url);
  res.cookies.set(readerCookie,flow.verifier,readerCookieOptions);
  res.headers.set("Cache-Control","private, no-store");
  res.headers.set("Referrer-Policy","no-referrer");
  return res;
}
