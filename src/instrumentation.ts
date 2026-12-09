export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startDashboardWarmup } = await import("@/lib/dashboard-snapshot");
    const { startRmWorkspaceWarmup } = await import("@/lib/rm-journey");
    startDashboardWarmup();
    startRmWorkspaceWarmup();
  }
}
