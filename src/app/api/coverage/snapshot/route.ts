import type { NextRequest } from "next/server";
import { getCoverageSnapshot } from "@/lib/account-coverage-source";
import { compressedJsonResponse } from "@/lib/compressed-json";
import { sdrAdminAuthorized } from "@/lib/sdr-admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  if (!sdrAdminAuthorized(request)) {
    return Response.json({ error: "Unlock SDR tools to continue.", code: "TOOLS_LOCKED" }, { status: 401, headers: privateHeaders });
  }
  try {
    return await compressedJsonResponse(request, await getCoverageSnapshot(), privateHeaders);
  } catch {
    return Response.json({ error: "HubSpot account coverage is unavailable. Try again shortly." }, { status: 503, headers: privateHeaders });
  }
}
