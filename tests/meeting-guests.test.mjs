import assert from "node:assert/strict";
import test from "node:test";
import { checkMeetingGuests, validateGuestList } from "../src/lib/meeting-guests.ts";

const first = "one@example.test";
const second = "two@example.test";
const other = "other@example.test";
const contact = (email, properties = {}, id = "91") => ({ id, properties: { email, ...properties } });
const blocked = { allowed: false, contactIds: [] };

test("manual addresses cannot duplicate a pinned or manually entered guest", () => {
  assert.equal(validateGuestList([], [first]), true);
  assert.equal(validateGuestList([second], [first, first]), true);
  assert.equal(validateGuestList([second, first.toUpperCase()], [first]), false);
  assert.equal(validateGuestList([second, " TWO@example.test "], []), false);
  assert.equal(validateGuestList([" "], []), false);
});

test("empty lists need no CRM lookup and unknown addresses require no new contact", async () => {
  assert.deepEqual(await checkMeetingGuests([], assert.fail), { allowed: true, contactIds: [] });
  assert.deepEqual(await checkMeetingGuests([other], async () => []), { allowed: true, contactIds: [] });
});

test("batched lookups match any contact owner and preserve the invitation order", async () => {
  const guests = Array.from({ length: 20 }, (_, i) => "x".repeat(60) + i + "@" + "d".repeat(184) + ".test");
  let calls = 0;
  const lookup = async (object, properties, filters) => {
    calls++;
    assert.equal(object, "contacts");
    const [filter] = filters;
    assert.equal(filter.operator, "IN");
    assert.equal(filter.propertyName, "email");
    assert.ok(properties.includes("do_not_contact") && properties.includes("hs_email_optout"));
    assert.ok(JSON.stringify({ filterGroups: [{ filters }], properties, sorts: [], limit: 200 }).length < 3000);
    return filter.values.map(email => contact(email, { sdr_owner: "42" }, String(guests.indexOf(email) + 1))).reverse();
  };
  assert.deepEqual(await checkMeetingGuests(guests.map(email => email.toUpperCase()), lookup), {
    allowed: true, contactIds: guests.map((_, i) => String(i + 1)),
  });
  assert.equal(calls, 3);
});

test("match exact secondary addresses, ignore similar tokens and attach each CRM record once", async () => {
  const row = contact(first, { hs_additional_emails: "alt@example.test; TWO@Example.test" });
  const lookup = async (_, __, [filter]) => {
    if (filter.propertyName === "email") return [row];
    assert.deepEqual(filter, { propertyName: "hs_additional_emails", operator: "CONTAINS_TOKEN", value: second });
    return [contact(other, { hs_additional_emails: "not" + second, hs_email_optout: "true" }, "92"), row];
  };
  assert.deepEqual(await checkMeetingGuests([second, first], lookup), { allowed: true, contactIds: ["91"] });
  row.properties.hs_email_optout = "true";
  assert.deepEqual(await checkMeetingGuests([second], async (_, __, [filter]) =>
    filter.propertyName === "email" ? [] : [row]), blocked);
});

test("one blocked address prevents the entire invitation", async () => {
  for (const reason of [
    { hs_email_optout: "true" }, { do_not_contact: "YES" }, { do_not_call: "1" }, { hs_email_bounce: "2" },
    { hs_lead_status: "UNQUALIFIED" }, { hs_lead_status: "Unsubscribed" }, { sdr_followup_signal: "No_follow_up" },
    { rm_validation_reason: "No need" }, { sdr_outreach_outcome: "Do not contact" },
  ]) {
    assert.deepEqual(await checkMeetingGuests([first, second], async () =>
      [contact(first), contact(second, reason, "92")]), blocked);
  }
});

test("unverified CRM results and upstream errors cannot be treated as unknown guests", async () => {
  for (const rows of [[contact(first), contact(first, {}, "92")], [contact(other)], [{ ...contact(first), archived: true }]]) {
    assert.deepEqual(await checkMeetingGuests([first], async () => rows), blocked);
  }
  await assert.rejects(checkMeetingGuests([first], async () => { throw Error("Search failed"); }), /Search failed/);
});

test("manual calendar guests respect a stop saved against the CRM contact ID",async t=>{
 const {mkdtemp,rm}=await import("node:fs/promises");
 const {tmpdir}=await import("node:os");
 const {join}=await import("node:path");
 const {addStop}=await import("../src/lib/workspace-contact-stop.ts");
 const prior=process.env,dir=await mkdtemp(join(tmpdir(),"guest-"));
 process.env={...prior,SDR_WORKSPACE_DIR:dir};
 t.after(async()=>{process.env=prior;await rm(dir,{recursive:true,force:true})});
 const email="guest@example.org";
 const search=async()=>[{id:"301",properties:{email}}];
 await addStop("301","marita","call");
 assert.equal((await checkMeetingGuests([email],search)).allowed,true);
 await addStop("301","daniel","email");
 assert.equal((await checkMeetingGuests([email],search)).allowed,false);
});
