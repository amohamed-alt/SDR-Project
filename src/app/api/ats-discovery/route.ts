import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";
import { originMatchesRequestHosts } from "@/lib/request-origin";
import { inventoryDomain } from "@/lib/lead-inventory-import";
import { listAtsDiscovery, runAtsDiscovery } from "@/lib/ats-discovery-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
const headers = { "Cache-Control": "private, no-store, max-age=0" };
const schema = z.object({ domains: z.array(z.string().trim().min(3).max(255)).min(1).max(3), useCommandCode: z.boolean().default(true) }).strict();

export async function GET(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR admin access to review research inventory." }, { status: 401, headers });
  try {
    const params = request.nextUrl.searchParams;
    const limit = Math.min(100, Math.max(1, Math.trunc(Number(params.get("limit")) || 50)));
    const offset = Math.min(1_000_000, Math.max(0, Math.trunc(Number(params.get("offset")) || 0)));
    return NextResponse.json(await listAtsDiscovery({ limit, offset, q: String(params.get("q") || "").trim().slice(0, 200) }), { headers });
  } catch { return NextResponse.json({ error: "The saved research inventory is unavailable. No research was started." }, { status: 503, headers }); }
}

export async function POST(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR admin access to start research." }, { status: 401, headers });
  if (request.headers.get("sec-fetch-site") === "cross-site" || !originMatchesRequestHosts({ origin: request.headers.get("origin"), forwardedHost: request.headers.get("x-forwarded-host"), host: request.headers.get("host"), requestHost: request.nextUrl.host })) {
    return NextResponse.json({ error: "Same-origin research request required." }, { status: 403, headers });
  }
  if (process.env.DEMO_MODE === "true") return NextResponse.json({ error: "External research is disabled in demo mode." }, { status: 403, headers });
  const text = await request.text();
  if (text.length > 4000) return NextResponse.json({ error: "Select up to three companies per batch." }, { status: 413, headers });
  let input: unknown;
  try { input = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid research request." }, { status: 400, headers }); }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: "Select one to three saved company domains and whether to use CommandCode." }, { status: 400, headers });
  let domains: string[];
  try { domains = [...new Set(parsed.data.domains.map(inventoryDomain))]; }
  catch { return NextResponse.json({ error: "Every selection must contain a valid public company domain." }, { status: 400, headers }); }
  try { return NextResponse.json(await runAtsDiscovery(domains, parsed.data.useCommandCode), { headers }); }
  catch { return NextResponse.json({ error: "Research could not start. Review the saved results before retrying." }, { status: 503, headers }); }
}
