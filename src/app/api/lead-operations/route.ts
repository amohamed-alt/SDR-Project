import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";
import { loadLeadOperations } from "@/lib/lead-operations-source";
import { leadOperationsDay } from "@/lib/lead-operations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const schema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), offset: z.coerce.number().int().min(0).max(100_000).default(0), limit: z.coerce.number().int().min(20).max(100).default(80), refresh: z.enum(["0", "1"]).default("0") });
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR tools to review the daily operating plan." }, { status: 401, headers });
  if (process.env.DEMO_MODE === "true") return NextResponse.json({ error: "The operating plan requires live CRM evidence; demo readiness is not shown." }, { status: 503, headers });
  const input = schema.safeParse({ date: leadOperationsDay(new Date()), ...Object.fromEntries(request.nextUrl.searchParams) });
  if (!input.success || leadOperationsDay(`${input.success ? input.data.date : ""}T12:00:00Z`) !== (input.success ? input.data.date : "")) return NextResponse.json({ error: "Choose a valid date and page size." }, { status: 400, headers });
  try { return NextResponse.json(await loadLeadOperations(input.data.date, input.data.offset, input.data.limit, input.data.refresh === "1"), { headers }); }
  catch (error) { console.error("Lead operations preview failed", error); return NextResponse.json({ error: "The operating plan could not verify complete CRM evidence. Retry after checking the source connection." }, { status: 503, headers }); }
}
