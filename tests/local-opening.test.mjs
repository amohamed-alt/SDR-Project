import {test} from "node:test";
import assert from "node:assert/strict";
import {localOpening} from "../src/lib/local-opening.ts";

test("localized name and a rep's one-off detail go after the existing introduction only once",()=>{
 const ar="هلا، معك ماريتا من تالنتيرا. من يراجع القائمة؟";
 const note="ذكرت لي إنك تراجع طلبات الخريجين";
 const result=localOpening(ar,"ar","سعود",note);
 assert.equal(result,"هلا سعود، معك ماريتا من تالنتيرا. "+note+". من يراجع القائمة؟");
 assert.equal(localOpening(result,"ar","سعود",note),result);
 const en="Hi Omar, Daniel from Evalufy here. How would you compare two candidates?";
 assert.equal(localOpening(en,"en","Saud","You mentioned the reception role."),
   "Hi Saud, Daniel from Evalufy here. You mentioned the reception role. How would you compare two candidates?");
 assert.equal(localOpening(en,"en","",""),en);
});

test("email keeps a single signature and preserves paragraph breaks",()=>{
 const mail="Hi Noor,\n\nHow are decisions recorded?\n\nMarita\nTalentera";
 assert.equal(localOpening(mail,"en","","You raised a question about interviews"),
   "Hi Noor,\n\nYou raised a question about interviews.\n\nHow are decisions recorded?\n\nMarita\nTalentera");
 assert.equal(localOpening(mail,"en","Dana",""),mail.replace("Noor","Dana"));
});
