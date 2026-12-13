import { NextRequest, NextResponse } from "next/server";
import { getMaritaPriorityQueue } from "@/lib/marita-priority";
import { getMaritaPhoneFirstPriority, mergeMaritaPriorityCompanies } from "@/lib/marita-phone-first-priority";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function GET(request: NextRequest) {
  try {
    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";
    const [base, phoneFirst] = await Promise.all([
      getMaritaPriorityQueue(forceRefresh),
      getMaritaPhoneFirstPriority(),
    ]);
    const companies = mergeMaritaPriorityCompanies(base.companies, phoneFirst.companies);
    const payload = {
      ...base,
      generatedAt: new Date().toISOString(),
      summary: {
        ...base.summary,
        eligibleCompanies: companies.length,
        readyToCallCompanies: companies.filter((company) => company.callableTaskCount > 0).length,
        highPriorityCompanies: companies.filter((company) => company.callableTaskCount > 0 && (company.priority === "P1" || company.priority === "P2")).length,
        neverAttemptedCompanies: companies.filter((company) => company.neverAttempted).length,
        noAnswerCompanies: companies.filter((company) => company.noAnswerCount > 0).length,
        noAts: companies.filter((company) => company.noAts).length,
        needsPhone: companies.filter((company) => company.callableTaskCount === 0).length,
        phoneFirstCompanies: phoneFirst.companyCount,
        openPhoneFirstTasks: phoneFirst.taskCount,
      },
      sources: {
        extensiveLighter: { companies: base.summary.extensiveLighterCompanies, tasks: base.summary.openExtensiveTasks },
        signalHirePhoneFirst: { companies: phoneFirst.companyCount, tasks: phoneFirst.taskCount },
      },
      companies,
    };
    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "private, max-age=0, must-revalidate, stale-while-revalidate=60",
      },
    });
  } catch (error) {
    console.error("Marita priority queue failed", error);
    return NextResponse.json({
      error: "Unable to load Marita priority queue",
      details: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
}

export function POST() {
  return Response.json({
    error: "Use Assign in the manager workspace to plan managed tasks and move whole companies.",
    workspace: "/?signin=manager",
  }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
}
