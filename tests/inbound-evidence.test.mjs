import assert from "node:assert/strict";
import {test} from "node:test";
import {formEvidence,formSummary,productReview,possibleRepeats,formRank,sortEnquiries} from "../src/lib/inbound-evidence.ts";
import {lifecycleMap,leadState} from "../src/lib/inbound-lifecycle.ts";

const now=Date.parse("2026-08-02T10:30:00Z"),at="2026-08-02T10:12:00.000Z";
const form=(name,when=at)=>formEvidence(name,when,now);
test("form evidence is a safe category and timestamp, never submitted free text or permission",()=>{
  const a=form("Plans: Talentera   Final Demo Request Arabic ");
  assert.deepEqual(a,{kind:"demo",product:"Talentera",at});
  assert.equal(productReview(a,"marita"),false);
  assert.equal(productReview(a,"daniel"),true);
  for(const name of ["Evalufy demo request","Try a sample: EVALUfy Demo Request Arabic"]){
    const e=form(name,String(Date.parse(at)));
    assert.equal(e.product,"Evalufy");assert.equal(productReview(e,"marita"),true);
    assert.equal(productReview(e,"daniel"),false);assert.match(formSummary(e),/Evalufy/);
    assert.ok(!JSON.stringify(e).includes(name));
  }
  assert.equal(form("Talentera: Hire without limits demo request").product,"Talentera");
  assert.equal(productReview(form("About: Sanad Demo Request"),"marita"),true);
  assert.equal(form("Meetings link: Example").kind,"meeting");
  for (const [name,kind] of [["Workshop: Attendance form","event"],["Guide: download case study","content"],
    ["Info: Freemium form","freemium"],["Consent form","permission"],["form: #contact-form","contact"],["Annual pricing report","other"]]){
    assert.equal(form(name).kind,kind);assert.equal(form(name).product,undefined);
  }
  for(const name of ["Don't contact: demo request","Talentera demo request - not a valid lead","secret@mail.invalid: Talentera demo request",
     "Demo request: Newsletter","Jobs: Trial form","Meetings link: Talentera demo request","Evalufy\nDemo Request","Applied: CV upload",
     "Talentera demo request: Evalufy demo request","http://bad.invalid/contact: Evalufy demo request","x".repeat(501)]){
    const e=form(name);assert.notEqual(e?.kind,"demo",name);
    assert.doesNotMatch(JSON.stringify(e??{}),/secret|invalid|Jobs|Trial|Applied|link:/i);
  }
  assert.equal(form("",at),undefined);
  assert.equal(form("Evalufy demo request",""),undefined);
  assert.equal(form("Evalufy demo request","tomorrow"),undefined);
  assert.equal(form("Evalufy demo request","2026-08-03T00:00:00Z"),undefined);
});

const row=(contactId,fields={})=>({contactId,companyId:"100",firstName:"Lina",lastName:"Kamal",form:form("Talentera demo request"),...fields});
test("flag possible repeat submissions across loaded pages without grouping contacts on a shared switchboard",()=>{
 const later=row("two",{email:"second@example.org",form:form("Evalufy demo request","2026-08-02T10:12:55Z")});
 const first=row("one",{email:"first@example.org",phone:"555"});
 for(const b of [later,{...later,firstName:" LINA "},{...later,lastName:" KaMAL "}])assert.deepEqual([...possibleRepeats([first,b])].sort(),["one","two"]);
 for(const change of [{contactId:first.contactId},{firstName:""},{lastName:"K"},{companyId:""},{companyId:"101"},{lastName:"Omar",phone:"555"},
    {form:undefined},{form:form("Evalufy demo request","2026-08-02T10:28:00Z")},{lastName:"New",email:first.email}]){
   assert.equal(possibleRepeats([first,{...later,...change}]).size,0,JSON.stringify(change));
 }
 const r=[first,later,row("three",{form:form("Workshop: Attendance form")})];
 assert.deepEqual([...possibleRepeats(r)].sort(),["one","two"]);
 assert.equal(possibleRepeats([...r.slice(0,2)].map(t=>({...t,companyId:""}))).size,0);
});

test("review sorting preserves every identity, keeps repeats together, and respects protected work",()=>{
 const a=row("1"),b=row("2"),c=row("3",{companyId:"101",form:form("Talentera demo request","2026-08-02T10:25:00Z")});
 const other=row("4",{companyId:"101",form:form("Workshop: Attendance form")});
 const paused=row("5",{companyId:"102",attention:["other-owner"]});
 const list=[other,b,paused,a,c],before=JSON.stringify(list);
 const out=sortEnquiries(list,"marita");
 assert.equal(out[0].contactId,"3");
 assert.equal(Math.abs(out.findIndex(x=>x===a)-out.findIndex(x=>x===b)),1);
 assert.equal(new Set(out.map(x=>x.contactId)).size,list.length);assert.equal(JSON.stringify(list),before);
 assert.ok(formRank(c,"marita")<formRank(c,"daniel"));
 assert.ok(formRank(c,"marita")<formRank(paused,"marita"));
 assert.ok(formRank(c,"marita")<formRank(other,"marita"));
});

test("numeric lifecycle stages are decoded separately by object type and a missing label is never clearance",async()=>{
 const seen=[];
 const crm={getPropertyDefinitions:async (kind,keys)=>{
   seen.push([kind,keys]);
   return [{name:"unrelated",options:[{value:"11",label:"Lead"}]},
     {name:"lifecyclestage",options:[{value:"11",label:kind==="contacts"?"Unqualified":"Lead"},
       {value:"12",label:"Customer"},{value:"13",label:"Opportunity"},{value:"14",label:"Churned"}]}];
 }};
 const contact=await lifecycleMap(crm,"contacts"),company=await lifecycleMap(crm,"companies");
 assert.equal(leadState("11",contact),"exclude");assert.equal(leadState("11",company),"open");
 for(const name of ["12","14","Customer","customer","Unqualified","existing_client","Churned"])assert.equal(leadState(name,contact),"exclude");
 for(const name of ["13","Opportunity","SQL"])assert.equal(leadState(name,contact),"sales");
 assert.equal(leadState("456",contact),"unknown");assert.equal(leadState(undefined,contact),"open");
 const none=await lifecycleMap({getPropertyDefinitions:async()=>{throw Error("missing")}},"companies");
 assert.equal(leadState("12",none),"unknown");assert.equal(leadState("Lead",none),"open");
 assert.deepEqual(seen,[["contacts",["lifecyclestage"]],["companies",["lifecyclestage"]]]);
});

test("morning stock checks the contact, company and sibling requests, and reads lifecycle labels per object",async t=>{
 const {stockMarkets}=await import("../src/lib/workspace-country.ts");
 const {mkdtemp,rm}=await import("node:fs/promises");
 const {join}=await import("node:path");
 const {tmpdir}=await import("node:os");
 const base=process.env.SDR_WORKSPACE_DIR,dir=await mkdtemp(join(tmpdir(),"stock-check-"));
 process.env.SDR_WORKSPACE_DIR=dir;
 t.after(async()=>{if(base===undefined)delete process.env.SDR_WORKSPACE_DIR;else process.env.SDR_WORKSPACE_DIR=base;await rm(dir,{recursive:true,force:true})});
 const links={"tasks/contacts":{1:["11"],2:["12"],3:["13"],4:["14"],5:["15"],6:["16"]},
  "tasks/companies":{1:["21"],2:["22"],3:["23"],4:["24"],5:["25"],6:["26"],7:["27"]},
  "companies/contacts":{21:["11"],22:["12"],23:["13"],24:["14","19"],25:["15","17"],26:["16","18"]}};
 const fields={11:{lifecyclestage:"144"},22:{lifecyclestage:"145"},13:{lifecyclestage:"999"},
  14:{lifecyclestage:"145"},24:{lifecyclestage:"144"},17:{recent_conversion_date:new Date().toISOString(),recent_conversion_event_name:"Talentera Final Demo Request"},
  18:{lifecyclestage:"opportunity"},19:{lifecyclestage:"144"}};
 const crm={
  readAssociations:async(a,b,ids)=>new Map(ids.map(id=>[id,links[a+"/"+b][id]||[]])),
  batchRead:async(kind,ids,props)=>ids.map(id=>({id,properties:Object.fromEntries(Object.entries({...fields[id],country:"Egypt"}).filter(([k])=>props.includes(k)))})),
  getPropertyDefinitions:async kind=>[{name:"lifecyclestage",options:[{value:"144",label:kind==="companies"?"Lead":"Unqualified"},
    {value:"145",label:kind==="companies"?"Customer":"Lead"}]}]
 };
 const matches=await stockMarkets(crm,["1","2","3","4","5","6","7"],"56");
 assert.deepEqual([...matches],[["4",{country:"Egypt",companyId:"24"}]]);
});
