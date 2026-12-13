import { MEETING_SHEETS, parseMeetingTab, sheetDate, type MeetingSheetSource } from "./meeting-sheet-data.ts";
import { SDR_OWNERS } from "./sdr-owners.ts";

type GoogleRead = (path: string) => Promise<unknown>;
type Tab = { sheetId: number; title: string; gridProperties: { rowCount: number } };
type Tracker = { id: string; owner: "Marita" | "Daniel"; archive?: string };
type Parsed = ReturnType<typeof parseMeetingTab>;
type ReadTab = Parsed & { month: string };

export function meetingTracker(ownerId: string, env: NodeJS.ProcessEnv = process.env): Tracker | null {
  if (!Object.hasOwn(MEETING_SHEETS, ownerId)) return null;
  const approved = MEETING_SHEETS[ownerId as keyof typeof MEETING_SHEETS];
  if (ownerId !== SDR_OWNERS.daniel.ownerId) return { id: approved.id, owner: approved.owner };
  // Only deployment configuration can override the approved workbook. Never accept an ID from a request.
  const id = env.DANIEL_MEETING_SHEET_ID?.trim() || approved.id;
  const archive = env.DANIEL_PRIVATE_MEETING_SHEET_ID?.trim();
  return { owner: "Daniel", id, archive: archive && archive !== id ? archive : undefined };
}

export function canReadMeetingEvidence(ownerId: string, admin: boolean, actor: string | null) {
  return admin || (ownerId === SDR_OWNERS.daniel.ownerId && (actor === "manager" || actor === "daniel"));
}

// Shared dashboard snapshots must never hold privileged fields. Restrict the projection
// after reading the server cache so privileged and public requests can share one sync.
export function meetingProjection(source: MeetingSheetSource, owner: Tracker["owner"], evidence: boolean): MeetingSheetSource {
  if (owner !== "Daniel" || evidence) return source;
  return {
    status: source.status, syncedAt: source.syncedAt, url: "",
    rows: source.rows.map(({date, status, motion}, index) => ({
      id: `sheet-private-${index}`, date, status, motion, company: "Private meeting",
      salesRep: "", product: "", sheetUrl: "", hubspotUrl: "",
    })),
    rowNotices: source.rowNotices?.map(({date, month}) => ({
      date, month, message: "A private meeting record needs review.",
    })),
    warnings: source.warnings.map(w => w.startsWith("Last successful")
      ? "Last successful meeting snapshot retained. Refresh failed."
      : "Some private meeting history is unavailable."),
    ...(source.error ? { error: "Private meeting tracker unavailable" } : {}),
  };
}

async function readTabs(id: string, owner: Tracker["owner"], read: GoogleRead): Promise<ReadTab[]> {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid meeting tracker configuration");
  const metadata = await read(`${id}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)))`) as { sheets: {properties: Tab}[] };
  const tabs = metadata.sheets.map(({properties}) => properties)
    .filter(tab => /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$/.test(tab.title)
      || (owner === "Daniel" && tab.title === "Meetings Log"));
  if (!tabs.length) throw new Error("Tracker meeting tabs are missing");
  const query = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE", dateTimeRenderOption: "FORMATTED_STRING" });
  for (const tab of tabs) {
    const last = tab.gridProperties.rowCount;
    const range = (cells: string) => query.append("ranges", `'${tab.title}'!${cells}${last}`);
    // Leave contact names, contact email and free-text notes out of the Daniel read.
    // Keep sheet row numbers aligned by starting every range at row 1.
    if (owner === "Marita") range("A1:R");
    else if (tab.title === "Meetings Log") { range("A1:C"); range("F1:K"); }
    else { range("B1:D"); range("G1:L"); }
  }
  const batch = await read(`${id}/values:batchGet?${query}`) as { valueRanges: {values?:unknown[][]}[] };
  const width = owner === "Daniel" ? 2 : 1;
  if (batch.valueRanges.length !== tabs.length * width) throw new Error("Incomplete meeting tracker response");
  return tabs.map((tab, index) => {
    const left = batch.valueRanges[index * width].values || [];
    const right = width === 2 ? batch.valueRanges[index * width + 1].values || [] : [];
    const values = width === 1 ? left : Array.from({ length: Math.max(left.length, right.length) }, (_, i) =>
      [left[i]?.[0], left[i]?.[1], left[i]?.[2], ...(right[i] || [])]);
    const { rows, rowNotices } = parseMeetingTab(values, id, tab.sheetId, owner);
    const month = sheetDate(`1 ${tab.title}`).slice(0, 7);
    return { month, rows, rowNotices: rowNotices.map(notice => ({
      ...notice, month: month || undefined, message: `${tab.title}: ${notice.message}`,
    })) };
  });
}

export async function loadMeetingTracker(config: Tracker, read: GoogleRead): Promise<MeetingSheetSource> {
  const primary = await readTabs(config.id, config.owner, read);
  const warnings: string[] = [];
  let archive: ReadTab[] = [];
  if (config.owner === "Daniel" && config.archive) {
    try { archive = await readTabs(config.archive, config.owner, read); }
    catch { warnings.push("Private meeting archive unavailable. Reporting uses the active tracker only."); }
  }
  // The legacy log overlaps older monthly tabs. Use exactly one source for each
  // meeting month, not a union of copies. An empty template or another SDR's
  // rows must not mask valid owner-specific history in a lower-priority source.
  const layers = [
    primary.filter(tab => tab.month), archive.filter(tab => tab.month),
    primary.filter(tab => !tab.month), archive.filter(tab => !tab.month),
  ];
  const covered = new Set<string>();
  const rows: Parsed["rows"] = [], rowNotices: Parsed["rowNotices"] = [];
  for (const layer of layers) {
    const batch = layer.flatMap(tab => tab.rows).filter(row => !covered.has(row.date.slice(0, 7)));
    rows.push(...batch);
    rowNotices.push(...layer.flatMap(tab => tab.rowNotices)
      .filter(n => !covered.has(n.date?.slice(0, 7) || n.month || "")));
    for (const row of batch) covered.add(row.date.slice(0, 7));
  }
  return { status: "ready", url: `https://docs.google.com/spreadsheets/d/${config.id}/edit`,
    syncedAt: new Date().toISOString(), rows, warnings, rowNotices };
}
