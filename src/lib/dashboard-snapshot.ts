import { unstable_cache } from "next/cache";
import { SDR_OWNERS } from "@/lib/sdr-owners";
import { readMeetingSheet } from "@/lib/meeting-sheet";
import { applyMeetingSheet, scopeMeetingSheet } from "@/lib/meeting-sheet-data";
import { buildDashboard } from "@/lib/analytics";
import { DashboardSnapshotHistory } from "@/lib/dashboard-snapshot-history";
import { dashboardMonthRange, dashboardToday } from "@/lib/dashboard-values";
import {
  readPersistedDashboardSnapshot,
  writePersistedDashboardSnapshot,
} from "@/lib/dashboard-cache-api";
import {
  createLastKnownGoodDashboard,
  criticalDashboardFailureMessage,
  criticalDashboardWarnings,
  dashboardSnapshotIsTrustworthy,
} from "@/lib/dashboard-source-health";
import type { DashboardData, DashboardFilters } from "@/lib/types";

const SNAPSHOT_FRESH_MS = 5 * 60 * 1000;
const BACKGROUND_REFRESH_INTERVAL_MS = 60 * 1000;
const ACTIVE_FILTER_TTL_MS = 60 * 60 * 1000;

const cachedDashboard = unstable_cache(
  async (filters: DashboardFilters) => {
    const data = await queuedBuild(filters);
    if (!dashboardSnapshotIsTrustworthy(data)) {
      throw new Error(criticalDashboardFailureMessage(data));
    }
    return data;
  },
  ["sdr-dashboard-live-v14-meetings-created"],
  { revalidate: 300, tags: ["sdr-dashboard"] },
);

type SnapshotEntry = {
  data: DashboardData;
  refreshedAt: number;
  lastAccessedAt: number;
};

type ActiveFilterEntry = {
  filters: DashboardFilters;
  lastAccessedAt: number;
};

export type DashboardSnapshotResult = {
  data: DashboardData;
  refreshing: boolean;
  ageSeconds: number;
  cacheStatus: "memory" | "fastapi-disk" | "next-cache";
};

// Instrumentation and route bundles must share the same warm snapshots and locks.
type DashboardStore = {
  snapshots: Map<string, SnapshotEntry>;
  activeFilters: Map<string, ActiveFilterEntry>;
  inflightRefreshes: Map<string, Promise<DashboardData>>;
  coldLoads: Map<string, Promise<DashboardData>>;
  buildTail: Promise<unknown>;
  history: DashboardSnapshotHistory;
};
const processState = globalThis as typeof globalThis & { __sdrDashboardStoreV10?: DashboardStore };
const dashboardStore: DashboardStore = processState.__sdrDashboardStoreV10 ??= {
  snapshots: new Map(), activeFilters: new Map(), inflightRefreshes: new Map(),
  coldLoads: new Map(), buildTail: Promise.resolve(), history: new DashboardSnapshotHistory(),
};
const { snapshots, activeFilters, inflightRefreshes, coldLoads } = dashboardStore;

function snapshotKey(filters: DashboardFilters) {
  return JSON.stringify({
    from: filters.from,
    to: filters.to,
    ownerId: filters.ownerId,
    country: filters.country ?? "",
    originalSource: filters.originalSource ?? "",
    latestSource: filters.latestSource ?? "",
    tier: filters.tier ?? "",
    persona: filters.persona ?? "",
  });
}

function generatedAtMs(data: DashboardData) {
  const parsed = new Date(data.meta.generatedAt).getTime();
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function persistSnapshot(filters: DashboardFilters, data: DashboardData, refreshedAt: number) {
  // Complete records are compressed at the persistence boundary, never truncated.
  void writePersistedDashboardSnapshot(filters, data, refreshedAt).catch((error) => {
    console.warn("Unable to persist dashboard snapshot", error);
  });
}

function startRefresh(key: string, filters: DashboardFilters) {
  const existing = inflightRefreshes.get(key) ?? coldLoads.get(key);
  if (existing) return existing;

  const refresh = queuedBuild(filters)
    .then((data) => {
      if (!dashboardSnapshotIsTrustworthy(data)) {
        const previous = snapshots.get(key);
        const warnings = criticalDashboardWarnings(data);
        console.warn("Dashboard refresh degraded; retaining last known good values", warnings);
        if (!previous) throw new Error(criticalDashboardFailureMessage(data));

        const fallback = createLastKnownGoodDashboard(previous.data, data);
        snapshots.set(key, {
          data: fallback,
          refreshedAt: previous.refreshedAt,
          lastAccessedAt: Date.now(),
        });
        return fallback;
      }

      const previous = snapshots.get(key);
      if (previous) dashboardStore.history.remember(key, previous.data);
      const refreshedAt = generatedAtMs(data);
      trimSnapshots(key);
      snapshots.set(key, {
        data,
        refreshedAt,
        lastAccessedAt: Date.now(),
      });
      persistSnapshot(filters, data, refreshedAt);
      return data;
    })
    .finally(() => {
      inflightRefreshes.delete(key);
    });

  inflightRefreshes.set(key, refresh);
  return refresh;
}

function ensureRefreshScheduler() {
  const globalState = globalThis as typeof globalThis & {
    __sdrDashboardRefreshTimer?: ReturnType<typeof setInterval>;
  };

  if (globalState.__sdrDashboardRefreshTimer) return;

  const timer = setInterval(() => {
    const now = Date.now();
    const staleBaseSnapshots: Array<[string, ActiveFilterEntry]> = [];
    for (const [key, active] of activeFilters) {
      if (now - active.lastAccessedAt > ACTIVE_FILTER_TTL_MS) {
        activeFilters.delete(key);
        snapshots.delete(key);
        continue;
      }

      const snapshot = snapshots.get(key);
      const isBaseSnapshot = !active.filters.country
        && !active.filters.originalSource
        && !active.filters.latestSource
        && !active.filters.tier
        && !active.filters.persona;
      if (isBaseSnapshot && (!snapshot || now - snapshot.refreshedAt >= SNAPSHOT_FRESH_MS)) {
        staleBaseSnapshots.push([key, active]);
      }
    }

    // Start at most one proactive CRM scan per scheduler tick. Filtered views
    // refresh when they are actually requested, so an abandoned filter cannot
    // hold manual refreshes behind a long queue of full HubSpot scans.
    const next = staleBaseSnapshots
      .filter(([key]) => !inflightRefreshes.has(key) && !coldLoads.has(key))
      .sort(([leftKey], [rightKey]) => (snapshots.get(leftKey)?.refreshedAt ?? 0) - (snapshots.get(rightKey)?.refreshedAt ?? 0))[0];
    if (next) {
      void startRefresh(next[0], next[1].filters).catch((error) => {
        console.error("Background dashboard refresh failed", error);
      });
    }
  }, BACKGROUND_REFRESH_INTERVAL_MS);

  timer.unref?.();
  globalState.__sdrDashboardRefreshTimer = timer;
}

ensureRefreshScheduler();

/** The initial page can reuse a warmed snapshot without making any upstream request. */
export function peekDashboardSnapshot(filters: DashboardFilters) {
  const key = snapshotKey(filters);
  const snapshot = snapshots.get(key);
  if (!snapshot || Date.now() - snapshot.refreshedAt > ACTIVE_FILTER_TTL_MS || !dashboardSnapshotIsTrustworthy(snapshot.data)) return null;
  return {
    data: snapshot.data,
    refreshing: inflightRefreshes.has(key) || Date.now() - snapshot.refreshedAt >= SNAPSHOT_FRESH_MS,
  };
}

export async function getDashboardSnapshot(
  filters: DashboardFilters,
  forceRefresh = false,
): Promise<DashboardSnapshotResult> {
  const key = snapshotKey(filters);
  const now = Date.now();
  trimSnapshots(key);
  activeFilters.set(key, { filters, lastAccessedAt: now });

  let snapshot = snapshots.get(key);
  let cacheStatus: DashboardSnapshotResult["cacheStatus"] = "memory";
  let loadedFromOriginThisRequest = false;

  if (!snapshot) {
    const persisted = await readPersistedDashboardSnapshot(filters);
    if (persisted && dashboardSnapshotIsTrustworthy(persisted.data)) {
      snapshot = {
        data: persisted.data,
        refreshedAt: persisted.refreshedAt,
        lastAccessedAt: now,
      };
      snapshots.set(key, snapshot);
      cacheStatus = "fastapi-disk";
    } else if (persisted) {
      console.warn(
        "Ignoring degraded persisted dashboard snapshot",
        criticalDashboardWarnings(persisted.data),
      );
    }
  }

  if (!snapshot) {
    const data = await coldSnapshot(key, filters);
    const refreshedAt = generatedAtMs(data);
    snapshot = {
      data,
      refreshedAt,
      lastAccessedAt: now,
    };
    snapshots.set(key, snapshot);
    persistSnapshot(filters, data, refreshedAt);
    cacheStatus = "next-cache";
    loadedFromOriginThisRequest = true;
  } else {
    snapshot.lastAccessedAt = now;
  }

  const stale = now - snapshot.refreshedAt >= SNAPSHOT_FRESH_MS;
  if (!loadedFromOriginThisRequest && (forceRefresh || stale)) {
    void startRefresh(key, filters).catch((error) => {
      console.error("Dashboard snapshot refresh failed", error);
    });
  }

  dashboardStore.history.remember(key, snapshot.data);
  // Sheet reads have their own short cache and must not wait behind a full CRM
  // rebuild. Reuse this exact overlay until the source changes, so ETags and
  // record-drawer versions remain stable between identical reads.
  const source = await readMeetingSheet(filters.ownerId);
  const sheet = source && scopeMeetingSheet(source, filters.from, filters.to);
  const previousSheet = snapshot.data.meetingSheet;
  if (sheet && (previousSheet?.syncedAt !== sheet.syncedAt
    || previousSheet?.status !== sheet.status
    || previousSheet?.error !== sheet.error
    || JSON.stringify(previousSheet?.warnings) !== JSON.stringify(sheet.warnings))) {
    dashboardStore.history.remember(key, snapshot.data);
    const data = applyMeetingSheet(snapshot.data, sheet, filters, dashboardToday());
    data.meta = { ...data.meta, generatedAt: new Date().toISOString() };
    snapshot.data = data;
    dashboardStore.history.remember(key, data);
  }
  return {
    data: snapshot.data,
    refreshing: inflightRefreshes.has(key),
    ageSeconds: Math.max(0, Math.round((now - snapshot.refreshedAt) / 1000)),
    cacheStatus,
  };
}

// One CRM build at a time avoids parallel full-portfolio scans on the VPS.
function queuedBuild(filters: DashboardFilters): Promise<DashboardData> {
  const next = dashboardStore.buildTail.then(async () => {
    const [data, sheet] = await Promise.all([buildDashboard(filters), readMeetingSheet(filters.ownerId)]);
    return sheet ? applyMeetingSheet(data, scopeMeetingSheet(sheet, filters.from, filters.to), filters, dashboardToday()) : data;
  });
  dashboardStore.buildTail = next.catch(() => undefined);
  return next;
}
function coldSnapshot(key: string, filters: DashboardFilters) {
  const existing = coldLoads.get(key) ?? inflightRefreshes.get(key);
  if (existing) return existing;
  const pending = cachedDashboard(filters).finally(() => coldLoads.delete(key));
  coldLoads.set(key, pending);
  return pending;
}
function trimSnapshots(key: string) {
  if (activeFilters.has(key) || activeFilters.size < 16) return;
  const oldest = [...activeFilters.entries()]
    .filter(([entry]) => !inflightRefreshes.has(entry) && !coldLoads.has(entry))
    .sort((a, b) => a[1].lastAccessedAt - b[1].lastAccessedAt)[0];
  if (oldest) { activeFilters.delete(oldest[0]); snapshots.delete(oldest[0]); }
}

export function startDashboardWarmup() {
  if (process.env.DEMO_MODE === "true" || !process.env.HUBSPOT_PRIVATE_APP_TOKEN) return;
  const state = globalThis as typeof globalThis & { __sdrWarmup?: ReturnType<typeof setInterval> };
  if (state.__sdrWarmup) return;
  let running = false;
  const warm = async () => {
    if (running) return;
    running = true;
    try {
      const range = dashboardMonthRange();
      for (const owner of Object.values(SDR_OWNERS)) {
        try { await getDashboardSnapshot({ ...range, ownerId: owner.ownerId }); }
        catch { console.warn(`Dashboard warmup unavailable for ${owner.key}`); }
      }
    } finally { running = false; }
  };
  const start = setTimeout(() => void warm(), 250);
  start.unref?.();
  state.__sdrWarmup = setInterval(() => void warm(), 60_000);
  state.__sdrWarmup.unref?.();
}

/** Never silently substitute a newer/partial dataset for an open KPI drawer. */
export async function getDashboardRecordSnapshot(filters: DashboardFilters, version: string) {
  const key = snapshotKey(filters);
  const current = snapshots.get(key)?.data;
  if (current?.meta.generatedAt === version) return current;
  const previous = dashboardStore.history.get(key, version);
  if (previous) return previous;
  if (current) return null;
  const result = await getDashboardSnapshot(filters);
  return result.data.meta.generatedAt === version ? result.data : null;
}
