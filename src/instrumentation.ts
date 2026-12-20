export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startDashboardWarmup } = await import("@/lib/dashboard-snapshot");
    const { startRmWorkspaceWarmup } = await import("@/lib/rm-journey");
    const { startMorningSchedule } = await import("@/lib/morning-schedule");
    const { startTeamHiringSchedule } = await import("@/lib/team-hiring-schedule");
    const { startOwnershipSchedule } = await import("@/lib/ownership-schedule");
    startDashboardWarmup();
    startRmWorkspaceWarmup();
    startMorningSchedule();
    startTeamHiringSchedule();
    startOwnershipSchedule();
  }
}
