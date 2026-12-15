import test from "node:test";
import assert from "node:assert/strict";
import {jobOpening,jobSources} from "../src/lib/job-opening.ts";
import {localOpening} from "../src/lib/local-opening.ts";

const company={companyId:"23",company:"Example",domain:"www.example.org",
 ats:{linked:true,careerUrl:"https://career3.successfactors.com/career?company=Example&redirect=bad"}};
const phrase="store supervisors in Riyadh and Jeddah";
test("only the saved employer domain or its linked career page can be reviewed",()=>{
 assert.deepEqual(jobSources(company),[
  "https://example.org/","https://career3.successfactors.com/career?company=Example"]);
 assert.deepEqual(jobSources({...company,companyId:""}),[]);
 for(const bad of ["javascript:alert(1)","https://example.org@foreign.org","192.168.0.1","localhost","jobs.test","bad.net/a","example.org?x=y","http://test.com"]){
  assert.deepEqual(jobSources({...company,domain:bad,ats:{linked:false,careerUrl:"https://unrelated.org/jobs"}}),[]);
 }
});
test("one exact phrase, reviewed for the displayed employer in this language",()=>{
 const yes=jobOpening(phrase,"en");
 assert.ok(yes.includes("“"+phrase+"”"));
 assert.match(localOpening("Hi Salma,\n\nA sample.","en","",yes),/Hi Salma,\n\n[^\n]*“store supervisors in Riyadh and Jeddah”\.\n\nA sample\./);
 assert.match(jobOpening("مشرفي فروع الرياض وجدة","ar"),/«مشرفي فروع الرياض وجدة»/);
 for(const bad of ["", "HR", "a b", "سلام hello world","hello. test everyone","first\nsecond third","test\u202E reverse wording","email me at a@b.com", "call me on ٢٠١١٢٣", "contact www.site.org","fake https://jobs.org","word ".repeat(21),"call + 971", "email me @work", "job role?","case user: title"]){
  assert.equal(jobOpening(bad,"en"),"",bad);
 }
 assert.equal(jobOpening(phrase,"ar"),"");
 assert.equal(jobOpening("مشرف عمليات ١٢٣٤٥٦٧","ar"),"");
});
