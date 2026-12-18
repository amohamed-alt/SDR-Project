import assert from "node:assert/strict";
import test from "node:test";
import { applyCopy } from "../src/lib/workspace-copy-ai.ts";
import { replyDraft } from "../src/lib/draft-asks.ts";
import { invitation } from "../src/lib/outreach-copy.ts";

const task = {owner:"marita", firstName:"Sara", title:"Recruiter", company:"Example Ports",
  domain:"example.com", country:"AE", prepare:true, status:"NOT_STARTED", doNotContact:false};
const source = {posting:true, kind:"hiring", title:"Manager - Procurement - OPS",
  publisher:"company", date:"2026-12-10", url:"https://example.com/careers/job/1"};
const pack = {
  subject:"Interview shortlist supplier experience",
  email:"A candidate has reviewed supplier quotes.\n\n“Ask how they compared the contract terms.”",
  call:"What evidence would you look for before inviting a buyer to interview?",
  whatsapp:"Two buyers find the lowest price but only one checks payment terms.",
  linkedin:"A buyer notices an extra delivery charge after comparing quotes.",
};

test("explicit vacancy pack grounds each channel, retains the approved examples and supports the reply toggle", () => {
  const result=applyCopy(task,"en",pack,source,[],true);
  assert.equal(result.subject,"Shortlisting for Procurement Manager (OPS)");
  assert.match(result.email,/note I’d want before the next interview/);
  assert.match(result.call,/quick question about/);
  assert.match(result.whatsapp,/imagine this:/);
  assert.match(result.linkedin,/Suppose this came up:/);
  const reply=replyDraft(task,"en",result);
  for(const channel of ["call","email","whatsapp","linkedin"]){
    assert.match(result[channel],/Procurement Manager \(OPS\)/);
    assert.ok(result[channel].includes(pack[channel]));
    assert.doesNotMatch(result[channel],/I noticed your|Here’s a hiring example/);
    if(channel==="call") continue;
    assert.ok(result[channel].includes(invitation(task,"en",channel)));
    assert.ok(!reply[channel].includes(invitation(task,"en",channel)));
    assert.ok(reply[channel].includes(pack[channel]));
  }
  assert.match(result.email,/Marita\nTalentera$/);
});

test("automatic packs and non-vacancy announcements retain their existing wording", () => {
  const automatic=applyCopy(task,"en",pack,source);
  assert.equal(automatic.subject,pack.subject);
  assert.match(automatic.email,/I noticed your/);
  const announcement={...source,posting:false};
  assert.deepEqual(applyCopy(task,"en",pack,announcement,[],true), applyCopy(task,"en",pack,announcement));
  const blocked=applyCopy(task,"en",pack,source,["email","subject"],true);
  assert.doesNotMatch(blocked.subject,/Procurement Manager/);
  assert.ok(!blocked.email.includes(pack.email));
  assert.equal(applyCopy({...task,owner:"daniel"},"en",pack,source,[],true).subject,"Screening for Procurement Manager (OPS)");
});
