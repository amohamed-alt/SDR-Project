import type { DashboardData, DashboardFilters } from "@/lib/types";

export type DashboardBrowserProfile = "summary" | "instant" | "workspace";

export type InitialDashboardSnapshot = {
  key: string;
  data: DashboardData;
  refreshing: boolean;
  servedAt: number;
};

export function dashboardRequestKey(filters: DashboardFilters, profile: DashboardBrowserProfile) {
  const query = new URLSearchParams();
  for (const key of Object.keys(filters).sort() as (keyof DashboardFilters)[]) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  query.set("profile", profile);
  return query.toString();
}
