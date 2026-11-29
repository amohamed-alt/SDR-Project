import { NextRequest, NextResponse } from "next/server";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";
import { originMatchesRequestHosts } from "@/lib/request-origin";
import { commandCodeDiagnosticStatus, diagnoseCommandCode } from "@/lib/commandcode-diagnostics";
import { atsDiscoveryBudget } from "@/lib/ats-discovery-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const headers = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR admin access to check provider status." }, { status: 401, headers });
  const [provider, budget] = await Promise.all([commandCodeDiagnosticStatus(), atsDiscoveryBudget()]);
  return NextResponse.json({ provider, budget }, { headers });
}

export async function POST(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) return NextResponse.json({ error: "Unlock SDR admin access to verify the provider." }, { status: 401, headers });
  if (request.headers.get("sec-fetch-site") === "cross-site" || !originMatchesRequestHosts({ origin: request.headers.get("origin"), forwardedHost: request.headers.get("x-forwarded-host"), host: request.headers.get("host"), requestHost: request.nextUrl.host })) {
    return NextResponse.json({ error: "Same-origin diagnostic request required." }, { status: 403, headers });
  }
  if (process.env.DEMO_MODE === "true") return NextResponse.json({ error: "Provider calls are disabled in demo mode." }, { status: 403, headers });
  const body = await request.json().catch(() => null);
  if (!body || body.action !== "diagnose" || Object.keys(body).length !== 1) return NextResponse.json({ error: "Use action diagnose for one synthetic provider check." }, { status: 400, headers });
  const provider = await diagnoseCommandCode();
  return NextResponse.json({ provider, budget: await atsDiscoveryBudget() }, { headers });
}
