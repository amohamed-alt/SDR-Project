import type { NextRequest } from "next/server";
import { disconnectReader, readerStatus } from "@/lib/domain-freebusy";
import { hasRepHeaders } from "@/lib/workspace-delegation";
import { taskApi, taskJson } from "@/lib/workspace-task-api";

export const runtime = "nodejs";
const denied = () => taskJson({error:"Open the administrator's own Scheduler settings."},403);

export function GET(req:NextRequest) {
  return taskApi(req,"manager",async ()=>{
    if (hasRepHeaders(req)) return denied();
    const [bayt,talentera]=await Promise.all([readerStatus("bayt"),readerStatus("talentera")]);
    return taskJson({bayt,talentera});
  });
}

export function DELETE(req:NextRequest) {
  return taskApi(req,"manager",async ()=>{
    const uri=process.env.GOOGLE_REDIRECT_URI, query=req.nextUrl.searchParams;
    const domain=query.get("domain");
    if (hasRepHeaders(req) || !uri || !URL.canParse(uri) || req.headers.get("origin")!==new URL(uri).origin ||
        query.getAll("domain").length!==1 || (domain!=="bayt" && domain!=="talentera")) return denied();
    await disconnectReader(domain);
    return taskJson({connected:false});
  });
}
