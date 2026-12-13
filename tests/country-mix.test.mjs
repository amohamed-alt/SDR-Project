import test from "node:test";
import assert from "node:assert/strict";
import {KSA,UAE,defaultRule,shares,pickByCountry,matchesCountry,mixSummary,pickDaily75} from "../src/lib/country-mix.ts";

const mix={...defaultRule(),mode:"mix"};
test("75 selected tasks keep exact totals, including half-unit rounding",()=>{
  assert.deepEqual(shares(mix),[{country:KSA,count:53},{country:UAE,count:22}]);
  assert.deepEqual(shares({...mix,percentage:60}),[{country:KSA,count:45},{country:UAE,count:30}]);
  for(let count=1;count<=500;count++){
    for(const percentage of [1,33,50,64,99])assert.equal(shares({...mix,count,percentage}).reduce((n,s)=>n+s.count,0),count);
  }
});
test("never backfill shortages with another country, unverified labels or unknowns",()=>{
  const rows=["AE","UAE","السعودية","Dubai","Egypt",""].map(country=>({country}));
  const result=pickByCountry({...mix,count:4,percentage:50},rows);
  assert.equal(result.missing,1);
  assert.equal(result.shortfall,"Saudi short by 1");
  assert.equal(mixSummary(result.picked),"UAE 2 · Saudi 1");
  assert.equal(matchesCountry(mix,""),false);
  assert.equal(matchesCountry(defaultRule(),""),true);
  assert.equal(matchesCountry({...mix,mode:"single"},"الإمارات"),false);
  assert.equal(pickByCountry({...mix,secondary:KSA},rows).picked.length,0);
});
test("select commitments first and oldest due within each country",()=>{
  const rows=["new","followup","followup","unknown"].map((kind,id)=>({kind,id,country:"KSA",due:"2026-12-0"+(4-id)}));
  assert.deepEqual(pickByCountry({...mix,mode:"single",count:3},rows).picked.map(r=>r.id),[2,1,0]);
  const noDate={...rows[1],id:4,due:""};
  assert.deepEqual(pickByCountry({...mix,mode:"single",count:2},[noDate,...rows]).picked.map(r=>r.id),[2,1]);
});

test("75 shortcut meets both daily targets with different inventories and no unclassified filler",()=>{
  const group=(country,kind,n)=>Array.from({length:n},()=>({country,kind}));
  const pool=[...group(KSA,"new",48),...group(UAE,"new",5),...group(UAE,"followup",26),...group(KSA,"unknown",90)];
  const result=pickDaily75({...mix,percentage:60},pool);
  assert.equal(result.missing,0);
  assert.equal(mixSummary(result.picked),"Saudi 45 · UAE 30");
  assert.equal(result.picked.filter(r=>r.kind==="new").length,50);
  assert.equal(result.picked.filter(r=>r.kind==="followup").length,25);
  const single=pickDaily75({...mix,mode:"single"},pool);
  assert.equal(single.picked.length,48);
  assert.equal(single.shortfall,"Follow-up short by 25 · New short by 2 · Saudi short by 27");
  assert.equal(pickDaily75(defaultRule(),pool).missing,0);
});
