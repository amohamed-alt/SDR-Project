import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";
import { originMatchesRequestHosts } from "@/lib/request-origin";
import { pushLeadOperationsChoice, type LeadOperationsPushResult } from "@/lib/lead-operations-write";
import { leadOperationsDay } from "@/lib/lead-operations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const id = z.string().regex(/^\d{1,22}$/);
const schema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), choices: z.array(z.object({ companyId: id, contactId: id, ownerId: z.enum(["31644369", "37624223"]), bucket: z.enum(["new", "follow_up"]) }).strict()).min(1).max(5) }).strict();
const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: NextRequest) {
  if (!originMatchesRequestHosts({ origin: request.headers.get("origin"), forwardedHost: request.headers.get("x-forwarded-host"), host: request.headers.get("host"), requestHost: request.nextUrl.host }) || request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "Same-origin request required." }, { status: 403, headers });
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR tools before creating a task." }, { status: 401, headers });
  if (process.env.DEMO_MODE === "true") return NextResponse.json({ error: "Live task creation is disabled in demo mode." }, { status: 403, headers });
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success || (input.success && leadOperationsDay(`${input.data.date}T12:00:00Z`) !== input.data.date)) return NextResponse.json({ error: "Choose a valid date and up to five reviewed contacts." }, { status: 400, headers });
  if (new Set(input.data.choices.map(choice => choice.companyId)).size !== input.data.choices.length) return NextResponse.json({ error: "Select only one contact per company in this daily allocation." }, { status: 409, headers });
  const results: LeadOperationsPushResult[] = [];
  for (const choice of input.data.choices) results.push(await pushLeadOperationsChoice(input.data.date, choice));
  return NextResponse.json({ results, created: results.filter(result => result.status === "created").length, reused: results.filter(result => result.status === "reused").length, blocked: results.filter(result => result.status === "blocked").length, uncertain: results.filter(result => result.status === "uncertain").length }, { headers });
}
