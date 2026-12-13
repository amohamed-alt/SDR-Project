import assert from "node:assert/strict";
import test from "node:test";
import { canReadMeetingEvidence, loadMeetingTracker, meetingProjection, meetingTracker } from "../src/lib/meeting-sheet-tracker.ts";
import { scopeMeetingSheet, sheetMeetingPerformance } from "../src/lib/meeting-sheet-data.ts";

const config = {id: "active", owner: "Daniel", archive: "private"};
const rows = (date, status = "Attended", who = "Daniel") =>
  [[date, "10:00", "Restricted company"], [who, "Private rep", "Product", status, "Outbound", "677"]];
function service(books) {
  return async path => {
    const [id] = path.split(/[/?]/);
    const tabs = books[id];
    if (!tabs) throw Error("Private Google failure");
    if (!path.includes("batchGet")) return {sheets: Object.keys(tabs).map((title, index) =>
      ({properties: {title,sheetId:index+44,gridProperties:{rowCount:1010}}}))};
    const ranges = new URLSearchParams(path.split("?")[1]).getAll("ranges");
    const valueRanges = [];
    for (const [title, data] of Object.entries(tabs)) {
      const filled = title==="Meetings Log";
      const expected = filled ? ["A1:C","F1:K"] : ["B1:D","G1:L"];
      for (const [i, prefix] of expected.entries()) {
        assert.equal(ranges.shift(),`'${title}'!${prefix}1010`);
        const headers=i===0 ? ["Meeting Date","Meeting Time","Company"] :
          ["Booked By","Sales Rep","Product ","Meeting Status","Lead Source","HubSpot Meeting Link / ID"];
        valueRanges.push({values:[...Array(filled?0:4).fill([]),headers,...data.map(r=>r[i])]});
      }
    }
    return {valueRanges};
  };
}
test("Daniel uses monthly dates, fills missing months only once, and retains row provenance", async () => {
  const source=await loadMeetingTracker(config,service({
    active:{"Meetings Log":[rows("14 Sep 2026"),rows("05 Oct 2026")],"Oct 2026":[rows("05 Oct 2026")],
      "Nov 2026":[], "Dec 2026":[rows("01 Dec 2026"),rows("08 Dec 2026","Rescheduled"),rows("15 Dec 2026","Scheduled")]},
    private:{"Sep 2026":[rows("14 Sep 2026","Attended","Marita")],"Nov 2026":[rows("04 Nov 2026")],"Dec 2026":[rows("01 Dec 2026")]},
  }));
  assert.equal(source.rows.length,6);
  assert.ok(source.rows.find(r=>r.date==="2026-11-04").sheetUrl.includes("/private/"));
  assert.ok(source.rows.find(r=>r.date==="2026-12-01").sheetUrl.endsWith("gid=47&range=A6"));
  const summary=meetingProjection(source,"Daniel",false);
  const scoped=scopeMeetingSheet(summary,"2026-12-01","2026-12-13");
  assert.equal(scoped.rows.length,2);
  const totals=sheetMeetingPerformance(summary.rows,"2026-12-01","2026-12-31","2026-12-13");
  assert.equal(totals.outbound,2);assert.equal(totals.held,1);assert.equal(totals.upcoming,1);
  assert.equal(summary.url,"");
  assert.doesNotMatch(JSON.stringify(summary),/google\.com|hubspot\.com|Restricted company|Private rep|677|Product/);
  assert.equal(meetingProjection(source,"Daniel",true).rows[0].company,"Restricted company");
});
test("a private archive failure cannot erase the active tracker or disclose provider details", async () => {
  const source=await loadMeetingTracker(config,service({active:{"Dec 2026":[rows("01 Dec 2026")]}}));
  assert.equal(source.rows.length,1);assert.equal(source.warnings.length,1);
  assert.doesNotMatch(JSON.stringify(source),/Private Google failure/);
  await assert.rejects(loadMeetingTracker(config,service({})));
  await assert.rejects(loadMeetingTracker({...config,id:"wrong?id"},service({})),/Invalid/);
});
test("Daniel's tracked sources and private row access remain owner-scoped",()=>{
  const env={DANIEL_MEETING_SHEET_ID:"active",DANIEL_PRIVATE_MEETING_SHEET_ID:"private"};
  assert.deepEqual(meetingTracker("37624223",env),config);
  assert.equal(meetingTracker("31644369",env).archive,undefined);
  assert.equal(meetingTracker("unknown",env),null);
  assert.equal(meetingTracker("37624223",{...env,DANIEL_PRIVATE_MEETING_SHEET_ID:"active"}).archive,undefined);
  for(const actor of [null,"marita","zein","ursula"])assert.equal(canReadMeetingEvidence("37624223",false,actor),false);
  for(const actor of ["daniel","manager"])assert.equal(canReadMeetingEvidence("37624223",false,actor),true);
  assert.equal(canReadMeetingEvidence("31644369",false,"daniel"),false);
  assert.equal(canReadMeetingEvidence("37624223",true,null),true);
});
