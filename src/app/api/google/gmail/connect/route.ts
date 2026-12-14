import { NextRequest, NextResponse } from "next/server";
import { gmailCookie, gmailCookieOptions, startGmail } from "@/lib/workspace-gmail";
import { hasRepHeaders } from "@/lib/workspace-delegation";
import { workspaceActor } from "@/lib/workspace-auth";
import { taskJson } from "@/lib/workspace-task-api";

export const runtime = "nodejs";

export function GET(request:NextRequest) {
  const owner=workspaceActor(request);
  const params=request.nextUrl.searchParams;
  const flags=params.getAll("delegate");
  const accounts=params.getAll("account");
  if (!owner || owner==="manager" || hasRepHeaders(request) ||
      params.getAll("organizer").length!==1 || params.get("organizer")!==owner ||
      request.headers.get("sec-fetch-site")!=="same-origin" ||
      flags.length!==1 || !["0","1"].includes(flags[0]) ||
      (accounts.length>0 && (accounts.length!==1 || accounts[0]!=="evalufy" || owner!=="daniel")))
    return taskJson({error:"Connect your own mailbox from Scheduler."},403);
  const flow=startGmail(owner,flags[0]==="1",accounts.length===1);
  if (!flow) return taskJson({error:"Gmail is unavailable for this account."},503);
  const response=NextResponse.redirect(flow.url);
  response.cookies.set(gmailCookie,flow.verifier,gmailCookieOptions);
  response.headers.set("Cache-Control","private, no-store");
  response.headers.set("Referrer-Policy","no-referrer");
  return response;
}
