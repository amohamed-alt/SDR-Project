import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {rememberDraft,trackTouch,trackOutcome,hookReport} from "../src/lib/workspace-hooks.ts";

test("only confirmed sends earn credit, same contact, channel and owner, latest touch, unique outcome",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-test-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const task={owner:"marita",id:"3",contactId:"4",country:"Egypt",sector:"education"};
 const draft={email:"Interview\nMarita\nTalentera",subject:"sample",linkedin:"bulletin",whatsapp:"hello",call:"hi"};
 await rememberDraft(task,"en",{angle:1,draft,localChannels:["whatsapp"]},dir);
 assert.equal((await hookReport(dir)).length,0);
 const send={taskId:"3",contactId:"4",channel:"email",body:"Interview\nAbdullah\nTalentera",subject:"sample"};
 await trackTouch(task.owner,send,dir);
 await trackTouch(task.owner,send,dir);
 await trackTouch(task.owner,{...send,channel:"whatsapp",body:"hello"},dir);
 assert.equal(await trackOutcome("daniel","4","positive","email",dir),false);
 assert.equal(await trackOutcome("marita","5","positive","email",dir),false);
 assert.equal(await trackOutcome("marita","4","positive","email",dir),true);
 await trackOutcome("marita","4","reply","email",dir);
 await trackOutcome("marita","4","meeting","email",dir);
 const rows=await hookReport(dir);
 const email=rows.find(r=>r.channel==="email");
 assert.deepEqual([email.sent,email.replies,email.positive,email.meetings,email.label],[1,1,1,1,"A strong runner-up"]);
 assert.equal(rows.find(r=>r.channel==="whatsapp").label,"Edited or local");
 assert.equal(rows.find(r=>r.channel==="whatsapp").replies,0);
 assert.doesNotMatch(JSON.stringify(rows),/Interview|hello|sample|Abdullah|contactId/);
});

test("edited subject cannot be credited to an AI variant and scheduling does not invent a reply",async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),"hook-test-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const task={owner:"daniel",id:"3",contactId:"4",country:"Qatar"};
 const draft={email:"Body",subject:"Original",call:"Call",linkedin:"post",whatsapp:"message"};
 await rememberDraft(task,"en",{draft,angle:0},dir);
 await trackTouch("daniel",{taskId:"3",contactId:"4",channel:"email",body:"Body",subject:"Edited"},dir);
 await trackOutcome("daniel","4","meeting",undefined,dir);
 const [s]=await hookReport(dir);
 assert.deepEqual([s.label,s.replies,s.meetings],["Edited or local",0,1]);
});
