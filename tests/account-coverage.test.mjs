import assert from "node:assert/strict";
import test from "node:test";
import { buildDashboard, getRiyadhDate } from "../public/account-coverage-assets/coverage-model.mjs";

const day = "2026-12-09";
const rep = { id: "1", name: "Example rep", newLimit: 3, totalLimit: 1 };
const contact = (id) => ({ id, name: `Contact ${id}`, hasPhone: true });
const account = (id, data = {}) => ({ id, name: `Company ${id}`, ownerId: rep.id, contacts: [contact(id)], calls: [], ...data });
const snapshot = (accounts, tasks = [], data = {}) => ({
  coverageComplete: true,
  tasksComplete: true,
  accounts,
  tasks,
  reps: [rep],
  ...data,
});
const openTask = (id, data = {}) => ({ id, ownerId: rep.id, status: "NOT_STARTED", ...data });
const call = (id, data = {}) => ({ id, direction: "OUTBOUND", at: `${day}T07:00:00Z`, outcome: "no_answer", status: "COMPLETED", ...data });

test("three unsuccessful attempts on one contact select an eligible alternative", () => {
  const first = contact("11");
  const alternative = contact("12");
  const attempts = ["1", "2", "3"].map((id) => call(id, { contactId: first.id }));
  const a = account("1", { contacts: [first, alternative], calls: [...attempts, attempts[0], call("4", { contactId: first.id, direction: "INBOUND" })] });
  const { accounts, reps } = buildDashboard(snapshot([a]), { asOf: day });
  assert.equal(accounts[0].attempts, 3);
  assert.equal(accounts[0].flags.threeTrials, true);
  assert.equal(accounts[0].flags.noConnectedCall, true);
  assert.equal(accounts[0].preferredContact.id, alternative.id);
  assert.equal(reps[0].tasks[0].action, "alternate");
});

test("open follow-ups stay assigned above capacity and block new work across linked accounts", () => {
  const accounts = [account("1"), account("2"), account("3"), account("4")];
  const tasks = [
    openTask("10", { accountId: "1", otherAccountIds: ["2"], dueAt: "2026-12-08T20:59:59Z" }),
    openTask("11", { dueAt: "2026-12-08T21:00:00Z" }),
    openTask("12", { accountId: "4", dueAt: "2026-12-10T07:00:00Z" }),
  ];
  const { reps } = buildDashboard(snapshot(accounts, tasks), { asOf: day });
  assert.equal(getRiyadhDate(tasks[1].dueAt), day);
  assert.deepEqual(reps[0].tasks.map((task) => [task.id, task.queueStatus]), [["10", "overdue"], ["11", "due"]]);
  assert.deepEqual(reps[0].readyNewItems.map((task) => task.accountId), ["3"]);
  assert.equal(reps[0].overCapacity, 1);
  assert.equal(reps[0].upcomingFollowups, 1);
});

test("stale or incomplete sources pause new and replacement recommendations", () => {
  const company = account("1");
  const options = { asOf: day, reps: [{ id: "2", name: "Pending SDR", totalLimit: 85 }] };
  const stale = buildDashboard(snapshot([company], [], { stale: true }), options);
  assert.equal(stale.reps[0].tasks.length, 0);
  assert.equal(stale.reps[0].readyNewItems.length, 0);
  assert.equal(stale.reps[1].unconfigured, true);
  const partial = buildDashboard(snapshot([company], [], { coverageComplete: false, tasksComplete: false }), options);
  assert.equal(partial.accounts[0].stage, "unknown");
  assert.equal(partial.metrics.newAccount, 0);
});
