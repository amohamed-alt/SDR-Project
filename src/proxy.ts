import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthResponse } from "@/lib/dashboard-auth";

import { workspaceManagerName } from "@/lib/workspace-auth";
import { guestFromRequest } from "@/lib/workspace-guest";
import { toolAccessResponse } from "@/lib/tool-access";

export function proxy(request: NextRequest) {
  const authResponse = dashboardAuthResponse(request);
  if (authResponse) return authResponse;
  // Even with a second, privileged cookie, the guest surface can only load
  // sample data. Keep the normal same-origin guard below for both guest POSTs.
  const guest = guestFromRequest(request);
  if (guest) {
    const { pathname } = request.nextUrl;
    if (pathname.startsWith("/api/")) {
      const permitted = request.method === "GET" && pathname === "/api/workspace/session" ||
        request.method === "POST" && ["/api/workspace/guest", "/api/workspace/team-presence"].includes(pathname);
      if (!permitted) return NextResponse.json({error:"Simulation only."}, {status:403,headers:{"Cache-Control":"no-store"}});
    } else if (request.method !== "GET" && request.method !== "HEAD") {
      return new NextResponse(null, {status:403});
    } else if (pathname !== "/worklist" && !/\.(?:svg|woff2|png|ico|webp|jpg)$/.test(pathname)) {
      return NextResponse.redirect(new URL("/worklist", process.env.GOOGLE_REDIRECT_URI || "https://sdr.dashboardtalentera.tech"));
    }
  }
  // A reporting-only Google session cannot opt into operational pages via
  // query parameters, the command palette, or an old bookmarked URL.
  if (!guest && request.cookies.get("sdr_workspace")?.value.startsWith("work.bassam.") &&
      workspaceManagerName(request) === "Bassam") {
    const {pathname, searchParams} = request.nextUrl;
    if (pathname.startsWith("/api/")) {
      const read = request.method === "GET" && (pathname === "/api/health" ||
        (pathname === "/api/dashboard" && searchParams.get("profile") === "summary" && !searchParams.has("refresh")));
      const presence = pathname === "/api/workspace/team-presence" && request.method === "POST";
      if (!read && !presence && pathname !== "/api/workspace/session") {
        return NextResponse.json({error:"Performance access only."},{status:403,headers:{"Cache-Control":"no-store"}});
      }
    } else if (pathname === "/" || pathname === "/worklist" ? [...searchParams.keys()].some(key => !["signin","login","rep","screen","from","to","_rsc"].includes(key))
      : !pathname.startsWith("/_next/") && !/\.(?:svg|woff2|png|ico|webp|jpg)$/.test(pathname)) {
      const target=request.nextUrl.clone();
      target.pathname="/worklist"; target.search="?signin=manager";
      return NextResponse.redirect(target);
    }
  }
  if (request.nextUrl.pathname.startsWith("/api/workspace/") && request.method !== "GET") {
    const origin=request.headers.get("origin");
    const site=request.headers.get("sec-fetch-site");
    const host=request.headers.get("host");
    let valid=false;
    try {
      const url=new URL(origin || "");
      valid=url.host===host && (url.protocol==="https:" || (url.protocol==="http:" && ["localhost","127.0.0.1"].includes(url.hostname)));
    } catch {}
    if(!valid || (site && site!=="same-origin") || !request.headers.get("content-type")?.startsWith("application/json")){
      return NextResponse.json({error:"Forbidden"},{status:403});
    }
  }

  const toolResponse = toolAccessResponse(request);
  if (toolResponse) return toolResponse;

  //
  // Traefik/Hostinger can expose the public Origin header while Next.js resolves
  // request.nextUrl against the internal container host. For acquisition POSTs,
  // normalize Origin only when the browser itself has already classified the
  // request as same-origin/same-site. Cross-site requests keep their original
  // Origin and continue to be rejected by the protected route.
  const proxySafePost = request.method === "POST"
    && ["/api/acquisition", "/api/target-account-pool"].includes(request.nextUrl.pathname);

  if (proxySafePost) {
    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite && ["same-origin", "same-site", "none"].includes(fetchSite)) {
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("origin", request.nextUrl.origin);
      return NextResponse.next({ request: { headers: requestHeaders } });
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
