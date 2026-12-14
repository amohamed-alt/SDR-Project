export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startDashboardWarmup } = await import("@/lib/dashboard-snapshot");
    const { startRmWorkspaceWarmup } = await import("@/lib/rm-journey");
    const { startMorningSchedule } = await import("@/lib/morning-schedule");
    startDashboardWarmup();
    startRmWorkspaceWarmup();
    startMorningSchedule();
  }
}
