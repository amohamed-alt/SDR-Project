import { NextResponse } from "next/server";
import { guestCookie, guestOptions } from "@/lib/workspace-guest";

export const runtime = "nodejs";

// Idempotent exit. This endpoint never changes a real workspace session.
export function POST() {
  const response = NextResponse.json({ exited: true }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(guestCookie, "", { ...guestOptions, maxAge: 0 });
  return response;
}
