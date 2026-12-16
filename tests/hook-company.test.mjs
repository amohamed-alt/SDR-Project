import assert from "node:assert/strict";
import test from "node:test";
import {companyWindows} from "../src/lib/hook-company.ts";

const day=86_400_000,now=Date.parse("2026-12-16T10:00:00Z");
const sample=(firm,days)=>({firm:firm?.repeat(64),at:now-days*day});
test("coverage precedes all report and owner filters, even when an earlier send is outside 30 days",()=>{
 const history=[sample("a",70),sample("b",33),sample("c",22),sample("d",12),sample("b",28),sample("c",5),sample("d",21)];
 const state=companyWindows(history,now);
 assert.equal(state(history[4]),"overlap"); // the send 33 days ago still counts
 assert.equal(state(history[2]),"single"); // next send more than 14 days later
 assert.equal(state(history[6]),"overlap"); // current-window exposure even on a mature-only report
 assert.equal(state(history[3]),"overlap");
});
test("lack of history, incomplete time and unscoped sends have distinct outcomes",()=>{
 const history=[sample("c",22),sample("e",9)];
 const initial=companyWindows(history,now);
 assert.equal(initial(history[0]),"incomplete");
 const active=companyWindows([sample("a",80),...history],now);
 assert.equal(active(history[0]),"single");
 assert.equal(active(history[1]),"incomplete");
 const gap=sample(undefined,38);
 const seen=companyWindows([sample("a",80),...history,gap],now);
 assert.equal(seen(history[0]),"unknown");
 assert.equal(seen(gap),"unknown");
 assert.equal(seen(sample("x",20)),"unknown");
 assert.equal(companyWindows([...history,gap,sample("c",18)],now)(history[0]),"overlap");
});
test("coverage counts coincident sends, exact boundaries and nothing outside the send window",()=>{
 const start=sample("f",80),r=sample("e",30),status=other=>companyWindows([start,r,other],now)(r);
 assert.equal(status(sample("e",30)),"overlap");
 assert.equal(status(sample("e",60)),"overlap");
 assert.equal(status(sample("e",16)),"overlap");
 assert.equal(status(sample("e",15)),"single");
 assert.equal(status(sample("e",61)),"single");
 assert.equal(status(sample("e",-2)),"single");
 assert.equal(status(sample(undefined,60)),"unknown");
 assert.equal(status(sample(undefined,15)),"single");
 const recent=sample("d",14);
 assert.equal(companyWindows([recent,sample("c",44)],now)(recent),"single");
});
