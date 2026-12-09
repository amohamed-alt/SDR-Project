"use client";

import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { dashboardRequestKey, type DashboardBrowserProfile, type InitialDashboardSnapshot } from "@/lib/dashboard-request";
import type { DashboardData, DashboardFilters } from "@/lib/types";

type Result = { data: DashboardData; refreshing: boolean; etag?: string };
const cache = new Map<string, Result>();
const pending = new Map<string, Promise<Result>>();
const MAX_REFRESH_WAIT_MS = 90_000;

function dashboardUrl(key: string, force = false) {
  return `/api/dashboard?${key}${force ? "&refresh=1" : ""}`;
}

async function readDashboard(key: string, force: boolean): Promise<Result> {
  const requestKey = `${key}:${force}`;
  const existing = pending.get(requestKey);
  if (existing) return existing;
  const promise = (async () => {
    const response = await fetch(dashboardUrl(key, force), {
      headers: cache.get(key)?.etag ? { "If-None-Match": cache.get(key)!.etag! } : {},
      // Normal reads may use the browser's short private cache so a reload or
      // revisit can paint from an already-downloaded compact snapshot. Manual
      // refresh still bypasses every cache and asks the server to refresh.
      cache: force ? "no-store" : "default",
      signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 304 && cache.has(key)) {
      const result = { ...cache.get(key)!, refreshing: response.headers.get("X-Dashboard-Refreshing") === "1" };
      cache.set(key, result);
      return result;
    }
    const raw = await response.text();
    let data: Record<string, unknown>;
    try {
      data = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    } catch {
      const detail = raw.trim().slice(0, 180);
      throw new Error(response.status >= 500
        ? `Dashboard server unavailable (${response.status})${detail ? `: ${detail}` : ""}`
        : `Dashboard returned an invalid response (${response.status})`);
    }
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Unable to load HubSpot data");
    const result = { etag: response.headers.get("etag") || undefined, data: data as unknown as DashboardData, refreshing: response.headers.get("X-Dashboard-Refreshing") === "1" };
    cache.delete(key);
    cache.set(key, result);
    while (cache.size > 12) cache.delete(cache.keys().next().value!);
    return result;
  })().finally(() => pending.delete(requestKey));
  pending.set(requestKey, promise);
  return promise;
}

export function useDashboard(filters: DashboardFilters, refreshKey: number, active = true, profile: DashboardBrowserProfile = "instant", initialSnapshot?: InitialDashboardSnapshot) {
  const key = dashboardRequestKey(filters, profile);
  const seed = initialSnapshot?.key === key ? initialSnapshot : undefined;
  const initialKey = useRef(seed?.key);
  // A cold view can start its read while the browser downloads the scripts.
  if (active && !seed && typeof window === "undefined") {
    preload(dashboardUrl(key), { as: "fetch", crossOrigin: "anonymous" });
  }
  const consumedRefresh = useRef(0);
  const [state, setState] = useState<{ key: string; result?: Result; error: string; requesting: boolean }>(() => {
    const result = seed ?? cache.get(key);
    return { key, result, error: "", requesting: !result };
  });
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let refreshStartedAt = 0;
    async function update(force = false) {
      if (running || !alive) return;
      clearTimeout(timer);
      if (document.hidden) { timer = setTimeout(() => void update(), 30_000); return; }
      running = true;
      setState(current => ({ key, result: current.key === key ? current.result : cache.get(key), error: "", requesting: true }));
      let delay = 30_000;
      try {
        const result = await readDashboard(key, force);
        if (result.refreshing && !refreshStartedAt) refreshStartedAt = Date.now();
        const timedOut = result.refreshing && Date.now() - refreshStartedAt >= MAX_REFRESH_WAIT_MS;
        const visibleResult = timedOut ? { ...result, refreshing: false } : result;
        if (timedOut) cache.set(key, visibleResult);
        if (alive) setState({
          key,
          result: visibleResult,
          error: timedOut ? "The live refresh is taking longer than expected. The last complete snapshot remains visible; you can retry." : "",
          requesting: false,
        });
        if (result.refreshing && !timedOut) delay = 3_000;
        if (!result.refreshing) refreshStartedAt = 0;
      } catch (error) {
        if (alive) setState(current => ({ ...current, requesting: false, error: error instanceof Error ? error.message : "Unable to refresh" }));
      } finally {
        running = false;
        if (alive) timer = setTimeout(() => void update(), delay);
      }
    }
    const force = refreshKey > consumedRefresh.current;
    consumedRefresh.current = refreshKey;
    if (initialKey.current !== key || force) initialKey.current = undefined;
    if (seed && initialKey.current === key) {
      const interval = seed.refreshing ? 3_000 : 30_000;
      timer = setTimeout(() => { initialKey.current = undefined; void update(); }, Math.max(0, interval - (Date.now() - seed.servedAt)));
    } else {
      void update(force);
    }
    const onVisible = () => { if (!document.hidden) void update(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [key, refreshKey, active, seed]);
  const result = state.key === key ? state.result : cache.get(key);
  const requesting = state.key === key ? state.requesting : false;
  return {
    data: result?.data ?? null,
    error: state.key === key ? state.error : "",
    loading: !result && (requesting || state.key !== key),
    requesting,
    refreshing: result?.refreshing ?? false,
  };
}
