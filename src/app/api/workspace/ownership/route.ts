import type { NextRequest } from "next/server";
import { workspaceManagerName } from "@/lib/workspace-auth";
import { guestFromRequest } from "@/lib/workspace-guest";
import { ownershipStatus, requestOwnershipScan } from "@/lib/ownership-schedule";

export const runtime = "nodejs";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const denied = () => reply({ error: "forbidden" }, 403);
function allowed(req: NextRequest) {
  return !guestFromRequest(req) && workspaceManagerName(req) === "Abdullah" &&
    !req.headers.has("x-workspace-owner") && !req.headers.has("x-workspace-mode");
}

export async function GET(req: NextRequest) {
  if (!allowed(req)) return denied();
  try {
    return reply(await ownershipStatus());
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}

// This action only queues a report. Ownership changes are scheduler-controlled.
export async function POST(req: NextRequest) {
  if (!allowed(req) || req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return denied();
  if (req.nextUrl.search) return reply({ error: "invalid" }, 400);
  if (Number(req.headers.get("content-length")) > 180) return reply({ error: "size" }, 413);
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 180) return reply({ error: "size" }, 413);
    const data = JSON.parse(raw);
    if (data?.action !== "scan" || Object.keys(data).length !== 1) return reply({ error: "invalid" }, 400);
  } catch {
    return reply({ error: "invalid" }, 400);
  }
  try {
    return reply(await requestOwnershipScan());
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
