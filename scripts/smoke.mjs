import { spawn } from "node:child_process";

const port = "3111";
const server = spawn(process.execPath, [".next/standalone/server.js"], {
  env: { ...process.env, PORT: port, HOSTNAME: "127.0.0.1", DEMO_MODE: "true", DISABLE_AUTH: "true", SDR_ADMIN_PASSWORD: "smoke-tools-only-password" },
  stdio: ["ignore", "pipe", "pipe"],
});

function waitForReady() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Server did not become ready")), 10_000);
    server.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("Ready")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    server.stderr.on("data", (chunk) => process.stderr.write(chunk));
    server.once("exit", (code) => reject(new Error(`Server exited before smoke tests with code ${code}`)));
  });
}

try {
  await waitForReady();
  const login = await fetch(`http://127.0.0.1:${port}/api/sdr-admin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "smoke-tools-only-password" }) });
  if (!login.ok) throw new Error("Smoke tools login failed");
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  const authenticated = { headers: { Cookie: cookie } };
  const oversizedTaskIds = Array.from({ length: 501 }, (_, index) => String(index + 1));
  const [
    healthResponse,
    dashboardResponse,
    cacheHealthResponse,
    maqsamCallsResponse,
    rejectedMaqsamIngestResponse,
    calendarStatusResponse,
    abdullahCalendarStatusResponse,
    rejectedAvailabilityResponse,
    rejectedMeetingResponse,
    invalidCountryBatchResponse,
    emptyCountryBatchResponse,
    usageResponse,
    acquisitionOwnerGateResponse,
    dailyResponse,
    pageResponse,
    maritaCallsPageResponse,
  ] = await Promise.all([
    fetch(`http://127.0.0.1:${port}/api/health`),
    fetch(`http://127.0.0.1:${port}/api/dashboard?from=2026-07-01&to=2026-07-19&ownerId=31644369`),
    fetch(`http://127.0.0.1:${port}/api/dashboard/cache-health`),
    fetch(`http://127.0.0.1:${port}/api/maqsam/calls?from=2026-07-01&to=2026-07-19`, authenticated),
    fetch(`http://127.0.0.1:${port}/api/maqsam/calls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callKey: "smoke-test" }),
    }),
    fetch(`http://127.0.0.1:${port}/api/google/status`),
    fetch(`http://127.0.0.1:${port}/api/google/status?organizer=abdullah`),
    fetch(`http://127.0.0.1:${port}/api/google/availability`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }),
    fetch(`http://127.0.0.1:${port}/api/google/meetings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }),
    fetch(`http://127.0.0.1:${port}/api/hubspot/task-countries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskIds: oversizedTaskIds }),
    }),
    fetch(`http://127.0.0.1:${port}/api/hubspot/task-countries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tasks: [] }),
    }),
    fetch(`http://127.0.0.1:${port}/api/usage`, authenticated),
    fetch(`http://127.0.0.1:${port}/api/acquisition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "discover", pages: 1, confirmCredits: true }),
    }),
    fetch(`http://127.0.0.1:${port}/`),
    fetch(`http://127.0.0.1:${port}/?acq=marita`, authenticated),
    fetch(`http://127.0.0.1:${port}/marita-calls`, authenticated),
  ]);
  if (!healthResponse.ok || !dashboardResponse.ok || !cacheHealthResponse.ok || !maqsamCallsResponse.ok || !calendarStatusResponse.ok || !abdullahCalendarStatusResponse.ok || !emptyCountryBatchResponse.ok || !usageResponse.ok || !pageResponse.ok || !maritaCallsPageResponse.ok) throw new Error("One or more smoke-test routes returned an error");
  const teamResponse = await fetch(`http://127.0.0.1:${port}/api/dashboard/team?from=2026-09-01&to=2026-09-08`);
  const team = await teamResponse.json();
  if (!teamResponse.ok || team.results?.length !== 2) throw new Error("Team comparison failed");
  const expectedOwnerIds = ["31644369", "37624223"];
  if (!expectedOwnerIds.every((ownerId, index) => team.results[index]?.data?.meta.ownerId === ownerId)) throw new Error("SDR owner isolation failed");
  if (team.results.some(entry => entry.data.priorityContacts || entry.data.recentActivities)) throw new Error("Team response leaks full detail payloads");
  const invalidRange = await fetch(`http://127.0.0.1:${port}/api/dashboard/team?from=2026-02-31&to=2026-09-08`);
  if (invalidRange.status !== 400) throw new Error("Team range validation failed");
  if (!dashboardResponse.headers.get("etag")) throw new Error("Dashboard conditional response tag is missing");
  const summaryResponse = await fetch(`http://127.0.0.1:${port}/api/dashboard?from=2026-10-01&to=2026-10-04&profile=summary`);
  const unsupported = await fetch(`http://127.0.0.1:${port}/api/dashboard?profile=retired`);
  if (unsupported.status !== 400) throw new Error("Unknown dashboard profile must not fall back to detailed records");
  const summary = await summaryResponse.json();
  if (!summaryResponse.ok || summaryResponse.headers.get("x-dashboard-payload") !== "summary-v1" || summary.priorityContacts.length || summary.recentActivities.length || summary.intelligence.accountEngagement.length) throw new Error("Summary response includes detail payloads");
  if (!summaryResponse.headers.get("server-timing")?.includes("snapshot;dur=")) throw new Error("Dashboard timing is missing");
  const recordsQuery = new URLSearchParams({ from: summary.meta.from, to: summary.meta.to, ownerId: summary.meta.ownerId, version: summary.meta.generatedAt, selection: JSON.stringify({ kind: "contacts" }), limit: "25" });
  const recordsResponse = await fetch(`http://127.0.0.1:${port}/api/dashboard/records?${recordsQuery}`);
  const records = await recordsResponse.json();
  if (!recordsResponse.ok || !records.total || records.version !== summary.meta.generatedAt || records.rows.length > 25) throw new Error("Versioned records endpoint failed");

  const health = await healthResponse.json();
  const dashboard = await dashboardResponse.json();
  const cacheHealth = await cacheHealthResponse.json();
  const maqsamCalls = await maqsamCallsResponse.json();
  const calendarStatus = await calendarStatusResponse.json();
  const abdullahCalendarStatus = await abdullahCalendarStatusResponse.json();
  const invalidCountryBatch = await invalidCountryBatchResponse.json();
  const emptyCountryBatch = await emptyCountryBatchResponse.json();
  const usage = await usageResponse.json();
  const acquisitionOwnerGate = await acquisitionOwnerGateResponse.json();
  if (!dailyResponse.ok || !dailyResponse.redirected || new URL(dailyResponse.url).pathname !== "/worklist" ||
      !(await dailyResponse.text()).includes('data-sdr-workspace="daily"')) throw new Error("Daily entry must open the unified worklist");
  const page = await pageResponse.text();
  const maritaCallsPage = await maritaCallsPageResponse.text();
  if (health.status !== "ok") throw new Error("Health response is invalid");
  if (!dashboard.kpis || dashboard.meta?.isDemo !== true) throw new Error("Dashboard response is invalid");
  if (dashboardResponse.headers.get("x-dashboard-cache-version") !== "v9-complete-records") throw new Error("Dashboard snapshot cache headers are missing");
  if (cacheHealth.status !== "disabled" || cacheHealth.configured !== false) throw new Error("Dashboard cache health fallback is invalid in smoke mode");
  if (!Array.isArray(maqsamCalls.calls) || typeof maqsamCalls.meta?.totalStored !== "number") throw new Error("Maqsam calls response is invalid");
  if (rejectedMaqsamIngestResponse.status !== 401) throw new Error("Maqsam ingest secret protection is invalid");
  if (!dashboard.dailyActivities?.some((point) => typeof point.whatsAppMessages === "number")) throw new Error("Daily WhatsApp activity data is missing");
  if (!dashboard.recentActivities?.some((activity) => activity.type === "WhatsApp")) throw new Error("WhatsApp activity rows are missing");
  if (!dashboard.priorityContacts?.every((contact) => typeof contact.contactSource === "string")) throw new Error("Contact Source data is missing for motion classification");
  if (calendarStatus.configured !== false || calendarStatus.connected !== false) throw new Error("Calendar status response is invalid");
  if (abdullahCalendarStatus.configured !== false || abdullahCalendarStatus.connected !== false) throw new Error("Abdullah Calendar status response is invalid");
  if (rejectedAvailabilityResponse.status !== 403) throw new Error("Calendar availability origin protection is invalid");
  if (rejectedMeetingResponse.status !== 403) throw new Error("Calendar booking origin protection is invalid");
  if (invalidCountryBatchResponse.status !== 400 || typeof invalidCountryBatch.details !== "string") throw new Error("Task country batch validation is invalid");
  if (!Array.isArray(emptyCountryBatch.tasks) || emptyCountryBatch.tasks.length !== 0) throw new Error("Incremental task country payload is invalid");
  if (usage.tracking !== false || !Array.isArray(usage.users) || !Array.isArray(usage.topFeatures)) throw new Error("Usage analytics smoke fallback is invalid");
  if (acquisitionOwnerGateResponse.status !== 401 || acquisitionOwnerGate.code !== "TOOLS_LOCKED") throw new Error("Net-new acquisition admin password gate is not fail-closed when admin access is missing");
  if (!page.includes("SDR Command Center") || !page.includes("Inbound vs Outbound") || !page.includes("SDR Tools")) throw new Error("Dashboard analytics entries or compact tools launcher are missing");
  if (!maritaCallsPage.includes("Maqsam Calls") || !maritaCallsPage.includes('aria-label="SDR agent"')) throw new Error("Marita calls page is missing");
  console.log("Smoke tests passed: unified daily entry, dashboard snapshots/cache health, Dashboard V2 usage endpoint, acquisition admin password gate, compact SDR tools launcher, Marita calls route, Maqsam API, separate organizer status, inbound/outbound entry, task-country caching, WhatsApp data, and protected routes are operational.");
} finally {
  server.kill("SIGTERM");
}
