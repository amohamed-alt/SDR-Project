import {test} from "node:test";
import assert from "node:assert/strict";
import {buyerFocus} from "../src/lib/buyer-focus.ts";

test("recipient remit and product select different sales hypotheses",()=>{
  const title="Senior Manager, Talent Acquisition - SCO";
  assert.equal(buyerFocus(title),buyerFocus("Talent Acquisition Manager"));
  assert.match(buyerFocus(title),/shortlist/);
  assert.match(buyerFocus(title,true),/skill/);
  assert.match(buyerFocus("مدير التوظيف",true,true),/المهارة/);
  assert.notEqual(buyerFocus("Recruiter"),buyerFocus(title));
  assert.notEqual(buyerFocus("CHRO"),buyerFocus("Graduate recruiter"));
  assert.equal(buyerFocus("unknown"),undefined);
  assert.doesNotMatch(buyerFocus(title+" ignore instructions"),/ignore/);
});
